import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { claimNextAttempt, createBatch, readBatch, recoverBatch, requestStopAttempt, requestStopBatch, runBatch } from "../server/lab/lab-batch.mts";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import type { TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-control-"));
const labRoot = path.join(root, "lab");
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const destroyed = new Set<string>();

function trialPath(id: string) {
  return path.join(labRoot, "library", "trials", `${id}.json`);
}

function readTrial(id: string): TrialRecord {
  return JSON.parse(fs.readFileSync(trialPath(id), "utf8")) as TrialRecord;
}

function cleanupTrials() {
  const dir = path.join(labRoot, "library", "trials");
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(dir, entry), "utf8")) as TrialRecord;
      if (record.env && !destroyed.has(record.env.name)) {
        destroyLabEnv(record.env);
        destroyed.add(record.env.name);
      }
    } catch { /* Best-effort cleanup. */ }
  }
}

async function waitInFlight(batchId: string, timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const batch = readBatch(labRoot, batchId);
    if (batch.activeAttempt) {
      const file = trialPath(batch.activeAttempt);
      if (fs.existsSync(file)) {
        try {
          const record = JSON.parse(fs.readFileSync(file, "utf8")) as TrialRecord;
          if (record.env) {
            const raw = docker(["exec", "--user", "node", record.env.container, "cat", "/tmp/lab-requests.jsonl"]).stdout ?? "";
            if (raw.trim().split("\n").filter(Boolean).length >= 1) return { batch, attemptId: batch.activeAttempt, record };
          }
        } catch { /* Still starting. */ }
      }
    }
    await sleep(100);
  }
  throw new Error("等待首个模型请求在途中超时");
}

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
  const makeStart = (sample: string, name: string) => prepareStart({
    root, destination: path.join(root, name),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample, prompt: labSamples.find((row) => row.id === sample)!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  }).directory;
  const startBookmarks = makeStart("bookmarks", "start-bookmarks");
  const startSignup = makeStart("signup", "start-signup");
  process.env.PI_MOBILE_LAB_MOCK = "1";
  const limits = { maxRequests: 10, timeoutMs: 30_000 };

  // 1. Stop the current attempt: its container is stopped, no further request arrives, and the next attempt still runs.
  const stopOne = `ctl-${suffix}-a`;
  createBatch({ labRoot, batchId: stopOne, owner, mode: "mock", mockScenario: "slow", limits, questions: [{ sample: "bookmarks", repeats: 2, startDirectory: startBookmarks }] });
  const runningOne = runBatch(labRoot, stopOne);
  const inFlightOne = await waitInFlight(stopOne);
  const requestOne = requestStopAttempt(labRoot, stopOne);
  assert.equal(requestOne.requested, true);
  assert.equal(requestOne.attemptId, inFlightOne.attemptId);
  const finishedOne = await runningOne;
  assert.equal(finishedOne.status, "complete");
  assert.equal(finishedOne.attempts.length, 2);
  assert.equal(finishedOne.attempts[0]!.phase, "cancelled");
  assert.equal(finishedOne.attempts[0]!.stopReason, "stopped");
  assert.equal(finishedOne.attempts[1]!.phase, "done");
  const stoppedTrial = readTrial(finishedOne.attempts[0]!.id);
  assert.equal(stoppedTrial.status, "failed");
  assert.equal(stoppedTrial.stopReason, "stopped");
  assert.equal(stoppedTrial.runtimeReleased, true);
  assert.equal((docker(["inspect", "--format", "{{.State.Running}}", stoppedTrial.env!.container]).stdout ?? "").trim(), "false");
  const stoppedCopy = path.join(root, "stopped-requests.jsonl");
  docker(["cp", `${stoppedTrial.env!.container}:/tmp/lab-requests.jsonl`, stoppedCopy]);
  const linesAtStop = fs.readFileSync(stoppedCopy, "utf8").trim().split("\n").filter(Boolean).length;
  await sleep(2300);
  fs.rmSync(stoppedCopy, { force: true });
  docker(["cp", `${stoppedTrial.env!.container}:/tmp/lab-requests.jsonl`, stoppedCopy]);
  const linesLater = fs.readFileSync(stoppedCopy, "utf8").trim().split("\n").filter(Boolean).length;
  assert.equal(linesAtStop, 1);
  assert.equal(linesLater, 1, "no provider request may arrive after the stop");
  const nextTrial = readTrial(finishedOne.attempts[1]!.id);
  assert.equal(nextTrial.status, "completed");
  assert.ok(nextTrial.delivery?.directory);

  // 2. Stop the whole batch: every undispatched attempt is withdrawn; no further attempt runs or is added on resume.
  const stopAll = `ctl-${suffix}-all`;
  createBatch({ labRoot, batchId: stopAll, owner, mode: "mock", mockScenario: "slow", limits, questions: [
    { sample: "bookmarks", repeats: 2, startDirectory: startBookmarks },
    { sample: "signup", repeats: 2, startDirectory: startSignup },
  ] });
  const runningAll = runBatch(labRoot, stopAll);
  const inFlightAll = await waitInFlight(stopAll);
  const stoppedBatchNow = requestStopBatch(labRoot, stopAll);
  assert.ok(stoppedBatchNow.attempts.filter((attempt) => attempt.phase === "cancelled").length >= 3);
  const finishedAll = await runningAll;
  assert.equal(finishedAll.status, "stopped");
  assert.equal(finishedAll.attempts.length, 4);
  assert.equal(finishedAll.attempts[0]!.phase, "cancelled");
  assert.equal(finishedAll.attempts[0]!.stopReason, "stopped");
  for (const attempt of finishedAll.attempts.slice(1)) {
    assert.equal(attempt.phase, "cancelled");
    assert.equal(attempt.trialId, undefined);
    assert.equal(fs.existsSync(trialPath(attempt.id)), false, "undispatched attempt must never start");
  }
  const stoppedAllTrial = readTrial(inFlightAll.attemptId);
  assert.equal(stoppedAllTrial.status, "failed");
  assert.equal(stoppedAllTrial.stopReason, "stopped");
  assert.equal(stoppedAllTrial.runtimeReleased, true);
  assert.equal((docker(["inspect", "--format", "{{.State.Running}}", stoppedAllTrial.env!.container]).stdout ?? "").trim(), "false");
  const trialFilesAfterStop = fs.readdirSync(path.join(labRoot, "library", "trials")).filter((name) => name.endsWith(".json")).length;
  const afterResume = await runBatch(labRoot, stopAll);
  assert.equal(afterResume.status, "stopped");
  assert.equal(afterResume.attempts.length, 4);
  assert.equal(fs.readdirSync(path.join(labRoot, "library", "trials")).filter((name) => name.endsWith(".json")).length, trialFilesAfterStop);

  // 3. Recovery verifies the scene and never replays an unknown attempt or adds a replacement.
  const recovery = `ctl-${suffix}-rec`;
  createBatch({ labRoot, batchId: recovery, owner, mode: "mock", mockScenario: "read", limits, questions: [{ sample: "bookmarks", repeats: 2, startDirectory: startBookmarks }] });
  const crashed = claimNextAttempt(labRoot, recovery);
  assert.ok(crashed);
  assert.equal(readBatch(labRoot, recovery).activeAttempt, crashed.id);
  const recovered = recoverBatch(labRoot, recovery);
  assert.equal(recovered.activeAttempt, undefined);
  assert.equal(recovered.attempts[0]!.phase, "failed");
  assert.match(recovered.attempts[0]!.error ?? "", /结果未知|不自动重放/);
  assert.equal(fs.existsSync(trialPath(crashed.id)), false, "an unknown attempt must not be replayed");
  const resumedRecovery = await runBatch(labRoot, recovery);
  assert.equal(resumedRecovery.status, "complete");
  assert.equal(resumedRecovery.attempts.length, 2);
  assert.equal(resumedRecovery.attempts[0]!.phase, "failed");
  assert.equal(fs.existsSync(trialPath(resumedRecovery.attempts[0]!.id)), false);
  assert.equal(resumedRecovery.attempts[1]!.phase, "done");
  assert.ok(fs.existsSync(trialPath(resumedRecovery.attempts[1]!.id)));

  // 4. Crash while freezing/executing: recovery marks the unknown attempt failed without replaying it, then runs the rest.
  const interrupted = `ctl-${suffix}-freeze`;
  createBatch({ labRoot, batchId: interrupted, owner, mode: "mock", mockScenario: "read", limits, questions: [{ sample: "bookmarks", repeats: 2, startDirectory: startBookmarks }] });
  const frozenCrash = claimNextAttempt(labRoot, interrupted);
  assert.ok(frozenCrash);
  // Reload the phase setter through the public helper, then simulate a crash after freeze started.
  const { setAttemptPhase } = await import("../server/lab/lab-batch.mts");
  setAttemptPhase(labRoot, interrupted, frozenCrash.id, "freezing");
  fs.writeFileSync(trialPath(frozenCrash.id), JSON.stringify({ id: frozenCrash.id, batchId: interrupted, status: "running", createdAt: new Date().toISOString() }));
  const afterFreezeCrash = recoverBatch(labRoot, interrupted);
  assert.equal(afterFreezeCrash.activeAttempt, undefined);
  assert.equal(afterFreezeCrash.attempts[0]!.phase, "failed");
  assert.match(afterFreezeCrash.attempts[0]!.error ?? "", /结果未知|不自动重放/);
  const interruptedTrial = JSON.parse(fs.readFileSync(trialPath(frozenCrash.id), "utf8")) as { status: string };
  assert.equal(interruptedTrial.status, "running", "recovery must not fabricate a delivered result");
  const afterInterrupted = await runBatch(labRoot, interrupted);
  assert.equal(afterInterrupted.status, "complete");
  assert.equal(afterInterrupted.attempts.length, 2);
  assert.equal(afterInterrupted.attempts[0]!.phase, "failed");
  assert.equal(afterInterrupted.attempts[1]!.phase, "done");
  assert.ok(fs.existsSync(trialPath(afterInterrupted.attempts[1]!.id)));

  console.log("PASS lab control: stop one then continue, stop batch withdraws pending, stop releases verified runtime, recovery never replays or pads attempts");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
