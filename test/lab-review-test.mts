import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { appResponse } from "../server/apps.mts";
import { createBatch, readBatch } from "../server/lab-batch.mts";
import { resolveLabPreview } from "../server/lab-preview.mts";
import { getPublicReview, issueReviewPreviewTicket, readReviewRecord, resolveReviewItem, ReviewError, saveReviewEvaluation, sealBatchReview } from "../server/lab-review.mts";
import { prepareStart, verifyStart } from "../server/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-review-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function writeTrial(trialId: string, startDirectory: string, sample: string, withDist: boolean) {
  const trialDir = path.join(labRoot, "library", "trials", trialId);
  if (withDist) {
    const start = verifyStart(startDirectory);
    const files = new Map<string, Buffer>();
    for (const row of start.files) files.set(row.path, fs.readFileSync(path.join(startDirectory, "workspace", row.path)));
    files.set("dist/index.html", Buffer.from(`<!doctype html><p>${trialId}</p>`));
    const frozenDir = path.join(trialDir, "frozen");
    fs.mkdirSync(frozenDir, { recursive: true });
    const manifestFiles = [];
    let total = 0;
    for (const [rel, data] of files) {
      const full = path.join(frozenDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data);
      manifestFiles.push({ path: rel, sha256: sha(data), size: data.length });
      total += data.length;
    }
    fs.writeFileSync(path.join(trialDir, "frozen.json"), JSON.stringify({ format: 1, trialId, at: new Date().toISOString(), digest: sha(JSON.stringify(manifestFiles)), totalBytes: total, files: manifestFiles }));
  }
  fs.writeFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), JSON.stringify({
    id: trialId, batchId: "review-batch", sample, prompt: labSamples.find((row) => row.id === sample)?.prompt ?? "",
    status: "completed", env: { startDirectory }, model: { provider: "qwen-lan", id: "Qwen3.8-27B" },
  }));
}

