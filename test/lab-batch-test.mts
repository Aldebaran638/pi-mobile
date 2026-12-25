import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { claimNextAttempt, createBatch, finishAttempt, readBatch, runBatch, setAttemptPhase, setAttemptRating } from "../server/lab/lab-batch.mts";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import type { TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-batch-"));
const labRoot = path.join(root, "lab");
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const batchId = `batch-${suffix}`;
const destroyed = new Set<string>();

function cleanupTrials() {
  const dir = path.join(labRoot, "library", "trials");
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const file = path.join(dir, entry);
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(fs.readFileSync(file, "utf8")) as TrialRecord;
      if (record.env && !destroyed.has(record.env.name)) {
        destroyLabEnv(record.env);
        destroyed.add(record.env.name);
      }
    } catch { /* Best-effort cleanup. */ }
  }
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
  const questions = [
    { sample: "bookmarks", repeats: 3, startDirectory: startBookmarks },
    { sample: "signup", repeats: 3, startDirectory: startSignup },
  ];

  // Creation persists the whole plan in round-robin order and refuses bad/duplicate batches.
  const created = createBatch({ labRoot, batchId, owner, mode: "mock", mockScenario: "read", limits: { maxRequests: 10, timeoutMs: 20_000 }, questions });
  const expectedOrder = ["bookmarks:0", "signup:0", "bookmarks:1", "signup:1", "bookmarks:2", "signup:2"];
  assert.deepEqual(created.attempts.map((attempt) => `${attempt.sample}:${attempt.repeatIndex}`), expectedOrder);
  assert.equal(new Set(created.attempts.map((attempt) => attempt.id)).size, 6);
  assert.ok(created.attempts.every((attempt) => attempt.phase === "preparing" && attempt.rating.state === "unrated"));
  const onDisk = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "batches", `${batchId}.json`), "utf8"));
  assert.deepEqual(onDisk.attempts.map((attempt: { id: string }) => attempt.id), created.attempts.map((attempt) => attempt.id));
  assert.throws(() => createBatch({ labRoot, batchId, owner, mode: "mock", questions }), /已存在/);
  assert.throws(() => createBatch({ labRoot, batchId: `${batchId}-dup`, owner, mode: "mock", questions: [questions[0]!, { ...questions[0]! }] }), /重复/);
  assert.throws(() => createBatch({ labRoot, batchId: `${batchId}-bad`, owner, mode: "mock", questions: [{ ...questions[0]!, repeats: 0 }] }), /重复次数/);

  // Claiming persists before any work; rating is stored independently from the run phase.
  const claimBatch = `${batchId}-claim`;
  createBatch({ labRoot, batchId: claimBatch, owner, mode: "mock", mockScenario: "read", questions: [{ ...questions[0]!, repeats: 1 }] });
  const claimed = claimNextAttempt(labRoot, claimBatch);
  assert.ok(claimed);
  const claimedFile = readBatch(labRoot, claimBatch);
  assert.equal(claimedFile.activeAttempt, claimed.id);
  assert.equal(claimed.phase, "preparing");
  assert.ok(claimed.claimedAt);
  assert.equal(claimedFile.transitions.filter((row) => row.attempt === claimed.id).length, 2);
  assert.throws(() => claimNextAttempt(labRoot, claimBatch), /未完成的尝试/);
  setAttemptRating(labRoot, claimBatch, claimed.id, { state: "rated", note: "预评" });
  setAttemptPhase(labRoot, claimBatch, claimed.id, "running");
  const afterPhase = readBatch(labRoot, claimBatch);
  assert.equal(afterPhase.attempts[0]!.phase, "running");
  assert.equal(afterPhase.attempts[0]!.rating.state, "rated");
  assert.equal(afterPhase.attempts[0]!.rating.note, "预评");
  finishAttempt(labRoot, claimBatch, claimed.id, { status: "done", stopReason: "delivered" });
  const doneClaim = readBatch(labRoot, claimBatch);
  assert.equal(doneClaim.attempts[0]!.phase, "done");
  assert.equal(doneClaim.attempts[0]!.rating.state, "rated");
  assert.equal(doneClaim.activeAttempt, undefined);

  // Serial batch run: phase order is persisted for each attempt and running order stays round-robin.
  process.env.PI_MOBILE_LAB_MOCK = "1";
  const finished = await runBatch(labRoot, batchId);
  assert.equal(finished.status, "complete");
  assert.equal(finished.activeAttempt, undefined);
  assert.equal(finished.attempts.length, 6);
  for (const attempt of finished.attempts) {
    assert.equal(attempt.phase, "done");
    assert.equal(attempt.rating.state, "unrated");
    assert.ok(attempt.trialId);
    const trial = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${attempt.trialId}.json`), "utf8")) as TrialRecord;
    assert.equal(trial.status, "completed");
    assert.ok(trial.delivery?.directory);
    assert.ok(fs.existsSync(path.join(trial.delivery.directory, "src/exercise/bookmarks/data.js")) || fs.existsSync(path.join(trial.delivery.directory, "src/exercise/signup/data.js")));
  }
  const runningOrder = finished.transitions.filter((row) => row.phase === "running").map((row) => row.attempt);
  assert.deepEqual(runningOrder, finished.attempts.map((attempt) => attempt.id));
  const indexOf = (attemptId: string, phase: string) => finished.transitions.findIndex((row) => row.attempt === attemptId && row.phase === phase);
  for (const attempt of finished.attempts) {
    const seq = ["preparing", "running", "freezing", "checking", "done"].map((phase) => indexOf(attempt.id, phase === "preparing" ? "preparing" : phase));
    // Claim logs a second preparing entry; the first running/freezing/checking/done must be ordered.
    assert.ok(seq[1]! > seq[0]! && seq[2]! > seq[1]! && seq[3]! > seq[2]! && seq[4]! > seq[3]!, `phase order broken for ${attempt.id}: ${seq.join(",")}`);
  }
  // No overlap: the previous attempt's done comes before the next attempt's running.
  for (let i = 1; i < finished.attempts.length; i++) {
    const previousDone = indexOf(finished.attempts[i - 1]!.id, "done");
    const nextRunning = indexOf(finished.attempts[i]!.id, "running");
    assert.ok(previousDone < nextRunning, "attempts must run serially");
  }

  // Rating updates leave phase/transitions alone; a second runBatch does not restart completed attempts.
  const firstAttempt = finished.attempts[0]!;
  const transitionsBefore = finished.transitions.length;
  setAttemptRating(labRoot, batchId, firstAttempt.id, { state: "rated", note: "可用" });
  const rated = readBatch(labRoot, batchId);
  assert.equal(rated.attempts[0]!.rating.state, "rated");
  assert.equal(rated.attempts[0]!.phase, "done");
  assert.equal(rated.transitions.length, transitionsBefore);
  const trialsBefore = fs.readFileSync(path.join(labRoot, "library", "trials", `${firstAttempt.trialId}.json`), "utf8");
  const again = await runBatch(labRoot, batchId);
  assert.equal(again.status, "complete");
  assert.equal(again.attempts.filter((attempt) => attempt.phase === "done").length, 6);
  assert.equal(fs.readFileSync(path.join(labRoot, "library", "trials", `${firstAttempt.trialId}.json`), "utf8"), trialsBefore);
  console.log("PASS lab batch: persisted round-robin attempts, claim before work, distinct phases, serial order and independent rating");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
