import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import { startTrial, type MockScenario, type TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-limits-"));
const labRoot = path.join(root, "lab");
const batchId = `limits-${Math.random().toString(36).slice(2, 8)}`;
const owner = `owner-${Math.random().toString(36).slice(2, 8)}`;
const records: TrialRecord[] = [];

const rawLines = (record: TrialRecord) => {
  const result = docker(["exec", "--user", "node", record.env!.container, "cat", "/tmp/lab-requests.jsonl"]);
  return (result.stdout ?? "").trim().split("\n").filter(Boolean).length;
};

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(skill, "assets"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: 前端练习规范\n---\nUse tokens.\n");
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rules = path.join(root, "rules.md");
  fs.writeFileSync(rules, "# 前端规则\n不要横向溢出。\n");
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot"] },
  });
  process.env.PI_MOBILE_LAB_MOCK = "1";
  let repeat = 0;
  const run = async (scenario: MockScenario, patch: { maxRequests?: number; maxTokens?: number; timeoutMs?: number }) => {
    const { record } = await startTrial({
      labRoot, batchId, owner, sample: "bookmarks", repeatIndex: repeat++, startDirectory: start.directory,
      mode: "mock", mockScenario: scenario, ...patch,
    });
    records.push(record);
    return record;
  };

  // 1. Independent clock: a provider that never answers is stopped by the host deadline.
  const started = Date.now();
  const timed = await run("timeout", { maxRequests: 10, timeoutMs: 5000 });
  assert.equal(timed.status, "failed");
  assert.equal(timed.stopReason, "timeout");
  assert.match(timed.error ?? "", /独立限时/);
  assert.ok(Date.now() - started >= 4000);
  assert.equal(timed.requests, 1);
  assert.equal(timed.requestStats?.forwarded, 1);

  // 2. Retries count against the request limit: the first 503 tries, the retry is refused.
  const retry = await run("retry", { maxRequests: 1, timeoutMs: 30_000 });
  assert.equal(retry.status, "failed");
  assert.equal(retry.stopReason, "request-limit");
  assert.equal(retry.limits.maxRequests, 1);
  assert.equal(retry.requestStats?.forwarded, 1);
  assert.ok((retry.requestStats?.blocked ?? 0) >= 1);
  assert.ok(retry.requestStats?.blockedReasons.includes("request-limit"));
  assert.equal(rawLines(retry), 1);

  // 3. Unknown token usage stops new provider requests and says so.
  const unknown = await run("unknown-usage", { maxRequests: 10, timeoutMs: 25_000 });
  assert.equal(unknown.status, "failed");
  assert.equal(unknown.stopReason, "unknown-usage");
  assert.equal(unknown.requestStats?.forwarded, 1);
  assert.ok(unknown.requestStats?.blockedReasons.includes("usage-unknown"));
  assert.equal(unknown.usage?.known, false);
  assert.equal(unknown.usage?.unknownAfterResponse, true);
  assert.equal(rawLines(unknown), 1);

  // 4. Token budget: the in-flight response may exceed it; the next request is refused and over-budget is recorded.
  const over = await run("read", { maxRequests: 10, maxTokens: 10, timeoutMs: 25_000 });
  assert.equal(over.status, "failed");
  assert.equal(over.stopReason, "token-limit");
  assert.equal(over.requestStats?.forwarded, 1);
  assert.ok(over.requestStats?.blockedReasons.includes("token-limit"));
  assert.equal(over.usage?.known, true);
  assert.equal(over.usage?.totalTokens, 16);
  assert.equal(over.usage?.overBudget, true);
  assert.equal(rawLines(over), 1);

  // 5. Asking for help is never auto-answered and counts as not independently completed.
  const help = await run("help", { maxRequests: 10, timeoutMs: 15_000 });
  assert.equal(help.status, "failed");
  assert.equal(help.stopReason, "help");
  assert.match(help.error ?? "", /外援|审批|独立完成/);
  assert.equal(help.requestStats?.forwarded, 1);
  assert.equal(help.requestStats?.blocked, 0);
  assert.equal(rawLines(help), 1, "no automatic answer or follow-up request may be sent");
  assert.ok(help.env);
  const extensions = (docker(["exec", "--user", "node", help.env.container, "ls", "/home/node/.pi/agent/extensions"]).stdout ?? "").trim();
  assert.deepEqual(extensions.split("\n").sort(), ["lab-tools.ts", "lab-trace.ts"], "only lab tools and observation extension, no phone approval/nudge extensions");
  const models = JSON.parse((docker(["exec", "--user", "node", help.env.container, "cat", "/home/node/.pi/agent/models.json"]).stdout ?? "").trim());
  assert.deepEqual(Object.keys(models.providers), ["intranet"]);
  assert.match(models.providers["intranet"].baseUrl, /^http:\/\/127\.0\.0\.1:18992\/v1$/);

  // 6. An empty final answer is not a delivery.
  const empty = await run("empty", { maxRequests: 10, timeoutMs: 10_000 });
  assert.equal(empty.status, "failed");
  assert.equal(empty.stopReason, "empty");
  assert.match(empty.error ?? "", /没有最终答复/);
  assert.equal(rawLines(empty), 1);

  console.log("PASS lab limits: timeout, retry request-limit, unknown usage stop, token in-flight overrun, help not answered, empty answer refused");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  for (const record of records) {
    if (record.env) { try { destroyLabEnv(record.env); } catch { /* Fallback cleanup below. */ } }
  }
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
