import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { appResponse } from "../server/apps.mts";
import { readBatch } from "../server/lab/lab-batch.mts";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import { labTrialStart, labTrialState } from "../server/lab/lab-trial.mts";

const root = fs.mkdtempSync(path.join(tmpdir(), "lab-trial-"));
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const labRoot = path.join(root, "lab");
const skillDir = path.join(agent, "skills", "minimalist-frontend-ui");
for (const dir of [home, agent, labRoot]) fs.mkdirSync(dir, { recursive: true });
process.env.HOME = home;
process.env.PI_CODING_AGENT_DIR = agent;
process.env.PI_MOBILE_LAB_DIR = labRoot;
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { "intranet": { baseUrl: "http://127.0.0.1:1/v1", models: [{ id: "Muse-Glimmer-1.5-30B", thinkingLevelMap: { off: null, low: "low", medium: "medium", high: "high" } }] } } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "intranet", defaultModel: "Muse-Glimmer-1.5-30B" }));

function writeSkill() {
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: minimalist-frontend-ui\ndescription: 前端规范\n---\n使用令牌。\n");
}
writeSkill();

function batchFiles() {
  const dir = path.join(labRoot, "library", "batches");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
}

async function waitComplete(batchId: string, ms: number) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const batch = readBatch(labRoot, batchId);
    if (batch.status !== "created" && batch.status !== "running") return batch;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("等待试跑批次结束超时");
}

async function waitPostProcessing(batchId: string, ms: number) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const batch = readBatch(labRoot, batchId);
    const ready = batch.attempts.every((attempt) => {
      if (!attempt.trialId) return false;
      const trialDir = path.join(labRoot, "library", "trials", attempt.trialId);
      const checksDir = path.join(trialDir, "checks");
      const hasCheck = fs.existsSync(checksDir) && fs.readdirSync(checksDir).some((name) => fs.existsSync(path.join(checksDir, name, "result.json")));
      return fs.existsSync(path.join(trialDir, "artifacts.json")) && hasCheck;
    });
    if (ready && !labTrialState(labRoot).problems.some((row) => /正在进行/.test(row))) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("等待试跑产物与检查超时");
}

