import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { destroyLabEnv, type LabEnv } from "../server/lab/lab-env.mts";
import { startTrial, trialIdFor, type TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], input?: string, timeout = 40_000) => spawnSync("docker", args, { input, encoding: "utf8", timeout });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-run-"));
const labRoot = path.join(root, "lab");
const batchId = `batch-${Math.random().toString(36).slice(2, 8)}`;
const owner = `owner-${Math.random().toString(36).slice(2, 8)}`;
const skillMarker = `SKILL-MARK-${batchId}`;
const ruleMarker = `RULE-MARK-${batchId}`;
let createdEnv: LabEnv | undefined;
let recordId: string | undefined;

function recordFile(id: string) {
  return path.join(labRoot, "library", "trials", `${id}.json`);
}

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(skill, "assets"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), `---\nname: frontend\ndescription: 前端练习规范\n---\nUse tokens.\n${skillMarker}\n`);
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rulesFile = path.join(root, "rules.md");
  fs.writeFileSync(rulesFile, `# 前端规则\n${ruleMarker}\n`);
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rulesFile }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-dev:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["bash", "edit", "read", "write"] },
  });

  // Real runs need explicit user confirmation; refusal happens before any record or container exists.
  await assert.rejects(() => startTrial({ labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 7, startDirectory: start.directory, mode: "real" }), /明确确认/);
  assert.ok(!fs.existsSync(recordFile(trialIdFor(batchId, owner, "bookmarks", 7))));
  const refusedEnv = (docker(["ps", "-a", "--format", "{{.Names}}"]).stdout ?? "").split("\n").filter((name) => name.startsWith("lab-"));
  assert.deepEqual(refusedEnv, []);

  // Mock mode is developer-only; forgetting the isolated flag is refused with zero side effects.
  delete process.env.PI_MOBILE_LAB_MOCK;
  await assert.rejects(() => startTrial({ labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 8, startDirectory: start.directory, mode: "mock" }), /仅用于隔离开发/);
  assert.ok(!fs.existsSync(recordFile(trialIdFor(batchId, owner, "bookmarks", 8))));
  process.env.PI_MOBILE_LAB_MOCK = "1";

  // One real Pi tool loop against the local scripted provider: tool call -> read result -> final answer.
  const first = await startTrial({
    labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", maxRequests: 4, timeoutMs: 30_000,
  });
  const record = first.record;
  recordId = record.id;
  createdEnv = record.env;
  assert.equal(first.reused, false);
  assert.equal(record.status, "completed");
  assert.equal(record.startDigest, start.manifest.digest);
  assert.match(record.configDigest, /^[0-9a-f]{64}$/);
  assert.equal(record.model.provider, "intranet");
  assert.equal(record.model.id, "Muse-Glimmer-1.5-30B");
  assert.equal(record.model.thinking, "low");
  assert.deepEqual(record.observedModel, { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinkingLevel: "low" });
  assert.deepEqual(record.toolCalls, ["read"]);
  assert.equal(record.requests, 2);
  assert.match(record.finalText ?? "", /任务完成/);
  assert.ok(record.sessionFile?.endsWith(".jsonl"));
  assert.ok(record.env);
  assert.deepEqual(JSON.parse(fs.readFileSync(recordFile(record.id), "utf8")), record);

  // The provider received the expanded Skill and the real tool result containing the workspace data.
  const raw = (docker(["exec", "--user", "node", record.env.container, "cat", "/tmp/lab-requests.jsonl"]).stdout ?? "").trim().split("\n").filter(Boolean);
  assert.equal(raw.length, 2);
  const request1 = JSON.parse(raw[0]!);
  const request2 = JSON.parse(raw[1]!);
  assert.ok(request1.tools.some((tool: { function?: { name?: string } }) => tool.function?.name === "read"));
  assert.equal(request2.messages.find((message: { role?: string }) => message.role === "tool")?.content?.includes?.("色彩手册") || JSON.stringify(request2.messages).includes("色彩手册"), true);
  assert.ok(request2.messages.some((message: { role?: string; content?: string }) => message.role === "system" && String(message.content).includes(ruleMarker)));
  assert.ok(JSON.stringify(request1.messages).includes(skillMarker));
  assert.ok(JSON.stringify(request1.messages).includes('<skill name=\\"frontend\\"'));
  assert.ok(!JSON.stringify(request1.messages).includes("/skill:frontend"));

  // The same launch identity returns the stored trial without creating a container or calling the model again.
  const duplicate = await startTrial({
    labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", maxRequests: 4, timeoutMs: 30_000,
  });
  assert.equal(duplicate.reused, true);
  assert.equal(duplicate.record.id, record.id);
  assert.equal(duplicate.record.env?.container, record.env.container);
  const rawAfter = (docker(["exec", "--user", "node", record.env.container, "cat", "/tmp/lab-requests.jsonl"]).stdout ?? "").trim().split("\n").filter(Boolean);
  assert.equal(rawAfter.length, 2);

  // A changed config under the same launch identity is refused rather than silently re-run.
  await assert.rejects(() => startTrial({
    labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", maxRequests: 5, timeoutMs: 30_000,
  }), /已绑定其他配置/);
  assert.equal(JSON.parse(fs.readFileSync(recordFile(record.id), "utf8")).configDigest, record.configDigest);

  destroyLabEnv(record.env);
  createdEnv = undefined;
  assert.notEqual(docker(["inspect", record.env.container]).status, 0, "trial cleanup removes its container");
  console.log("PASS lab run: one Pi tool loop (read -> tool result -> answer), config digest bound, duplicate launch reused, changed config and unconfirmed real run refused");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  if (!createdEnv && recordId && fs.existsSync(recordFile(recordId))) {
    try {
      const saved = JSON.parse(fs.readFileSync(recordFile(recordId), "utf8")) as TrialRecord;
      if (saved.env) destroyLabEnv(saved.env);
    } catch { /* Fallback cleanup below. */ }
  }
  if (createdEnv) { try { destroyLabEnv(createdEnv); } catch { /* Container will be removed by fallback. */ } }
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
