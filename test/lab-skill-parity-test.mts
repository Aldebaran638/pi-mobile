import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { create, remove, start as startContainer } from "../server/containers/containers.mts";
import { configureLabAgent, createLabEnv, destroyLabEnv, type LabEnv } from "../server/lab/lab-env.mts";
import { assertLabSkillEvidence, assertLabSkillReady, compareLabCaptures, labSkillCommand, summarizeLabRequest } from "../server/lab/lab-skill.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], input?: string, timeout = 60_000) => spawnSync("docker", args, { encoding: "utf8", input, timeout });
const must = (result: ReturnType<typeof docker>) => {
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-skill-"));
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `batch-${suffix}`;
const labName = `lab-${suffix}-p`;
const plainName = `plain-${suffix}`;
const noTraceName = `plain-${suffix}-nt`;
const mockPort = 18991;
const bodyMarker = `FRONTEND-BODY-${suffix}`;
const ruleMarker = `RULE-MARKER-${suffix}`;
const plainPrompt = "只回复收到。";
const prompt = "/skill:frontend 请实现书签筛选。";
let lab: LabEnv | undefined;
let plainCreated = false;
let noTraceCreated = false;

const mockScript = `
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]), out = process.argv[3];
fs.writeFileSync(out, "");
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync(out, raw + "\\n");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "Muse-Glimmer-1.5-30B" };
  res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "收到" }, finish_reason: null }] }) + "\\n\\n");
  res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + "\\n\\n");
  res.end("data: [DONE]\\n\\n");
}).listen(port, "127.0.0.1");
`;

function writeFile(name: string, file: string, content: string) {
  must(docker(["exec", "-i", "--user", "node", name, "sh", "-c", `cat > ${file}`], content));
}

function installMock(name: string) {
  writeFile(name, "/tmp/mock.mjs", mockScript);
  const raw = must(docker(["exec", "--user", "node", name, "cat", "/home/node/.pi/agent/models.json"]));
  const models = JSON.parse(raw);
  models.providers["intranet"].baseUrl = `http://127.0.0.1:${mockPort}/v1`;
  writeFile(name, "/home/node/.pi/agent/models.json", JSON.stringify(models));
  writeFile(name, "/home/node/.pi/agent/settings.json", JSON.stringify({ defaultProvider: "intranet", defaultModel: "Muse-Glimmer-1.5-30B", defaultThinkingLevel: "low" }));
  must(docker(["exec", "-d", "--user", "node", name, "node", "/tmp/mock.mjs", String(mockPort), "/tmp/requests.jsonl"]));
}

async function waitMock(name: string) {
  for (let i = 0; i < 40; i++) {
    const probe = docker(["exec", "--user", "node", name, "node", "-e", `const s=require('net').connect(${mockPort},'127.0.0.1');s.setTimeout(700);s.on('connect',()=>{console.log('OPEN');s.destroy()});s.on('error',()=>process.exit(1));s.on('timeout',()=>process.exit(1))`]);
    if ((probe.stdout ?? "").includes("OPEN")) return;
    await sleep(150);
  }
  throw new Error("mock provider did not start");
}

async function runTurn(name: string, message: string): Promise<Record<string, unknown>> {
  must(docker(["exec", "--user", "node", name, "sh", "-c", ": > /tmp/requests.jsonl"]));
  const child = spawn("docker", ["exec", "-i", "-w", "/workspace", "--user", "node", name, "pi", "--mode", "rpc", "--no-session"], { stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let stderr = "";
  const frames: Record<string, unknown>[] = [];
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  const waitFrame = (predicate: (frame: Record<string, unknown>) => boolean, timeoutMs = 40_000) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const started = Date.now();
      const timer = setInterval(() => {
        const found = frames.find(predicate);
        if (found) { clearInterval(timer); resolve(found); }
        else if (child.exitCode !== null) { clearInterval(timer); reject(new Error(`RPC 提前退出：${stderr.slice(-500)}`)); }
        else if (Date.now() - started > timeoutMs) { clearInterval(timer); reject(new Error(`RPC 超时：${stderr.slice(-500)}`)); }
      }, 40);
    });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) { try { frames.push(JSON.parse(line) as Record<string, unknown>); } catch { /* Partial status line. */ } }
      index = buffer.indexOf("\n");
    }
  });
  try {
    child.stdin.write(`${JSON.stringify({ type: "get_state", id: "state" })}\n`);
    const state = await waitFrame((frame) => frame.type === "response" && frame.id === "state");
    assert.equal(state.success, true, `get_state failed: ${JSON.stringify(state)}`);
    child.stdin.write(`${JSON.stringify({ type: "prompt", id: "turn", message })}\n`);
    await waitFrame((frame) => frame.type === "response" && frame.id === "turn" && frame.success === true);
    await waitFrame((frame) => frame.type === "agent_settled");
    const error = frames.find((frame) => frame.type === "extension_error");
    assert.equal(error, undefined, `extension failed: ${JSON.stringify(error)}`);
    const raw = must(docker(["exec", "--user", "node", name, "cat", "/tmp/requests.jsonl"])).trim().split("\n").filter(Boolean);
    assert.equal(raw.length, 1, `expected one captured request, got ${raw.length}`);
    return JSON.parse(raw[0]!) as Record<string, unknown>;
  } finally {
    child.kill("SIGTERM");
  }
}

