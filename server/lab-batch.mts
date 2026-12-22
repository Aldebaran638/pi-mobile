// One batch of independent attempts: round-robin order across questions and repeat indices, persisted
// before any claim, serial execution with distinct preparing/running/freezing/checking/terminal phases,
// and a rating state kept separate from the run phase.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { startTrial, trialIdFor, TRIAL_DEFAULTS, type MockScenario, type TrialLimits, type TrialRecord, type TrialStopReason } from "./lab-run.mts";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
export type AttemptPhase = "preparing" | "running" | "freezing" | "checking" | "done" | "failed";
export type RatingState = "unrated" | "rated";

export interface BatchQuestion {
  sample: string;
  repeats: number;
  startDirectory: string;
  skillName?: string;
}

export interface BatchAttempt {
  id: string;
  questionIndex: number;
  sample: string;
  repeatIndex: number;
  startDirectory: string;
  skillName?: string;
  phase: AttemptPhase;
  rating: { state: RatingState; note?: string; updatedAt?: string };
  claimedAt?: string;
  finishedAt?: string;
  trialId?: string;
  stopReason?: TrialStopReason;
  error?: string;
}

export interface BatchTransition { at: string; attempt: string; phase: AttemptPhase; reason?: string }

export interface BatchRecord {
  format: 1;
  labRoot: string;
  batchId: string;
  owner: string;
  mode: "mock" | "real";
  mockScenario?: MockScenario;
  userConfirmed?: boolean;
  egressRulesFile?: string;
  limits: TrialLimits;
  questions: BatchQuestion[];
  attempts: BatchAttempt[];
  activeAttempt?: string;
  status: "created" | "running" | "complete";
  transitions: BatchTransition[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateBatchInput {
  labRoot: string;
  batchId: string;
  owner: string;
  mode: "mock" | "real";
  mockScenario?: MockScenario;
  userConfirmed?: boolean;
  egressRulesFile?: string;
  limits?: Partial<TrialLimits>;
  questions: BatchQuestion[];
}

function batchFile(labRoot: string, batchId: string) {
  return path.join(labRoot, "library", "batches", `${batchId}.json`);
}

function writeBatchFile(labRoot: string, batch: BatchRecord) {
  const dir = path.join(labRoot, "library", "batches");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = batchFile(labRoot, batch.batchId);
  const temp = `${file}.tmp-${randomUUID()}`;
  fs.writeFileSync(temp, JSON.stringify(batch, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}

export function readBatch(labRoot: string, batchId: string): BatchRecord {
  const file = batchFile(labRoot, batchId);
  if (!fs.existsSync(file)) throw new Error(`找不到批次：${batchId}`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as BatchRecord;
}

function touch(batch: BatchRecord) {
  batch.updatedAt = new Date().toISOString();
}

function logPhase(batch: BatchRecord, attemptId: string, phase: AttemptPhase, reason?: string) {
  batch.transitions.push({ at: new Date().toISOString(), attempt: attemptId, phase, ...(reason ? { reason } : {}) });
}

/** Persist a new batch before anything is claimed; attempts follow round-robin order. */
export function createBatch(input: CreateBatchInput): BatchRecord {
  if (!path.isAbsolute(input.labRoot)) throw new Error("实验根目录必须是绝对路径");
  if (!ID.test(input.batchId)) throw new Error("批次标识不合法");
  if (!input.owner.trim() || input.owner.length > 128 || /[\r\n]/.test(input.owner)) throw new Error("实验归属标识不合法");
  if (input.mode !== "mock" && input.mode !== "real") throw new Error("试做模式不合法");
  if (input.mode === "real" && input.userConfirmed !== true) throw new Error("真实运行需要你明确确认");
  if (!Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > 12) throw new Error("批次至少一道题且不超过 12 道");
  const seen = new Set<string>();
  for (const question of input.questions) {
    if (!question.sample || seen.has(question.sample)) throw new Error(`题目重复或为空：${question.sample}`);
    seen.add(question.sample);
    if (!Number.isInteger(question.repeats) || question.repeats < 1 || question.repeats > 20) throw new Error("每题重复次数必须在 1 到 20 之间");
    if (!path.isAbsolute(question.startDirectory) || !fs.existsSync(question.startDirectory)) throw new Error(`找不到冻结起点：${question.startDirectory}`);
  }
  if (fs.existsSync(batchFile(input.labRoot, input.batchId))) throw new Error(`批次已存在，拒绝覆盖：${input.batchId}`);
  const limits: TrialLimits = { ...TRIAL_DEFAULTS, ...input.limits };
  if (!Number.isInteger(limits.maxRequests) || limits.maxRequests < 1 || limits.maxRequests > 500) throw new Error("请求上限必须在 1 到 500 之间");
  if (!Number.isInteger(limits.maxTokens) || limits.maxTokens < 1 || limits.maxTokens > 10_000_000) throw new Error("Token 上限必须在 1 到 1000 万之间");
  if (!Number.isInteger(limits.timeoutMs) || limits.timeoutMs < 1000 || limits.timeoutMs > 600_000) throw new Error("时长上限必须在 1 秒到 10 分钟之间");
  const now = new Date().toISOString();
  const batch: BatchRecord = {
    format: 1, labRoot: input.labRoot, batchId: input.batchId, owner: input.owner, mode: input.mode,
    ...(input.mockScenario ? { mockScenario: input.mockScenario } : {}),
    ...(input.userConfirmed !== undefined ? { userConfirmed: input.userConfirmed } : {}),
    ...(input.egressRulesFile ? { egressRulesFile: input.egressRulesFile } : {}),
    limits, questions: input.questions.map((question) => ({ ...question })), attempts: [],
    status: "created", transitions: [], createdAt: now, updatedAt: now,
  };
  const maxRepeats = Math.max(...input.questions.map((question) => question.repeats));
  for (let repeatIndex = 0; repeatIndex < maxRepeats; repeatIndex++) {
    input.questions.forEach((question, questionIndex) => {
      if (repeatIndex >= question.repeats) return;
      const id = trialIdFor(input.batchId, input.owner, question.sample, repeatIndex);
      if (batch.attempts.some((attempt) => attempt.id === id)) throw new Error("尝试标识冲突");
      const attempt: BatchAttempt = {
        id, questionIndex, sample: question.sample, repeatIndex,
        startDirectory: question.startDirectory,
        ...(question.skillName ? { skillName: question.skillName } : {}),
        phase: "preparing", rating: { state: "unrated" },
      };
      batch.attempts.push(attempt);
      logPhase(batch, id, "preparing", "created");
    });
  }
  writeBatchFile(input.labRoot, batch);
  return batch;
}

/** Claim the next preparing attempt and persist that claim before any container or model work starts. */
export function claimNextAttempt(labRoot: string, batchId: string): BatchAttempt | undefined {
  const batch = readBatch(labRoot, batchId);
  if (batch.activeAttempt) throw new Error(`批次还有未完成的尝试：${batch.activeAttempt}`);
  const attempt = batch.attempts.find((row) => row.phase === "preparing");
  if (!attempt) return undefined;
  attempt.claimedAt = new Date().toISOString();
  batch.activeAttempt = attempt.id;
  batch.status = "running";
  logPhase(batch, attempt.id, "preparing", "claimed");
  touch(batch);
  writeBatchFile(labRoot, batch);
  return attempt;
}

export function setAttemptPhase(labRoot: string, batchId: string, attemptId: string, phase: "running" | "freezing" | "checking") {
  const batch = readBatch(labRoot, batchId);
  const attempt = batch.attempts.find((row) => row.id === attemptId);
  if (!attempt) throw new Error(`找不到尝试：${attemptId}`);
  if (attempt.phase === phase) return;
  attempt.phase = phase;
  logPhase(batch, attemptId, phase);
  touch(batch);
  writeBatchFile(labRoot, batch);
}

export function finishAttempt(labRoot: string, batchId: string, attemptId: string, result: { status: "done" | "failed"; trialId?: string; stopReason?: TrialStopReason; error?: string }) {
  const batch = readBatch(labRoot, batchId);
  const attempt = batch.attempts.find((row) => row.id === attemptId);
  if (!attempt) throw new Error(`找不到尝试：${attemptId}`);
  attempt.phase = result.status;
  attempt.finishedAt = new Date().toISOString();
  if (result.trialId) attempt.trialId = result.trialId;
  if (result.stopReason) attempt.stopReason = result.stopReason;
  if (result.error) attempt.error = result.error;
  logPhase(batch, attemptId, result.status, result.error);
  if (batch.activeAttempt === attemptId) delete batch.activeAttempt;
  touch(batch);
  writeBatchFile(labRoot, batch);
}

/** Only the rating changes; the run phase and its history stay untouched. */
export function setAttemptRating(labRoot: string, batchId: string, attemptId: string, rating: { state: RatingState; note?: string }) {
  const batch = readBatch(labRoot, batchId);
  const attempt = batch.attempts.find((row) => row.id === attemptId);
  if (!attempt) throw new Error(`找不到尝试：${attemptId}`);
  if (rating.state !== "rated" && rating.state !== "unrated") throw new Error("评分状态不合法");
  attempt.rating = { state: rating.state, ...(rating.note ? { note: rating.note } : {}), updatedAt: new Date().toISOString() };
  touch(batch);
  writeBatchFile(labRoot, batch);
}

const runningBatches = new Set<string>();

/** Run all remaining attempts serially in round-robin order, persisting every phase transition. */
export async function runBatch(labRoot: string, batchId: string): Promise<BatchRecord> {
  const key = `${labRoot}|${batchId}`;
  if (runningBatches.has(key)) throw new Error("这个批次已经在运行");
  runningBatches.add(key);
  try {
    for (;;) {
      const attempt = claimNextAttempt(labRoot, batchId);
      if (!attempt) break;
      const batch = readBatch(labRoot, batchId);
      try {
        const { record } = await startTrial({
          labRoot, batchId, owner: batch.owner, sample: attempt.sample, repeatIndex: attempt.repeatIndex,
          startDirectory: attempt.startDirectory, skillName: attempt.skillName,
          mode: batch.mode, ...(batch.mockScenario ? { mockScenario: batch.mockScenario } : {}),
          ...(batch.userConfirmed !== undefined ? { userConfirmed: batch.userConfirmed } : {}),
          ...(batch.egressRulesFile ? { egressRulesFile: batch.egressRulesFile } : {}),
          maxRequests: batch.limits.maxRequests, maxTokens: batch.limits.maxTokens, timeoutMs: batch.limits.timeoutMs,
          onPhase: (phase) => setAttemptPhase(labRoot, batchId, attempt.id, phase),
        });
        finishAttempt(labRoot, batchId, attempt.id, record.status === "completed"
          ? { status: "done", trialId: record.id, stopReason: record.stopReason }
          : { status: "failed", trialId: record.id, ...(record.stopReason ? { stopReason: record.stopReason } : {}), ...(record.error ? { error: record.error } : {}) });
      } catch (error) {
        finishAttempt(labRoot, batchId, attempt.id, { status: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    }
    const final = readBatch(labRoot, batchId);
    final.status = "complete";
    touch(final);
    writeBatchFile(labRoot, final);
    return final;
  } finally {
    runningBatches.delete(key);
  }
}

export type BatchTrialRecord = TrialRecord;
