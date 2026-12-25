import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { appResponse } from "../server/apps.mts";
import { createBatch, readBatch } from "../server/lab/lab-batch.mts";
import { resolveLabPreview } from "../server/lab/lab-preview.mts";
import { getPublicReview, issueReviewPreviewTicket, readReviewRecord, resolveReviewItem, revealBatchReview, ReviewError, saveReviewEvaluation, sealBatchReview } from "../server/lab/lab-review.mts";
import { prepareStart, verifyStart } from "../server/lab/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-review-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function writeTrial(trialId: string, startDirectory: string, sample: string, withDist: boolean, batch = "review-batch") {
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
    id: trialId, batchId: batch, sample, prompt: labSamples.find((row) => row.id === sample)?.prompt ?? "",
    status: "completed", env: { startDirectory }, model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B" },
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
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });

  const batchId = `review-${suffix}`;
  createBatch({ labRoot, batchId, owner, mode: "mock", mockScenario: "read", questions: [{ sample: "bookmarks", repeats: 4, startDirectory: start.directory }] });
  const initial = readBatch(labRoot, batchId);
  const [a0, a1, a2, a3] = initial.attempts.map((attempt) => attempt.id);
  assert.ok(a0 && a1 && a2 && a3);
  writeTrial(a0, start.directory, "bookmarks", true, batchId);
  writeTrial(a1, start.directory, "bookmarks", true, batchId);
  // A minimal archived trace for the first trial: trace visibility must stay hidden until reveal.
  const traceDirA = path.join(labRoot, "library", "trials", a0, "trace");
  fs.mkdirSync(traceDirA, { recursive: true });
  fs.writeFileSync(path.join(traceDirA, "segment-000001.jsonl"), JSON.stringify({ seq: 1, at: 1_700_000_000_000, trialId: a0, batchId, startDigest: start.manifest.digest, source: "host", type: "sample" }) + "\n");
  fs.writeFileSync(path.join(labRoot, "library", "trials", a0, "trace-index.json"), JSON.stringify({ format: 1, trialId: a0, batchId, owner, startDigest: start.manifest.digest, sample: "bookmarks", repeatIndex: 0, collectedAt: new Date().toISOString(), events: 1, firstSeq: 1, lastSeq: 1, gaps: [], duplicateSeqs: [], truncated: false, droppedEvents: 0, usageUnknownEvents: 0, segments: [{ file: "segment-000001.jsonl", events: 1, bytes: 1, firstSeq: 1, lastSeq: 1 }] }));
  writeTrial(a2, start.directory, "bookmarks", false, batchId); // finished but no build/preview package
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
  assert.equal("revealed" in sealed, false, "pre-reveal view has no mapping");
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
  assert.throws(() => revealBatchReview(labRoot, batchId, { confirm: true, revision: v0.revision }), (error: unknown) => error instanceof ReviewError && error.status === 409 && /2 件未明确判断/.test(error.message));
  assert.throws(() => revealBatchReview(labRoot, batchId, { confirm: false, revision: v0.revision }), (error: unknown) => error instanceof ReviewError && error.status === 400);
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

  // An all-dissatisfied batch still finishes cleanly at reveal without fabricating any positive rating.
  const badId = `review-${suffix}-allbad`;
  createBatch({ labRoot, batchId: badId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start.directory }] });
  const badAttempt = readBatch(labRoot, badId).attempts[0]!.id;
  writeTrial(badAttempt, start.directory, "bookmarks", true, badId);
  markBatch(badId, [{ phase: "done", trialId: badAttempt }]);
  const badSealed = sealBatchReview(labRoot, badId);
  saveReviewEvaluation(labRoot, badId, badSealed.items[0]!.ticket, { choice: "needs-work", revision: badSealed.revision });
  const badJudged = getPublicReview(labRoot, badId);
  const badRevealed = revealBatchReview(labRoot, badId, { confirm: true, revision: badJudged.revision });
  assert.equal(badRevealed.state, "revealed");
  assert.equal(badRevealed.revealed?.items.length, 1);
  assert.equal(badRevealed.revealed?.items[0]!.choice, "needs-work");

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
    const parsed = JSON.parse(bodyText) as { total: number; revision: string; items: { ticket: string }[]; revealed?: unknown };
    assert.equal(parsed.total, 2);
    assert.equal(parsed.revealed, undefined, "pre-reveal HTTP projection carries no mapping");
    const traceHidden = await fetch(`${origin}/api/apps/lab/trace?trialId=${a0}`);
    assert.equal(traceHidden.status, 409);
    assert.match(((await traceHidden.json()) as { error: string }).error, /揭晓后/);
    const evalOk = await fetch(`${origin}/api/apps/lab/review/evaluate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[1]!.ticket, choice: "usable", revision: parsed.revision }) });
    assert.equal(evalOk.status, 200);
    const evalBody = (await evalOk.json()) as { revision: string };
    assert.notEqual(evalBody.revision, parsed.revision);
    const evalConflict = await fetch(`${origin}/api/apps/lab/review/evaluate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[1]!.ticket, choice: "later", revision: parsed.revision }) });
    assert.equal(evalConflict.status, 409);
    assert.match(((await evalConflict.json()) as { error: string }).error, /刷新/);
    const revealNoConfirm = await fetch(`${origin}/api/apps/lab/review/reveal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, confirm: false, revision: evalBody.revision }) });
    assert.equal(revealNoConfirm.status, 400);
    const revealedRes = await fetch(`${origin}/api/apps/lab/review/reveal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, confirm: true, revision: evalBody.revision }) });
    assert.equal(revealedRes.status, 200);
    const revealedView = (await revealedRes.json()) as { state: string; revision: string; revealed?: { items: { ticket: string; attemptId: string; trialId: string; sample: string; order: number; choice: string; traceAvailable: boolean; traceUrl?: string }[] } };
    assert.equal(revealedView.state, "revealed");
    assert.ok(revealedView.revealed);
    assert.equal(revealedView.revealed.items.length, 2);
    const mappedA0 = revealedView.revealed.items.find((row) => row.trialId === a0);
    assert.ok(mappedA0);
    assert.equal(mappedA0.sample, "bookmarks");
    assert.equal(mappedA0.choice, "usable");
    assert.equal(revealedView.revealed.items.find((row) => row.trialId === a1)?.choice, "needs-work");
    assert.equal(revealedView.revealed.items.find((row) => row.trialId === a1)?.selfMarked, true);
    assert.equal(mappedA0.traceAvailable, true);
    assert.equal(mappedA0.traceUrl, `/api/apps/lab/trace?trialId=${a0}`);
    assert.equal(revealedView.revealed.items.find((row) => row.trialId === a1)?.traceAvailable, false);
    assert.notEqual(revealedView.revision, evalBody.revision);
    const locked = await fetch(`${origin}/api/apps/lab/review/evaluate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[1]!.ticket, choice: "needs-work", revision: revealedView.revision }) });
    assert.equal(locked.status, 409);
    assert.match(((await locked.json()) as { error: string }).error, /揭晓/);
    const traceOpen = await fetch(`${origin}/api/apps/lab/trace?trialId=${a0}`);
    assert.equal(traceOpen.status, 200);
    assert.equal(((await traceOpen.json()) as { events: unknown[] }).events.length, 1);
    const pt = await fetch(`${origin}/api/apps/lab/review/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: parsed.items[0]!.ticket }) });
    assert.equal(pt.status, 200);
    const ptBody = (await pt.json()) as { url: string };
    assert.match(ptBody.url, /^\/api\/apps\/lab\/preview\/[^/]+\/index\.html$/);
    assert.ok(!ptBody.url.includes(a0) && !ptBody.url.includes(a1));
    const unknownPt = await fetch(`${origin}/api/apps/lab/review/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId, ticket: "review-nope" }) });
    assert.equal(unknownPt.status, 404);
    const sealedViaHttp = await fetch(`${origin}/api/apps/lab/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId: emptyId }) });
    assert.equal(sealedViaHttp.status, 200);
    const emptyView = (await sealedViaHttp.json()) as { total: number; revision: string; state: string };
    assert.equal(emptyView.total, 0);
    const emptyReveal = await fetch(`${origin}/api/apps/lab/review/reveal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId: emptyId, confirm: true, revision: emptyView.revision }) });
    assert.equal(emptyReveal.status, 200);
    const emptyRevealed = (await emptyReveal.json()) as { state: string; revealed?: { items: unknown[] }; items: unknown[] };
    assert.equal(emptyRevealed.state, "revealed");
    assert.deepEqual(emptyRevealed.revealed?.items, []);
    assert.deepEqual(emptyRevealed.items, []);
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