function configDigest(name: string): string {
  const script = `const fs=require('fs'),path=require('path'),crypto=require('crypto');const root='/home/node/.pi/agent';const out=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const f=path.join(d,e.name);if(e.isDirectory())walk(f);else if(e.isFile()){const rel=path.relative(root,f);const h=crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');out.push(rel+':'+h)}}};walk(root);console.log(crypto.createHash('sha256').update(out.join('\\n')).digest('hex'))`;
  return must(docker(["exec", "--user", "node", name, "node", "-e", script])).trim();
}

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(skill, "assets"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), `---\nname: frontend\ndescription: 前端练习规范\n---\nUse the practice tokens.\n${bodyMarker}\n`);
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide content\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rulesFile = path.join(root, "project-rules.md");
  fs.writeFileSync(rulesFile, `# 前端规则\n${ruleMarker}\n不要横向溢出。\n`);
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rulesFile }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-dev:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["bash", "edit", "read", "write"] },
  });
  // Explicit invocation follows the daily /skill:<name> command; a broken start never creates a container.
  assert.equal(labSkillCommand("frontend"), "/skill:frontend");
  assert.throws(() => labSkillCommand("Bad Name"), /不合法/);
  const ready = assertLabSkillReady(start.directory, "frontend");
  assert.equal(ready.command, "/skill:frontend");
  assert.ok(ready.files.includes("references/guide.md"));
  const broken = path.join(root, "start-broken");
  fs.cpSync(start.directory, broken, { recursive: true });
  fs.rmSync(path.join(broken, "meta/skills/frontend/references/guide.md"));
  const blockedName = `lab-${suffix}-x`;
  assert.throws(() => createLabEnv({ labRoot: path.join(root, "lab"), name: blockedName, owner, startDirectory: broken }), /文件集合|缺少/);
  assert.notEqual(docker(["inspect", blockedName]).status, 0, "missing Skill resource must not create a container");
  assert.notEqual(docker(["volume", "inspect", `${blockedName}-workspace`]).status, 0);

  // Experiment container with the frozen Skill and project rules.
  lab = createLabEnv({ labRoot: path.join(root, "lab"), name: labName, owner, startDirectory: start.directory });

  // Ordinary temporary container: the normal container path, same image, workspace and Skill, no lab labels.
  create({ name: plainName, workspace: { kind: "volume" }, managed: false, labels: { "pi-mobile.lab.test": owner } });
  plainCreated = true;
  must(docker(["cp", `${path.join(start.directory, "workspace")}/.`, `${plainName}:/workspace`]));
  startContainer(plainName);
  must(docker(["exec", "--user", "root", plainName, "chown", "-R", "node:node", "/workspace"]));
  must(docker(["exec", "--user", "node", plainName, "mkdir", "-p", "/home/node/.pi/agent/skills/frontend", "/home/node/.pi/lab/constraints"]));
  must(docker(["cp", `${path.join(start.directory, "meta/skills/frontend")}/.`, `${plainName}:/home/node/.pi/agent/skills/frontend`]));
  must(docker(["cp", path.join(start.directory, "meta/constraints/frontend-rules.md"), `${plainName}:/home/node/.pi/lab/constraints/frontend-rules.md`]));
  writeFile(plainName, "/workspace/AGENTS.md", `<!-- frontend-rules.md -->\n${fs.readFileSync(rulesFile, "utf8").trim()}\n`);
  must(docker(["exec", "--user", "root", plainName, "chown", "-R", "node:node", "/home/node/.pi/agent/skills", "/home/node/.pi/lab"]));
  configureLabAgent(plainName);

  // Same temporary container but without the observation extension: its model payload must stay identical.
  create({ name: noTraceName, workspace: { kind: "volume" }, managed: false, labels: { "pi-mobile.lab.test": owner } });
  noTraceCreated = true;
  must(docker(["cp", `${path.join(start.directory, "workspace")}/.`, `${noTraceName}:/workspace`]));
  startContainer(noTraceName);
  must(docker(["exec", "--user", "root", noTraceName, "chown", "-R", "node:node", "/workspace"]));
  must(docker(["exec", "--user", "node", noTraceName, "mkdir", "-p", "/home/node/.pi/agent/skills/frontend", "/home/node/.pi/lab/constraints"]));
  must(docker(["cp", `${path.join(start.directory, "meta/skills/frontend")}/.`, `${noTraceName}:/home/node/.pi/agent/skills/frontend`]));
  must(docker(["cp", path.join(start.directory, "meta/constraints/frontend-rules.md"), `${noTraceName}:/home/node/.pi/lab/constraints/frontend-rules.md`]));
  writeFile(noTraceName, "/workspace/AGENTS.md", `<!-- frontend-rules.md -->\n${fs.readFileSync(rulesFile, "utf8").trim()}\n`);
  must(docker(["exec", "--user", "root", noTraceName, "chown", "-R", "node:node", "/home/node/.pi/agent/skills", "/home/node/.pi/lab"]));
  configureLabAgent(noTraceName, { trace: false });
  assert.notEqual(docker(["exec", "--user", "node", noTraceName, "test", "-e", "/home/node/.pi/agent/extensions/lab-trace.ts"]).status, 0);

  for (const name of [labName, plainName, noTraceName]) {
    installMock(name);
    await waitMock(name);
  }
  const labPlain = summarizeLabRequest(await runTurn(labName, plainPrompt));
  const plainPlain = summarizeLabRequest(await runTurn(plainName, plainPrompt));
  for (const summary of [plainPlain, labPlain]) {
    // A normal message only carries the catalog declaration, never the Skill body.
    assert.ok(summary.declaredSkills.some((row) => row.name === "frontend"));
    assert.ok(!summary.systemPrompt.includes(bodyMarker) && !summary.userText.includes(bodyMarker));
    assert.ok(summary.systemPrompt.includes(ruleMarker));
  }
  assert.deepEqual(compareLabCaptures(plainPlain, labPlain).differences, []);

  const labRaw = await runTurn(labName, prompt);
  const plainRaw = await runTurn(plainName, prompt);
  const labSummary = summarizeLabRequest(labRaw);
  const plainSummary = summarizeLabRequest(plainRaw);

  // Catalog declaration, readable file and actual /skill expansion are three distinct facts in both.
  for (const summary of [plainSummary, labSummary]) {
    assertLabSkillEvidence(summary, { skill: "frontend", bodyMarker, constraintMarker: ruleMarker });
    assert.equal(summary.declaredSkills.filter((row) => row.name === "frontend").length, 1);
    assert.ok(summary.tools.includes("read") && summary.tools.includes("bash") && summary.tools.includes("lab_build") && summary.tools.includes("lab_check") && summary.tools.includes("lab_screenshot") && summary.tools.includes("lab_read_image"), `tools missing: ${summary.tools.join(",")}`);
    const kwargs = summary.thinking.chat_template_kwargs as { enable_thinking?: boolean } | undefined;
    assert.equal(kwargs?.enable_thinking, true, `thinking flag missing: ${JSON.stringify(summary.thinking)}`);
    assert.deepEqual(summary.nudges, []);
  }
  for (const name of [labName, plainName]) {
    assert.ok(must(docker(["exec", "--user", "node", name, "cat", "/home/node/.pi/agent/skills/frontend/SKILL.md"])).includes(bodyMarker), "Skill file must be readable on demand");
  }
  // Same payload categories: tools, prompt, thinking level, permission hints and nudges.
  const parity = compareLabCaptures(plainSummary, labSummary);
  assert.deepEqual(parity.differences, [], `unexpected parity differences: ${JSON.stringify(parity.differences)}`);
  assert.equal(configDigest(labName), configDigest(plainName), "Pi config (permission/nudge extensions, settings) differs between containers");
  assert.equal(parity.rows.length, 5);
  // Observation must not change the tool table, system prompt, user text or thinking parameters.
  const noTracePlain = summarizeLabRequest(await runTurn(noTraceName, plainPrompt));
  assert.deepEqual(noTracePlain.tools, plainPlain.tools);
  assert.equal(noTracePlain.systemPromptHash, plainPlain.systemPromptHash);
  assert.equal(noTracePlain.userTextHash, plainPlain.userTextHash);
  assert.deepEqual(noTracePlain.thinking, plainPlain.thinking);
  const noTraceSkill = summarizeLabRequest(await runTurn(noTraceName, prompt));
  assert.deepEqual(noTraceSkill.tools, plainSummary.tools);
  assert.equal(noTraceSkill.systemPromptHash, plainSummary.systemPromptHash);
  assert.equal(noTraceSkill.userTextHash, plainSummary.userTextHash);
  assert.deepEqual(noTraceSkill.thinking, plainSummary.thinking);
  console.log(`PASS lab skill parity: catalog declaration + on-demand read + explicit expansion, constraints in prompt, tools=${labSummary.tools.length}, thinking=${JSON.stringify(labSummary.thinking)}, differences=0`);
} finally {
  if (lab) { try { destroyLabEnv(lab); } catch { /* fallback below */ } }
  for (const [name, createdFlag] of [[plainName, plainCreated], [noTraceName, noTraceCreated]] as const) {
    if (createdFlag) {
      try { remove(name, { volumes: true }); } catch { docker(["rm", "-f", name]); docker(["volume", "rm", `${name}-workspace`, `${name}-home`]); }
    }
  }
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
