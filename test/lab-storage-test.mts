import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { claimNextAttempt, createBatch, finishAttempt, readBatch, setAttemptPhase } from "../server/lab/lab-batch.mts";
import { labBatchAction, labBatchesState } from "../server/lab/lab-batches-app.mts";
import { appResponse } from "../server/apps.mts";
import { labStorageUsage } from "../server/lab/lab-storage.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-storage-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;

function hashTree(dir: string) {
  const hash = createHash("sha256");
  const walk = (rel = "") => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, next);
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile()) {
        const stat = fs.statSync(full);
        hash.update(`${next}:${stat.size}:${stat.mtimeMs}:`);
        hash.update(fs.readFileSync(full));
      }
    }
  };
  walk();
  return hash.digest("hex");
}

function fakeTrial(id: string, bytes: number) {
  const dir = path.join(labRoot, "library", "trials");
  fs.mkdirSync(path.join(dir, id, "frozen"), { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, status: "completed", delivery: { directory: path.join(dir, id, "frozen") } }));
  fs.writeFileSync(path.join(dir, id, "frozen.json"), JSON.stringify({ format: 1, trialId: id }));
  fs.writeFileSync(path.join(dir, id, "frozen", "index.html"), "x".repeat(bytes));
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
  const makeStart = (name: string) => prepareStart({
    root, destination: path.join(root, name),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write"] },
  }).directory;
  const start = makeStart("start");
  const startGone = makeStart("start-gone");
  const startTampered = makeStart("start-tampered");

  // A finished source batch with one fake trial artifact on disk.
  createBatch({ labRoot, batchId: "src", owner: "owner", mode: "mock", mockScenario: "read", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start }] });
  const srcAttempt = claimNextAttempt(labRoot, "src")!;
  setAttemptPhase(labRoot, "src", srcAttempt.id, "running");
  finishAttempt(labRoot, "src", srcAttempt.id, { status: "done", trialId: srcAttempt.id, stopReason: "delivered" });
  fakeTrial(srcAttempt.id, 2048);

  // Read-only snapshot: repeated reads do not touch any file or start any work.
  const before = hashTree(labRoot);
  const snapshot = labBatchesState(labRoot);
  const snapshotAgain = labBatchesState(labRoot);
  assert.equal(hashTree(labRoot), before, "reading the batch snapshot must be read-only");
  assert.deepEqual(snapshot, snapshotAgain);
  assert.equal(snapshot.batches.length, 1);
  assert.equal(snapshot.batches[0]!.batchId, "src");
  assert.ok(snapshot.storage.totalBytes > 2048);
  assert.equal(snapshot.storage.batches.count, 1);
  assert.equal(snapshot.storage.trials.count, 1);
  assert.ok(snapshot.storage.trials.frozenBytes >= 2048);

  // Rating is accepted only for ended attempts and leaves phase/transitions untouched.
  const transitionsBefore = readBatch(labRoot, "src").transitions.length;
  const rated = labBatchAction(labRoot, { action: "rate", batchId: "src", attemptId: srcAttempt.id, state: "rated", note: "可用" });
  assert.equal(rated.code, 200);
  const ratedBatch = readBatch(labRoot, "src");
  assert.equal(ratedBatch.attempts[0]!.rating.state, "rated");
  assert.equal(ratedBatch.attempts[0]!.rating.note, "可用");
  assert.equal(ratedBatch.attempts[0]!.phase, "done");
  assert.equal(ratedBatch.transitions.length, transitionsBefore);

  // Copy reruns the same questions in a new batch, keeps provenance, and leaves the source untouched.
  const sourceBeforeCopy = fs.readFileSync(path.join(labRoot, "library", "batches", "src.json"), "utf8");
  const copied = labBatchAction(labRoot, { action: "copy", batchId: "src", newBatchId: "src-copy" });
  assert.equal(copied.code, 200);
  const copy = readBatch(labRoot, "src-copy");
  assert.equal(copy.sourceBatchId, "src");
  assert.equal(copy.attempts.length, 1);
  assert.equal(copy.attempts[0]!.sourceAttemptId, srcAttempt.id);
  assert.notEqual(copy.attempts[0]!.id, srcAttempt.id);
  assert.equal(copy.attempts[0]!.phase, "preparing");
  assert.equal(fs.readFileSync(path.join(labRoot, "library", "batches", "src.json"), "utf8"), sourceBeforeCopy);
  assert.equal(readBatch(labRoot, "src").attempts[0]!.phase, "done");

  // Rating a still-preparing attempt is refused.
  const earlyRate = labBatchAction(labRoot, { action: "rate", batchId: "src-copy", attemptId: copy.attempts[0]!.id, state: "rated" });
  assert.equal(earlyRate.code, 409);
  assert.match((earlyRate.body as { error: string }).error, /还没结束/);

  // Copying with a missing or tampered start gives a readable error and creates no batch.
  createBatch({ labRoot, batchId: "gone", owner: "owner", mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: startGone }] });
  fs.rmSync(startGone, { recursive: true, force: true });
  const goneCopy = labBatchAction(labRoot, { action: "copy", batchId: "gone", newBatchId: "gone-copy" });
  assert.equal(goneCopy.code, 400);
  assert.match((goneCopy.body as { error: string }).error, /起点不可用/);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "batches", "gone-copy.json")), false);
  createBatch({ labRoot, batchId: "tampered", owner: "owner", mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: startTampered }] });
  fs.writeFileSync(path.join(startTampered, "workspace/src/main.jsx"), "// changed\n");
  const tamperedCopy = labBatchAction(labRoot, { action: "copy", batchId: "tampered", newBatchId: "tampered-copy" });
  assert.equal(tamperedCopy.code, 400);
  assert.match((tamperedCopy.body as { error: string }).error, /起点不可用.*内容已变化/);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "batches", "tampered-copy.json")), false);

  // Cleanup requires confirmation and preserves a trial artifact still referenced by another batch.
  const usageBefore = labStorageUsage(labRoot);
  const unconfirmed = labBatchAction(labRoot, { action: "cleanup", batchId: "src" });
  assert.equal(unconfirmed.code, 400);
  assert.match((unconfirmed.body as { error: string }).error, /确认清理/);
  assert.ok(fs.existsSync(path.join(labRoot, "library", "batches", "src.json")));
  const cleanedShared = labBatchAction(labRoot, { action: "cleanup", batchId: "src", confirm: true });
  assert.equal(cleanedShared.code, 200);
  const cleanupShared = (cleanedShared.body as { cleanup: { removedTrials: string[]; keptShared: string[]; freedBytes: number } }).cleanup;
  assert.deepEqual(cleanupShared.keptShared, [srcAttempt.id]);
  assert.deepEqual(cleanupShared.removedTrials, []);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "batches", "src.json")), false);
  assert.ok(fs.existsSync(path.join(labRoot, "library", "trials", `${srcAttempt.id}.json`)), "shared trial record must survive");
  assert.ok(fs.existsSync(path.join(labRoot, "library", "trials", srcAttempt.id, "frozen", "index.html")), "shared frozen result must survive");
  assert.ok(labStorageUsage(labRoot).totalBytes < usageBefore.totalBytes, "removing the batch record frees some storage");

  // An unreferenced finished batch is freed completely; a running batch cannot be cleaned.
  createBatch({ labRoot, batchId: "solo", owner: "owner", mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start }] });
  const soloAttempt = claimNextAttempt(labRoot, "solo")!;
  finishAttempt(labRoot, "solo", soloAttempt.id, { status: "done", trialId: soloAttempt.id, stopReason: "delivered" });
  fakeTrial(soloAttempt.id, 4096);
  const beforeSoloCleanup = labStorageUsage(labRoot).totalBytes;
  const cleanedSolo = labBatchAction(labRoot, { action: "cleanup", batchId: "solo", confirm: true });
  assert.equal(cleanedSolo.code, 200);
  const cleanupSolo = (cleanedSolo.body as { cleanup: { removedTrials: string[]; freedBytes: number } }).cleanup;
  assert.deepEqual(cleanupSolo.removedTrials, [soloAttempt.id]);
  assert.ok(cleanupSolo.freedBytes >= 4096);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "trials", `${soloAttempt.id}.json`)), false);
  assert.equal(fs.existsSync(path.join(labRoot, "library", "trials", soloAttempt.id)), false);
  assert.ok(labStorageUsage(labRoot).totalBytes <= beforeSoloCleanup - 4096);

  createBatch({ labRoot, batchId: "running", owner: "owner", mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start }] });
  claimNextAttempt(labRoot, "running");
  const runningCleanup = labBatchAction(labRoot, { action: "cleanup", batchId: "running", confirm: true });
  assert.equal(runningCleanup.code, 400);
  assert.match((runningCleanup.body as { error: string }).error, /未完成的尝试/);
  assert.ok(fs.existsSync(path.join(labRoot, "library", "batches", "running.json")));

  // HTTP wiring: authenticated read-only snapshot, anonymous rejected, POST actions routed.
  createBatch({ labRoot, batchId: "api", owner: "owner", mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start }] });
  let mode: "anonymous" | "authenticated" = "anonymous";
  const server = http.createServer(async (req, res) => {
    const result = await appResponse(req, new URL(req.url!, "http://localhost"), mode, path.join(root, "no-grant"));
    res.writeHead(result.code).end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/apps/lab/batches`;
  try {
    assert.equal((await fetch(base)).status, 401);
    mode = "authenticated";
    const beforeHttp = hashTree(labRoot);
    const got = await fetch(base);
    assert.equal(got.status, 200);
    const body = (await got.json()) as { batches: { batchId: string }[]; storage: { totalBytes: number } };
    assert.ok(body.batches.some((row) => row.batchId === "api"));
    assert.ok(body.storage.totalBytes > 0);
    assert.equal(hashTree(labRoot), beforeHttp, "GET batches must not modify the library");
    const apiAttempt = readBatch(labRoot, "api").attempts[0]!;
    const post = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "rate", batchId: "api", attemptId: apiAttempt.id, state: "rated" }) });
    assert.equal(post.status, 409);
    assert.match(((await post.json()) as { error: string }).error, /还没结束/);
    assert.equal((await fetch(base, { method: "PUT" })).status, 405);
  } finally {
    server.close();
  }

  console.log("PASS lab storage: read-only snapshot, ended-only rating, copy provenance and bad-start message, confirmed cleanup preserving shared results, HTTP auth wiring");
} finally {
  delete process.env.PI_MOBILE_LAB_DIR;
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
