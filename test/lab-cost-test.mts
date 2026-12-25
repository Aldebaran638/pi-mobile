import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createBatch, readBatch } from "../server/lab/lab-batch.mts";
import { buildLabReport } from "../server/lab/lab-report.mts";

const root = fs.mkdtempSync(path.join(tmpdir(), "lab-cost-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const startDir = path.join(root, "start");
fs.mkdirSync(startDir, { recursive: true });
const now = new Date().toISOString();

function hashTree(dir: string) {
  const hash = createHash("sha256");
  const walk = (rel = "") => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, next);
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile()) { hash.update(next); hash.update(fs.readFileSync(full)); }
    }
  };
  if (fs.existsSync(dir)) walk();
  return hash.digest("hex");
}

function writeTrial(trialId: string, patch: Record<string, unknown>) {
  const dir = path.join(labRoot, "library", "trials");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${trialId}.json`), JSON.stringify({ id: trialId, sample: "bookmarks", prompt: "题面", createdAt: now, ...patch }));
}
function writeCheck(trialId: string, outcome: "passed" | "failed" | "unknown") {
  const dir = path.join(labRoot, "library", "trials", trialId, "checks", "check-1");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({ format: 1, trialId, checkId: "check-1", checkedAt: now, outcome, reasons: [] }));
}
function writeTrace(trialId: string, batchId: string, events: Record<string, unknown>[]) {
  const dir = path.join(labRoot, "library", "trials", trialId, "trace");
  fs.mkdirSync(dir, { recursive: true });
  let seq = 0;
  const lines = events.map((event) => JSON.stringify({ seq: ++seq, at: 1_700_000_000_000 + seq, trialId, batchId, startDigest: "d".repeat(64), ...event }));
  fs.writeFileSync(path.join(dir, "segment-000001.jsonl"), lines.join("\n") + "\n");
  fs.writeFileSync(path.join(labRoot, "library", "trials", trialId, "trace-index.json"), JSON.stringify({
    format: 1, trialId, batchId, owner, startDigest: "d".repeat(64), sample: "bookmarks", repeatIndex: 0,
    collectedAt: now, events: seq, firstSeq: 1, lastSeq: seq, gaps: [], duplicateSeqs: [], truncated: false, droppedEvents: 0, usageUnknownEvents: 0,
    segments: [{ file: "segment-000001.jsonl", events: seq, bytes: 1, firstSeq: 1, lastSeq: seq }],
  }));
}
function writeReview(batchId: string, entries: { attemptId: string; choice: "usable" | "needs-work" | "later" }[]) {
  const dir = path.join(labRoot, "library", "reviews");
  fs.mkdirSync(dir, { recursive: true });
  const items = entries.map((entry, index) => ({ ticket: `review-${batchId}-${index}`, attemptId: entry.attemptId, sourceOrder: index + 1, sample: "bookmarks", title: "书签", prompt: "题面", reviewPoints: "要点" }));
  const evaluations: Record<string, { choice: string; updatedAt: string }> = {};
  entries.forEach((entry, index) => { evaluations[items[index]!.ticket] = { choice: entry.choice, updatedAt: now }; });
  fs.writeFileSync(path.join(dir, `${batchId}.json`), JSON.stringify({
    format: 1, batchId, sealedAt: now, state: "revealed", revision: "rev", note: "单模型批次", items, evaluations, excludedCount: 0, revealedAt: now, firstRound: evaluations,
  }, null, 2));
}
function markBatch(batchId: string, patches: { phase: string; trialId?: string; claimedAt?: string }[]) {
  const file = path.join(labRoot, "library", "batches", `${batchId}.json`);
  const batch = JSON.parse(fs.readFileSync(file, "utf8")) as ReturnType<typeof readBatch>;
  batch.status = "complete";
  batch.attempts.forEach((attempt, index) => {
    const next = patches[index];
    if (!next) return;
    attempt.phase = next.phase as typeof attempt.phase;
    if (next.trialId) attempt.trialId = next.trialId;
    if (next.claimedAt) attempt.claimedAt = next.claimedAt;
  });
  fs.writeFileSync(file, JSON.stringify(batch, null, 2));
}
function request(id: string, attempt: number, extra: Record<string, unknown> = {}) {
  return { type: "provider_request", source: "provider", requestId: id, attempt, model: "Muse-Glimmer-1.5-30B", ...extra };
}
function response(id: string, usage: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { type: "provider_response", source: "provider", requestId: id, status: 200, confirmed: true, usageKnown: true, usageSource: "provider-reported", ...usage, ...extra };
}

try {
  // 1. Clean total: 10000 known tokens across actual calls (incl. one retry and one failed trial),
  // 2 independent qualified -> 5000 per qualified; duplicate trace frames dedup by requestId; blocked request excluded.
  const mainId = `cost-${suffix}-main`;
  createBatch({ labRoot, batchId: mainId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 4, startDirectory: startDir }] });
  const [c0, c1, c2, c3] = readBatch(labRoot, mainId).attempts.map((attempt) => attempt.id);
  assert.ok(c0 && c1 && c2 && c3);
  for (const id of [c0, c1]) writeTrial(id, { batchId: mainId, status: "completed", stopReason: "delivered", startedAt: now, observedModel: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinkingLevel: "low" } });
  writeTrial(c2, { batchId: mainId, status: "failed", stopReason: "token-limit", startedAt: now, observedModel: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinkingLevel: "low" } });
  writeCheck(c0, "passed"); writeCheck(c1, "passed");
  writeReview(mainId, [{ attemptId: c0, choice: "usable" }, { attemptId: c1, choice: "usable" }]);
  markBatch(mainId, [{ phase: "done", trialId: c0 }, { phase: "done", trialId: c1 }, { phase: "failed", trialId: c2 }, { phase: "cancelled" }]);
  writeTrace(c0, mainId, [
    request("http-1", 1),
    response("http-1", { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 200, cacheWriteTokens: 50, reasoningTokens: 100, usage: 1500 }, { durationMs: 120 }),
    // Duplicate delivery of the same request id must not be counted twice.
    response("http-1", { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 200, cacheWriteTokens: 50, reasoningTokens: 100, usage: 1500 }, { durationMs: 120 }),
    request("http-2", 2, { sameAsPrevious: true, linkedRequestId: "http-1" }),
    response("http-2", { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, usage: 1500 }, { durationMs: 80 }),
  ]);
  writeTrace(c1, mainId, [
    request("http-1", 1),
    response("http-1", { inputTokens: 3000, outputTokens: 2000, cacheReadTokens: 500, cacheWriteTokens: 0, reasoningTokens: 0, usage: 5000 }, { durationMs: 200 }),
  ]);
  writeTrace(c2, mainId, [
    request("http-1", 1),
    response("http-1", { inputTokens: 1200, outputTokens: 800, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, usage: 2000 }, { durationMs: 90 }),
    request("http-2", 2),
    { type: "budget_blocked", source: "provider", requestId: "http-2", reason: "token-limit" },
  ]);
  const beforeRead = hashTree(labRoot);
  const mainReport = buildLabReport(labRoot, mainId);
  assert.equal(hashTree(labRoot), beforeRead, "building a report must be read-only");
  assert.equal(mainReport.independentQualified, 2);
  assert.equal(mainReport.started, 3);
  const cost = mainReport.cost;
  assert.equal(cost.actualCalls, 4, "two c0 calls + c1 + c2; duplicate response and blocked request excluded");
  assert.equal(cost.knownCalls, 4);
  assert.equal(cost.missingCalls, 0);
  assert.equal(cost.failedCalls, 0);
  assert.equal(cost.retryCalls, 1);
  assert.equal(cost.blockedRequests, 1);
  assert.equal(cost.totalTokensKnown, 10000);
  assert.equal(cost.inputTokensKnown, 6200);
  assert.equal(cost.outputTokensKnown, 3800);
  assert.equal(cost.cacheReadTokensKnown, 700);
  assert.equal(cost.cacheWriteTokensKnown, 50);
  assert.equal(cost.reasoningTokensKnown, 100);
  assert.equal(cost.durationMsKnown, 490);
  assert.equal(cost.durationKnownCalls, 4);
  assert.equal(cost.incomplete, false);
  assert.deepEqual(cost.incompleteReasons, []);
  assert.equal(cost.tokensPerQualified.value, 5000);
  assert.equal(cost.tokensPerQualified.qualified, 2);
  assert.equal(cost.tokensPerQualified.incomplete, false);
  assert.match(cost.note, /不推断订阅额度/);
  assert.equal(cost.calls.length, 4);
  const retryCall = cost.calls.find((row) => row.requestId === "http-2" && row.trialId === c0)!;
  assert.equal(retryCall.retry, true);
  assert.equal(retryCall.retriedFrom, "http-1");
  assert.equal(retryCall.provider, "intranet");
  assert.equal(retryCall.model, "Muse-Glimmer-1.5-30B");
  assert.equal(retryCall.inputTokens, 1000);
  assert.equal(retryCall.cacheReadTokens, 0);
  const failedTrialCall = cost.calls.find((row) => row.trialId === c2)!;
  assert.equal(failedTrialCall.totalTokens, 2000, "calls from a failed trial still count as production consumption");
  assert.match(mainReport.rules.cost, /独立合格数/);
  assert.match(mainReport.rules.cost, /零合格/);
  // JSON/API shape exposes cost and call details.
  assert.equal(JSON.parse(JSON.stringify(mainReport)).cost.calls.length, 4);

  // 2. A missing usage/failed call marks the total incomplete; known part is reported without fake zeros.
  const missingId = `cost-${suffix}-missing`;
  createBatch({ labRoot, batchId: missingId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: startDir }] });
  const m0 = readBatch(labRoot, missingId).attempts[0]!.id;
  writeTrial(m0, { batchId: missingId, status: "completed", stopReason: "delivered", startedAt: now });
  writeCheck(m0, "passed");
  writeReview(missingId, [{ attemptId: m0, choice: "usable" }]);
  markBatch(missingId, [{ phase: "done", trialId: m0 }]);
  writeTrace(m0, missingId, [
    request("http-1", 1),
    { type: "provider_response", source: "provider", requestId: "http-1", status: 503, confirmed: true, usageKnown: false, usageSource: "unknown", failed: true, durationMs: 300 },
    request("http-2", 2, { sameAsPrevious: true, linkedRequestId: "http-1" }),
    response("http-2", { inputTokens: 2500, outputTokens: 1500, cacheReadTokens: 0, cacheWriteTokens: 0, usage: 4000 }, { durationMs: 100 }),
  ]);
  const missingReport = buildLabReport(labRoot, missingId);
  assert.equal(missingReport.cost.actualCalls, 2);
  assert.equal(missingReport.cost.knownCalls, 1);
  assert.equal(missingReport.cost.missingCalls, 1);
  assert.equal(missingReport.cost.failedCalls, 1);
  assert.equal(missingReport.cost.retryCalls, 1);
  assert.equal(missingReport.cost.totalTokensKnown, 4000);
  assert.equal(missingReport.cost.incomplete, true);
  assert.ok(missingReport.cost.incompleteReasons.some((reason) => /缺少用量|缺少/.test(reason)));
  assert.equal(missingReport.cost.tokensPerQualified.value, 4000);
  assert.equal(missingReport.cost.tokensPerQualified.incomplete, true);
  assert.match(missingReport.cost.tokensPerQualified.note, /不完整/);
  assert.equal(missingReport.cost.calls.find((call) => call.requestId === "http-1")?.failed, true);
  assert.equal(missingReport.cost.calls.find((call) => call.requestId === "http-1")?.usageKnown, false);

  // 3. Zero qualified: cost totals still visible, per-qualified cost is not computed (no division by zero).
  const zeroId = `cost-${suffix}-zero`;
  createBatch({ labRoot, batchId: zeroId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: startDir }] });
  const z0 = readBatch(labRoot, zeroId).attempts[0]!.id;
  writeTrial(z0, { batchId: zeroId, status: "failed", stopReason: "error", startedAt: now });
  markBatch(zeroId, [{ phase: "failed", trialId: z0 }]);
  writeTrace(z0, zeroId, [request("http-1", 1), response("http-1", { inputTokens: 600, outputTokens: 400, usage: 1000 }, { durationMs: 50 })]);
  const zeroReport = buildLabReport(labRoot, zeroId);
  assert.equal(zeroReport.independentQualified, 0);
  assert.equal(zeroReport.cost.totalTokensKnown, 1000);
  assert.equal(zeroReport.cost.breakdownMissingCalls, 1, "cache breakdown missing is flagged separately, not treated as zero");
  assert.equal(zeroReport.cost.tokensPerQualified.value, null);
  assert.match(zeroReport.cost.tokensPerQualified.note, /不可计算|除零/);
  assert.equal(zeroReport.cost.incomplete, false);

  console.log("PASS lab cost: requestId dedup, input/output/cache/reasoning/duration/retry/failed tokens, 10000/2=5000, missing marks incomplete, zero-qualified null, report reads are pure");
} finally {
  delete process.env.PI_MOBILE_LAB_DIR;
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