try {
  // 1. Plan and readiness read only: one question, two serial attempts, intranet only, budget from the editor, nothing created.
  const initial = labTrialState(labRoot);
  if (initial.problems.some((row) => /Docker|镜像/.test(row))) {
    console.log(`SKIP lab trial pipeline: docker/image unavailable (${initial.problems.join("；")})`);
    process.exit(0);
  }
  assert.equal(initial.ready, true, initial.problems.join("；"));
  const plan = initial.plan!;
  assert.equal(plan.repeats, 2);
  assert.equal(plan.serial, true);
  assert.equal(plan.sample, "bookmarks");
  assert.equal(plan.model.provider, "intranet");
  assert.equal(plan.model.id, "Muse-Glimmer-1.5-30B");
  assert.equal(plan.skill, "minimalist-frontend-ui");
  assert.deepEqual(plan.constraints, ["frontend-rules.md"]);
  assert.equal(plan.total.attempts, 2);
  assert.equal(plan.total.requests, plan.limits.requests * 2);
  assert.equal(initial.lastRun, null);
  assert.deepEqual(batchFiles(), []);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "trials")), false);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "starts")), false);

  // 2. Without explicit confirmation nothing is created and nothing runs.
  const refused = labTrialStart(labRoot, {});
  assert.equal(refused.code, 409);
  assert.match((refused.body as { error: string }).error, /明确确认/);
  assert.deepEqual(batchFiles(), []);

  // 3. Missing prerequisite refuses before any file or container exists.
  fs.rmSync(skillDir, { recursive: true, force: true });
  const missing = labTrialState(labRoot);
  assert.equal(missing.ready, false);
  assert.ok(missing.problems.some((row) => /Skill：minimalist-frontend-ui/.test(row)), missing.problems.join("；"));
  const refusedMissing = labTrialStart(labRoot, { confirm: true });
  assert.equal(refusedMissing.code, 409);
  assert.match((refusedMissing.body as { error: string }).error, /未就绪/);
  assert.deepEqual(batchFiles(), []);
  writeSkill();

  // 4. Confirmed start runs one question twice serially in mock isolation (developer flag), extracts artifacts
  //    and runs the trusted check, while leaving human review and ratings untouched.
  process.env.PI_MOBILE_LAB_MOCK = "1";
  const started = labTrialStart(labRoot, { confirm: true });
  assert.equal(started.code, 200, JSON.stringify(started.body));
  const batchId = (started.body as { batchId: string }).batchId;
  assert.match(batchId, /^real-[a-z0-9]+-[a-z0-9]+$/);
  const created = readBatch(labRoot, batchId);
  assert.equal(created.questions.length, 1);
  assert.equal(created.questions[0]!.repeats, 2);
  assert.equal(created.attempts.length, 2);
  assert.equal(created.owner, "phone");
  assert.equal(created.limits.timeoutMs, plan.limits.minutes * 60_000);
  const finished = await waitComplete(batchId, 240_000);
  await waitPostProcessing(batchId, 240_000);
  assert.equal(finished.status, "complete");
  assert.deepEqual(finished.attempts.map((row) => row.phase), ["done", "done"]);
  // Serial: every transition of the first attempt comes before any transition of the second.
  const active = new Set(["running", "freezing", "checking", "done", "failed", "cancelled"]);
  const secondFirst = finished.transitions.findIndex((row) => row.attempt === finished.attempts[1]!.id && active.has(row.phase));
  const firstDone = finished.transitions.findIndex((row) => row.attempt === finished.attempts[0]!.id && row.phase === "done");
  assert.ok(secondFirst > firstDone, "attempts must not overlap");
  for (const attempt of finished.attempts) {
    const trialDir = path.join(labRoot, "library", "trials", attempt.trialId!);
    assert.ok(fs.existsSync(path.join(trialDir, "artifacts.json")), `artifacts missing for ${attempt.id}`);
    const checksDir = path.join(trialDir, "checks");
    const results = fs.readdirSync(checksDir).map((name) => path.join(checksDir, name, "result.json")).filter((file) => fs.existsSync(file));
    assert.ok(results.length >= 1, `trusted check result missing for ${attempt.id}`);
    const result = JSON.parse(fs.readFileSync(results[0]!, "utf8")) as { outcome: string };
    assert.ok(["passed", "failed", "unknown"].includes(result.outcome));
    // Human review and ratings are never filled in automatically.
    assert.equal(attempt.rating.state, "unrated");
  }
  assert.equal(fs.existsSync(path.join(labRoot, "library", "reviews", `${batchId}.json`)), false);
  const after = labTrialState(labRoot);
  assert.equal(after.lastRun?.batchId, batchId);
  assert.equal(after.lastRun?.measured.started, 2);
  assert.equal(after.lastRun?.measured.delivered, 2);
  assert.equal(after.lastRun?.human.rated, 0);
  assert.equal(after.lastRun?.human.unrated, 2);
  assert.equal(after.lastRun?.human.reviewState, "none");
  assert.equal(after.lastRun?.human.judged, 0);
  delete process.env.PI_MOBILE_LAB_MOCK;

  // 5. HTTP: auth required; GET never starts anything; POST without confirm is refused.
  let mode: "anonymous" | "authenticated" = "anonymous";
  const server = http.createServer(async (req, res) => {
    const result = await appResponse(req, new URL(req.url!, `http://${req.headers.host}`), mode, path.join(root, "no-grant"));
    res.writeHead(result.code, { "Content-Type": "application/json" }).end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const before = batchFiles().length;
  try {
    assert.equal((await fetch(`${base}/api/apps/lab/trial`)).status, 401);
    assert.equal((await fetch(`${base}/api/apps/lab/trial`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) })).status, 401);
    mode = "authenticated";
    const read = await fetch(`${base}/api/apps/lab/trial`);
    assert.equal(read.status, 200);
    const body = await read.json() as { plan: { repeats: number }; lastRun: { batchId: string } };
    assert.equal(body.plan.repeats, 2);
    assert.equal(body.lastRun.batchId, batchId);
    assert.equal(batchFiles().length, before);
    const noConfirm = await fetch(`${base}/api/apps/lab/trial`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    assert.equal(noConfirm.status, 409);
    assert.equal(batchFiles().length, before);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  console.log("PASS lab trial: read-only plan (1 question x 2 serial, intranet only, budget from editor), refusals before any file/container, mock-confirmed serial run with artifacts+checks, human review left unrated, HTTP auth and no-start on read");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  const trialsDir = path.join(labRoot, "library", "trials");
  if (fs.existsSync(trialsDir)) {
    for (const name of fs.readdirSync(trialsDir)) {
      if (!name.endsWith(".json")) continue;
      try {
        const record = JSON.parse(fs.readFileSync(path.join(trialsDir, name), "utf8")) as { env?: Parameters<typeof destroyLabEnv>[0] };
        if (record.env) destroyLabEnv(record.env);
      } catch { /* best effort cleanup */ }
    }
  }
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
