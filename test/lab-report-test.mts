import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { appResponse } from "../server/apps.mts";
import { createBatch, readBatch } from "../server/lab/lab-batch.mts";
import { buildLabReport, ReportError } from "../server/lab/lab-report.mts";

const root = fs.mkdtempSync(path.join(tmpdir(), "lab-report-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const startDir = path.join(root, "start");
fs.mkdirSync(startDir, { recursive: true });

function writeTrial(trialId: string, patch: Record<string, unknown>) {
  const dir = path.join(labRoot, "library", "trials");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${trialId}.json`), JSON.stringify({
    id: trialId, batchId: patch.batchId ?? "report-main", sample: "bookmarks", prompt: "题面",
    createdAt: new Date().toISOString(), ...patch,
  }));
}
function writeCheck(trialId: string, outcome: "passed" | "failed" | "unknown", at: string) {
  const dir = path.join(labRoot, "library", "trials", trialId, "checks", `check-${at}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({ format: 1, trialId, checkId: `check-${at}`, checkedAt: at, outcome, reasons: [] }));
}
function markBatch(batchId: string, patches: { phase: string; trialId?: string; claimedAt?: string; stopReason?: string; error?: string }[]) {
  const file = path.join(labRoot, "library", "batches", `${batchId}.json`);
  const batch = JSON.parse(fs.readFileSync(file, "utf8")) as ReturnType<typeof readBatch>;
  batch.status = "complete";
  batch.attempts.forEach((attempt, index) => {
    const next = patches[index];
    if (!next) return;
    attempt.phase = next.phase as typeof attempt.phase;
    if (next.trialId) attempt.trialId = next.trialId;
    if (next.claimedAt) attempt.claimedAt = next.claimedAt;
    if (next.stopReason) attempt.stopReason = next.stopReason as typeof attempt.stopReason;
    if (next.error) attempt.error = next.error;
  });
  fs.writeFileSync(file, JSON.stringify(batch, null, 2));
}
function writeReview(batchId: string, state: "sealed" | "revealed", entries: { attemptId: string; choice: "usable" | "needs-work" | "later" | undefined }[]) {
  const dir = path.join(labRoot, "library", "reviews");
  fs.mkdirSync(dir, { recursive: true });
  const items = entries.map((entry, index) => ({ ticket: `review-${index}-${entry.attemptId}`, attemptId: entry.attemptId, sourceOrder: index + 1, sample: "bookmarks", title: "书签", prompt: "题面", reviewPoints: "要点" }));
  const evaluations: Record<string, { choice: string; updatedAt: string }> = {};
  entries.forEach((entry, index) => { if (entry.choice) evaluations[items[index]!.ticket] = { choice: entry.choice, updatedAt: new Date().toISOString() }; });
  fs.writeFileSync(path.join(dir, `${batchId}.json`), JSON.stringify({
    format: 1, batchId, sealedAt: new Date().toISOString(), state, revision: "rev", note: "单模型批次",
    items, evaluations, excludedCount: 0, ...(state === "revealed" ? { revealedAt: new Date().toISOString(), firstRound: evaluations } : {}),
  }, null, 2));
}

try {
  // 1. Acceptance-shaped sample: 6 planned, 1 not started, 5 started.
  const mainId = `report-${suffix}-main`;
  createBatch({ labRoot, batchId: mainId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 6, startDirectory: startDir }] });
  const ids = readBatch(labRoot, mainId).attempts.map((attempt) => attempt.id);
  const [a0, a1, a2, a3, a4, a5] = ids;
  assert.ok(a0 && a1 && a2 && a3 && a4 && a5);
  const now = new Date().toISOString();
  for (const id of [a0, a1, a2, a3]) writeTrial(id, { batchId: mainId, status: "completed", stopReason: "delivered", startedAt: now });
  writeTrial(a4, { batchId: mainId, status: "failed", stopReason: "token-limit", startedAt: now, error: "limit" });
  writeCheck(a0, "passed", "2026-12-23T01:00:00.000Z");
  writeCheck(a1, "passed", "2026-12-23T01:00:00.000Z");
  writeCheck(a2, "passed", "2026-12-23T01:00:00.000Z");
  writeCheck(a3, "failed", "2026-12-23T01:00:00.000Z");
  writeReview(mainId, "revealed", [
    { attemptId: a0, choice: "usable" }, { attemptId: a1, choice: "usable" },
    { attemptId: a2, choice: "needs-work" }, { attemptId: a3, choice: "usable" },
  ]);
  markBatch(mainId, [
    { phase: "done", trialId: a0 }, { phase: "done", trialId: a1 }, { phase: "done", trialId: a2 },
    { phase: "done", trialId: a3 }, { phase: "failed", trialId: a4, stopReason: "token-limit" }, { phase: "cancelled" },
  ]);
  const report = buildLabReport(labRoot, mainId);
  assert.equal(report.planned, 6);
  assert.equal(report.notStarted, 1);
  assert.equal(report.prepareFailed, 0);
  assert.equal(report.started, 5);
  assert.equal(report.independentQualified, 2);
  assert.equal(report.rates.denominator, 5);
  assert.equal(report.rates.independentQualified, 2 / 5);
  assert.equal(report.program.passed, 3);
  assert.equal(report.program.failed, 1);
  assert.equal(report.program.judged, 4);
  assert.equal(report.program.passRate, 3 / 4);
  assert.equal(report.human.satisfied, 3);
  assert.equal(report.human.dissatisfied, 1);
  assert.equal(report.human.judged, 4);
  assert.equal(report.human.satisfactionRate, 3 / 4);
  assert.deepEqual(
    Object.fromEntries(report.reasons.map((row) => [row.code, row.count])),
    { "check-failed": 1, "human-dissatisfied": 1, "token-limit": 1 },
  );
  assert.match(report.note, /保守/);
  assert.match(report.note, /不归咎/);
  assert.match(report.definition, /独立合格.*限额内自主交付.*必检通过.*人工满意/);
  const outcomeA0 = report.outcomes.find((row) => row.attemptId === a0)!;
  assert.equal(outcomeA0.stage, "started");
  assert.equal(outcomeA0.qualified, true);
  assert.equal(report.outcomes.find((row) => row.attemptId === a2)?.reason, "human-dissatisfied");
  assert.equal(report.outcomes.find((row) => row.attemptId === a3)?.reason, "check-failed");
  assert.equal(report.outcomes.find((row) => row.attemptId === a4)?.reason, "token-limit");
  assert.equal(report.outcomes.find((row) => row.attemptId === a5)?.stage, "not-started");

  // 2. Preparation failures and never-started attempts are listed separately; zero started means no division.
  const zeroId = `report-${suffix}-zero`;
  createBatch({ labRoot, batchId: zeroId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 3, startDirectory: startDir }] });
  const [b0, b1, b2] = readBatch(labRoot, zeroId).attempts.map((attempt) => attempt.id);
  assert.ok(b0 && b1 && b2);
  writeTrial(b2, { batchId: zeroId, status: "failed", stopReason: "error", createdAt: now });
  markBatch(zeroId, [
    { phase: "failed", claimedAt: now, error: "无法创建容器" },
    { phase: "cancelled" },
    { phase: "failed", trialId: b2, claimedAt: now, error: "准备失败" },
  ]);
  const zero = buildLabReport(labRoot, zeroId);
  assert.equal(zero.planned, 3);
  assert.equal(zero.notStarted, 1);
  assert.equal(zero.prepareFailed, 2);
  assert.equal(zero.started, 0);
  assert.equal(zero.independentQualified, 0);
  assert.equal(zero.rates.independentQualified, null, "zero started must not divide by zero");
  assert.equal(zero.program.passRate, null);
  assert.equal(zero.human.satisfactionRate, null);
  assert.equal(zero.reasons.length, 0);

  // 3. Started execution failure is listed with its own reason and never counted as success.
  const errorId = `report-${suffix}-error`;
  createBatch({ labRoot, batchId: errorId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: startDir }] });
  const c0 = readBatch(labRoot, errorId).attempts[0]!.id;
  writeTrial(c0, { batchId: errorId, status: "failed", stopReason: "error", startedAt: now, error: "模型不可用" });
  markBatch(errorId, [{ phase: "failed", trialId: c0, stopReason: "error" }]);
  const failedReport = buildLabReport(labRoot, errorId);
  assert.equal(failedReport.started, 1);
  assert.equal(failedReport.independentQualified, 0);
  assert.equal(failedReport.rates.independentQualified, 0);
  assert.equal(failedReport.reasons[0]?.code, "error");
  assert.match(failedReport.reasons[0]?.label ?? "", /故障|错误/);

  // 2b. Explicit program/human denominators with unknown/later/missing coverage listed separately.
  const denomId = `report-${suffix}-denom`;
  createBatch({ labRoot, batchId: denomId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 6, startDirectory: startDir }] });
  const denomIds = readBatch(labRoot, denomId).attempts.map((attempt) => attempt.id);
  const [d0, d1, d2, d3, d4, d5] = denomIds;
  assert.ok(d0 && d1 && d2 && d3 && d4 && d5);
  for (const id of [d0, d1, d2, d3, d4]) writeTrial(id, { batchId: denomId, status: "completed", stopReason: "delivered", startedAt: now });
  writeTrial(d5, { batchId: denomId, status: "failed", stopReason: "error", startedAt: now });
  writeCheck(d0, "passed", "2026-12-23T01:00:00.000Z");
  writeCheck(d1, "passed", "2026-12-23T01:00:00.000Z");
  writeCheck(d2, "failed", "2026-12-23T01:00:00.000Z");
  writeCheck(d3, "unknown", "2026-12-23T01:00:00.000Z");
  writeReview(denomId, "revealed", [
    { attemptId: d0, choice: "usable" }, { attemptId: d1, choice: "needs-work" },
    { attemptId: d2, choice: "usable" }, { attemptId: d3, choice: "later" },
  ]);
  markBatch(denomId, [
    { phase: "done", trialId: d0 }, { phase: "done", trialId: d1 }, { phase: "done", trialId: d2 },
    { phase: "done", trialId: d3 }, { phase: "done", trialId: d4 }, { phase: "failed", trialId: d5, stopReason: "error" },
  ]);
  const denom = buildLabReport(labRoot, denomId);
  assert.equal(denom.started, 6);
  assert.equal(denom.independentQualified, 1);
  assert.equal(denom.program.passed, 2);
  assert.equal(denom.program.failed, 1);
  assert.equal(denom.program.unknown, 1);
  assert.equal(denom.program.missing, 2);
  assert.equal(denom.program.judged, 3);
  assert.equal(denom.program.passRate, 2 / 3);
  assert.deepEqual(denom.program.coverage, { judged: 3, unknown: 1, missing: 2, totalStarted: 6 });
  assert.equal(denom.human.satisfied, 2);
  assert.equal(denom.human.dissatisfied, 1);
  assert.equal(denom.human.later, 1);
  assert.equal(denom.human.pending, 2);
  assert.equal(denom.human.judged, 3);
  assert.equal(denom.human.satisfactionRate, 2 / 3);
  assert.deepEqual(denom.human.coverage, { judged: 3, later: 1, pending: 2, totalStarted: 6, revealed: true });
  assert.equal(denom.reasons.find((row) => row.code === "check-unknown")?.count, 1);
  assert.equal(denom.reasons.find((row) => row.code === "error")?.count, 1);

  // 2c. Single-question repeats and cross-question performance are reported separately; rules are versioned.
  const groupId = `report-${suffix}-group`;
  createBatch({ labRoot, batchId: groupId, owner, mode: "mock", questions: [
    { sample: "bookmarks", repeats: 3, startDirectory: startDir },
    { sample: "signup", repeats: 1, startDirectory: startDir },
  ] });
  const groupAttempts = readBatch(labRoot, groupId).attempts;
  assert.equal(groupAttempts.length, 4);
  for (const attempt of groupAttempts) {
    writeTrial(attempt.id, { batchId: groupId, sample: attempt.sample, status: "completed", stopReason: "delivered", startedAt: now });
    writeCheck(attempt.id, attempt.sample === "bookmarks" ? "passed" : "failed", "2026-12-23T01:00:00.000Z");
  }
  writeReview(groupId, "revealed", groupAttempts.map((attempt) => ({ attemptId: attempt.id, choice: "usable" as const })));
  markBatch(groupId, groupAttempts.map((attempt) => ({ phase: "done", trialId: attempt.id })));
  const grouped = buildLabReport(labRoot, groupId);
  assert.equal(grouped.rates.independentQualified, 3 / 4);
  assert.equal(grouped.byQuestion.length, 2);
  const bookmarks = grouped.byQuestion.find((row) => row.sample === "bookmarks")!;
  const signup = grouped.byQuestion.find((row) => row.sample === "signup")!;
  assert.equal(bookmarks.planned, 3);
  assert.equal(bookmarks.started, 3);
  assert.equal(bookmarks.independentQualified, 3);
  assert.equal(bookmarks.rate, 1);
  assert.equal(signup.planned, 1);
  assert.equal(signup.started, 1);
  assert.equal(signup.independentQualified, 0);
  assert.equal(signup.rate, 0);
  assert.equal(grouped.crossQuestion.questionCount, 2);
  assert.equal(grouped.crossQuestion.startedQuestions, 2);
  assert.equal(grouped.crossQuestion.qualifiedQuestions, 1);
  assert.equal(grouped.crossQuestion.qualifiedQuestionRate, 0.5);
  assert.equal(grouped.crossQuestion.maxRepeats, 3);
  assert.match(grouped.crossQuestion.note, /单题.*重复/);
  assert.match(grouped.crossQuestion.note, /跨题.*不按重复次数/);
  assert.equal(grouped.rates.qualifiedQuestionRate, 0.5);
  assert.equal(grouped.rules.version, "lab-report-v1");
  assert.match(grouped.rules.checkScope, /通用检查/);
  assert.match(grouped.rules.checkScope, /人工盲评/);
  assert.match(grouped.rules.checkScope, /专属断言/);
  assert.match(grouped.rules.humanSatisfaction, /人工满意.*人工判定/);
  assert.match(grouped.rules.programPass, /程序通过.*程序结论/);

  // 4. An unrevealed review blocks reporting (no source mapping leak); HTTP requires auth.
  const hiddenId = `report-${suffix}-hidden`;
  createBatch({ labRoot, batchId: hiddenId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 1, startDirectory: startDir }] });
  writeReview(hiddenId, "sealed", [{ attemptId: readBatch(labRoot, hiddenId).attempts[0]!.id, choice: "usable" }]);
  assert.throws(() => buildLabReport(labRoot, hiddenId), (error: unknown) => error instanceof ReportError && error.status === 409 && /揭晓/.test(error.message));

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
    assert.equal((await fetch(`${origin}/api/apps/lab/report?batchId=${mainId}`)).status, 401);
    mode = "authenticated";
    const response = await fetch(`${origin}/api/apps/lab/report?batchId=${mainId}`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { independentQualified: number; started: number; rates: { independentQualified: number } };
    assert.equal(body.independentQualified, 2);
    assert.equal(body.started, 5);
    assert.equal(body.rates.independentQualified, 0.4);
    assert.equal((await fetch(`${origin}/api/apps/lab/report?batchId=${hiddenId}`)).status, 409);
    assert.equal((await fetch(`${origin}/api/apps/lab/report?batchId=${mainId}`, { method: "PUT" })).status, 405);
  } finally {
    server.close();
  }

  console.log("PASS lab report: independent qualification 2/5 over started trials, preparation/not-started listed separately, failure reasons itemized, zero-started null rate and unrevealed report blocked");
} finally {
  delete process.env.PI_MOBILE_LAB_DIR;
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