function markBatch(batchId: string, phases: { phase: string; trialId?: string; error?: string }[]) {
  const file = path.join(labRoot, "library", "batches", `${batchId}.json`);
  const batch = JSON.parse(fs.readFileSync(file, "utf8")) as ReturnType<typeof readBatch>;
  batch.status = "complete";
  batch.attempts.forEach((attempt, index) => {
    const next = phases[index];
    if (!next) return;
    attempt.phase = next.phase as typeof attempt.phase;
    if (next.trialId) attempt.trialId = next.trialId;
    if (next.error) attempt.error = next.error;
    if (next.phase === "cancelled" || next.phase === "done" || next.phase === "failed") attempt.finishedAt = new Date().toISOString();
  });
  fs.writeFileSync(file, JSON.stringify(batch, null, 2));
  return batch;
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
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "qwen-lan", id: "Qwen3.8-27B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });

  const batchId = `review-${suffix}`;
  createBatch({ labRoot, batchId, owner, mode: "mock", mockScenario: "read", questions: [{ sample: "bookmarks", repeats: 4, startDirectory: start.directory }] });
  const initial = readBatch(labRoot, batchId);
  const [a0, a1, a2, a3] = initial.attempts.map((attempt) => attempt.id);
  assert.ok(a0 && a1 && a2 && a3);
  writeTrial(a0, start.directory, "bookmarks", true);
  writeTrial(a1, start.directory, "bookmarks", true);
  writeTrial(a2, start.directory, "bookmarks", false); // finished but no build/preview package
  markBatch(batchId, [
    { phase: "done", trialId: a0 },
    { phase: "failed", trialId: a1, error: "自查失败" },
    { phase: "done", trialId: a2 },
    { phase: "cancelled" },
  ]);

  // Not sealed yet; unfinished batches cannot be sealed.
  assert.throws(() => getPublicReview(labRoot, batchId), (error: unknown) => error instanceof ReviewError && error.status === 409);
  const openId = `review-${suffix}-open`;
  createBatch({ labRoot, batchId: openId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start.directory }] });
  const openFile = path.join(labRoot, "library", "batches", `${openId}.json`);
  const openBatch = JSON.parse(fs.readFileSync(openFile, "utf8")) as ReturnType<typeof readBatch>;
  openBatch.attempts[0]!.phase = "running";
  fs.writeFileSync(openFile, JSON.stringify(openBatch, null, 2));
  assert.throws(() => sealBatchReview(labRoot, openId), (error: unknown) => error instanceof ReviewError && error.status === 409);

  // Sealing freezes the evaluable set: failed-with-preview is included, no-artifact/cancelled excluded.
  const sealed = sealBatchReview(labRoot, batchId, { randomInt: () => 0 });
  assert.equal(sealed.total, 2);
  assert.equal(sealed.excludedCount, 2);
  assert.equal(sealed.state, "sealed");
  assert.match(sealed.note, /单模型批次.*无法隐藏.*模型选型/);
  assert.match(sealed.note, /自.*署名.*标记/);
  assert.equal(sealed.items.length, 2);
  for (const item of sealed.items) {
    assert.deepEqual(Object.keys(item).sort(), ["prompt", "reviewPoints", "ticket", "title"]);
    assert.ok(item.ticket.startsWith("review-"));
    assert.equal(item.title, labSamples[0]!.title);
    assert.equal(item.prompt, labSamples[0]!.prompt);
  }
  // Injected rng=0 swaps the two items: persisted order is the reverse of the attempt order.
  const record = readReviewRecord(labRoot, batchId)!;
  assert.deepEqual(record.items.map((item) => item.attemptId), [a1, a0]);
  assert.equal(record.evaluations && Object.keys(record.evaluations).length, 0);
  // The public projection leaks no trial/attempt ids, paths, check results, timing or source order.
  const serialized = JSON.stringify(sealed);
  for (const hidden of [a0, a1, a2, start.directory, "trial-", "stopReason", "self-check", "自查失败", "requests", "duration", "observedModel", "check"]) {
    assert.ok(!serialized.includes(hidden), `public review leaked ${hidden}`);
  }
  // Sealing again returns the same frozen order and tickets.
  const again = sealBatchReview(labRoot, batchId, { randomInt: () => 0 });
  assert.deepEqual(again, sealed);
  const ticketA = record.items[0]!.ticket;
  const ticketB = record.items[1]!.ticket;
  assert.throws(() => resolveReviewItem(labRoot, batchId, "review-unknown"), (error: unknown) => error instanceof ReviewError && error.status === 404);

  // Evaluation progress: later moves to the end and is not scored; re-judging works; stale revision conflicts.
  const v0 = getPublicReview(labRoot, batchId);
  const [firstTicket, secondTicket] = [v0.items[0]!.ticket, v0.items[1]!.ticket];
  assert.equal(firstTicket, record.items[0]!.ticket);
  assert.equal(v0.progress.nextTicket, firstTicket);
  saveReviewEvaluation(labRoot, batchId, firstTicket, { choice: "later", revision: v0.revision });
  const v1 = getPublicReview(labRoot, batchId);
  assert.equal(v1.progress.evaluated, 0, "later is not counted as judged");
  assert.equal(v1.progress.later, 1);
  assert.equal(v1.progress.pending, 1);
  assert.equal(v1.progress.remaining, 2);
  assert.equal(v1.progress.nextTicket, secondTicket, "the untouched item comes before the later item");
  assert.equal(v1.items[0]!.evaluation?.choice, "later");
  assert.notEqual(v1.revision, v0.revision);
  assert.throws(() => saveReviewEvaluation(labRoot, batchId, secondTicket, { choice: "usable", revision: v0.revision }), (error: unknown) => error instanceof ReviewError && error.status === 409 && /刷新/.test(error.message));
  assert.deepEqual(getPublicReview(labRoot, batchId), v1, "conflicting write must not change persisted progress");
  saveReviewEvaluation(labRoot, batchId, secondTicket, { choice: "usable", revision: v1.revision });
  const v2 = getPublicReview(labRoot, batchId);
  assert.equal(v2.progress.evaluated, 1);
  assert.equal(v2.progress.later, 1);
  assert.equal(v2.progress.nextTicket, firstTicket, "only the skipped item remains and is now next");
  saveReviewEvaluation(labRoot, batchId, firstTicket, { choice: "needs-work", selfMarked: true, revision: v2.revision });
  const v3 = getPublicReview(labRoot, batchId);
  assert.equal(v3.progress.evaluated, 2);
  assert.equal(v3.progress.later, 0);
  assert.equal(v3.progress.remaining, 0);
  assert.equal(v3.progress.nextTicket, undefined);
  assert.equal(v3.items[0]!.evaluation?.choice, "needs-work");
  assert.equal(v3.items[0]!.evaluation?.selfMarked, true);
  const persisted = readReviewRecord(labRoot, batchId)!;
  assert.equal(persisted.revision, v3.revision);

  // Preview ticket for a review item is opaque and serves that item's artifact only.
  const previewTicket = issueReviewPreviewTicket(labRoot, batchId, ticketA);
  assert.ok(!previewTicket.url.includes(a0) && !previewTicket.url.includes(a1) && !previewTicket.url.includes("trial-"), "preview URL must not name the attempt or trial");
  const match = previewTicket.url.match(/^\/api\/apps\/lab\/preview\/([^/]+)\/index\.html$/);
  assert.ok(match);
  const html = resolveLabPreview(labRoot, decodeURIComponent(match[1]!), "index.html").data.toString("utf8");
  assert.equal(html, `<!doctype html><p>${a1}</p>`);

  // A zero-evaluable batch seals cleanly with an empty item list (handled as an exception, no fake rating).
  const emptyId = `review-${suffix}-empty`;
  createBatch({ labRoot, batchId: emptyId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start.directory }] });
  markBatch(emptyId, [{ phase: "cancelled" }]);
  const empty = sealBatchReview(labRoot, emptyId);
  assert.equal(empty.total, 0);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.excludedCount, 1);

  // HTTP wiring: auth required, seal/get sanitized, preview ticket route returns opaque URL.
  let mode: "anonymous" | "authenticated" = "anonymous";
  const server = http.createServer(async (req, res) => {
    const result = await appResponse(req, new URL(req.url!, `http://${req.headers.host}`), mode, path.join(root, "no-grant"));
    res.writeHead(result.code, { "Content-Type": "application/json" }).end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(`${origin}/api/apps/lab/review?batchId=${batchId}`)).status, 401);
    assert.equal((await fetch(`${origin}/api/apps/lab/review/preview-ticket`, { method: "POST" })).status, 401);
    mode = "authenticated";
    const get = await fetch(`${origin}/api/apps/lab/review?batchId=${batchId}`);
    assert.equal(get.status, 200);
    const bodyText = await get.text();
    assert.ok(!bodyText.includes(a0) && !bodyText.includes(a1) && !bodyText.includes("trial-"));
    const parsed = JSON.parse(bodyText) as { total: number; revision: string; items: { ticket: string }[] };
    assert.equal(parsed.total, 2);
    const evalOk = await fetch(`${origin}/api/apps/lab/review/evaluate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[1]!.ticket, choice: "usable", revision: parsed.revision }) });
    assert.equal(evalOk.status, 200);
    const evalBody = (await evalOk.json()) as { revision: string };
    assert.notEqual(evalBody.revision, parsed.revision);
    const evalConflict = await fetch(`${origin}/api/apps/lab/review/evaluate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[1]!.ticket, choice: "later", revision: parsed.revision }) });
    assert.equal(evalConflict.status, 409);
    assert.match(((await evalConflict.json()) as { error: string }).error, /刷新/);
    const pt = await fetch(`${origin}/api/apps/lab/review/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[0]!.ticket }) });
    assert.equal(pt.status, 200);
    const ptBody = (await pt.json()) as { url: string };
    assert.match(ptBody.url, /^\/api\/apps\/lab\/preview\/[^/]+\/index\.html$/);
    assert.ok(!ptBody.url.includes(a0) && !ptBody.url.includes(a1));
    const unknownPt = await fetch(`${origin}/api/apps/lab/review/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: "review-nope" }) });
    assert.equal(unknownPt.status, 404);
    const sealedViaHttp = await fetch(`${origin}/api/apps/lab/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId: emptyId }) });
    assert.equal(sealedViaHttp.status, 200);
    assert.equal(((await sealedViaHttp.json()) as { total: number }).total, 0);
    const unfinishedHttp = await fetch(`${origin}/api/apps/lab/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId: openId }) });
    assert.equal(unfinishedHttp.status, 409);
  } finally {
    server.close();
  }

  console.log("PASS lab review: single-item anonymous tickets, frozen evaluable set, persisted random order, no leak of source/results/timing, opaque preview ticket and zero-item sealing");
} finally {
  delete process.env.PI_MOBILE_LAB_DIR;
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
