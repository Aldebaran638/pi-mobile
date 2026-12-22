// Blind review sessions for a frozen batch: single-item absolute evaluation, server-random order
// persisted at seal time, and a public projection that exposes only anonymous tickets and question
// content (never source trial, execution order, check results or timing).
import { randomBytes, randomInt } from "node:crypto";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { labSamples } from "../frontend/src/domain/labSamples.ts";
import { extractTrialArtifacts, type TrialArtifacts } from "./lab-artifact.mts";
import { readBatch, type BatchAttempt } from "./lab-batch.mts";
import { issueLabPreviewTicket } from "./lab-preview.mts";

export class ReviewError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type ReviewChoice = "usable" | "needs-work" | "later";
export interface ReviewEvaluation { choice: ReviewChoice; note?: string; selfMarked?: boolean; updatedAt: string }

export interface ReviewItemInternal {
  ticket: string;
  attemptId: string;
  title: string;
  prompt: string;
  reviewPoints: string;
}

export interface PublicReviewItem {
  ticket: string;
  title: string;
  prompt: string;
  reviewPoints: string;
  evaluation?: { choice: ReviewChoice; note?: string; selfMarked?: boolean; updatedAt: string };
}

export interface ReviewRecord {
  format: 1;
  batchId: string;
  sealedAt: string;
  state: "sealed" | "revealed";
  note: string;
  items: ReviewItemInternal[];
  evaluations: Record<string, ReviewEvaluation>;
  excludedCount: number;
  revision: string;
  revealedAt?: string;
}

export interface PublicReviewView {
  state: "sealed" | "revealed";
  sealedAt: string;
  note: string;
  revision: string;
  total: number;
  excludedCount: number;
  items: PublicReviewItem[];
  progress: { evaluated: number; later: number; pending: number; remaining: number; nextTicket?: string };
}

const NOTE = "本批次为单模型批次（所有作品使用同一模型线路）：逐件匿名评价只隐藏来源、执行顺序、检查结果与耗时，无法隐藏你已经知道的模型选型；作品自带的署名或模型标识允许保留并可在评价中标记。";

function reviewFile(labRoot: string, batchId: string) {
  return path.join(labRoot, "library", "reviews", `${batchId}.json`);
}

function writeReview(labRoot: string, record: ReviewRecord) {
  const dir = path.join(labRoot, "library", "reviews");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = reviewFile(labRoot, record.batchId);
  const temp = `${file}.tmp-${randomUUID()}`;
  fs.writeFileSync(temp, JSON.stringify(record, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}

export function readReviewRecord(labRoot: string, batchId: string): ReviewRecord | undefined {
  const file = reviewFile(labRoot, batchId);
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8")) as ReviewRecord;
}

function publicView(record: ReviewRecord): PublicReviewView {
  const items: PublicReviewItem[] = record.items.map((item) => {
    const evaluation = record.evaluations[item.ticket];
    return {
      ticket: item.ticket, title: item.title, prompt: item.prompt, reviewPoints: item.reviewPoints,
      ...(evaluation ? { evaluation: { choice: evaluation.choice, ...(evaluation.note ? { note: evaluation.note } : {}), ...(evaluation.selfMarked ? { selfMarked: true } : {}), updatedAt: evaluation.updatedAt } } : {}),
    };
  });
  const evaluated = items.filter((item) => item.evaluation && item.evaluation.choice !== "later").length;
  const later = items.filter((item) => item.evaluation?.choice === "later").length;
  const pending = items.length - evaluated - later;
  const nextUnseen = items.find((item) => !item.evaluation);
  const nextLater = items.find((item) => item.evaluation?.choice === "later");
  const nextTicket = nextUnseen?.ticket ?? nextLater?.ticket;
  return {
    state: record.state, sealedAt: record.sealedAt, note: record.note, revision: record.revision || "",
    total: items.length, excludedCount: record.excludedCount, items,
    progress: { evaluated, later, pending, remaining: pending + later, ...(nextTicket ? { nextTicket } : {}) },
  };
}

function artifactsIndex(labRoot: string, attempt: BatchAttempt): TrialArtifacts | undefined {
  const trialId = attempt.trialId ?? attempt.id;
  try {
    const file = path.join(labRoot, "library", "trials", trialId, "artifacts.json");
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8")) as TrialArtifacts;
    return extractTrialArtifacts(labRoot, trialId, { startDirectory: attempt.startDirectory });
  } catch {
    return undefined;
  }
}

function previewable(labRoot: string, attempt: BatchAttempt): boolean {
  const index = artifactsIndex(labRoot, attempt);
  return !!index?.artifacts.some((row) => row.path === "dist/index.html");
}

function shuffle<T>(items: T[], rng: (max: number) => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.max(0, Math.min(i, Math.floor(rng(i + 1))));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** Seal the batch: freeze the evaluable set, randomize its order and persist the anonymous tickets. */
export function sealBatchReview(labRoot: string, batchId: string, options: { randomInt?: (max: number) => number } = {}): PublicReviewView {
  const existing = readReviewRecord(labRoot, batchId);
  if (existing) return publicView(existing);
  const batch = readBatch(labRoot, batchId);
  const unfinished = batch.attempts.filter((attempt) => ["preparing", "running", "freezing", "checking"].includes(attempt.phase));
  if (unfinished.length > 0 || batch.activeAttempt) throw new ReviewError(409, "还有试做未结束，不能封批");
  const eligible: ReviewItemInternal[] = [];
  for (const attempt of batch.attempts) {
    if (attempt.phase !== "done" && attempt.phase !== "failed") continue;
    if (!previewable(labRoot, attempt)) continue;
    const sample = labSamples.find((row) => row.id === attempt.sample);
    const trialId = attempt.trialId ?? attempt.id;
    let prompt = sample?.prompt ?? "";
    try {
      const trial = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), "utf8")) as { prompt?: string };
      if (typeof trial.prompt === "string" && trial.prompt) prompt = trial.prompt;
    } catch { /* Fall back to the sample's frozen prompt. */ }
    eligible.push({
      ticket: `review-${randomBytes(18).toString("base64url")}`,
      attemptId: trialId,
      title: sample?.title ?? attempt.sample,
      prompt,
      reviewPoints: sample?.review ?? "",
    });
  }
  const ordered = shuffle(eligible, options.randomInt ?? ((max) => randomInt(max)));
  const record: ReviewRecord = {
    format: 1, batchId, sealedAt: new Date().toISOString(), state: "sealed", note: NOTE,
    items: ordered, evaluations: {}, excludedCount: batch.attempts.length - ordered.length,
    revision: randomUUID(),
  };
  writeReview(labRoot, record);
  return publicView(record);
}

/** Public, pre-reveal projection: only tickets and question content; no source ids or results. */
export function getPublicReview(labRoot: string, batchId: string): PublicReviewView {
  const record = readReviewRecord(labRoot, batchId);
  if (!record) throw new ReviewError(409, "还没有封批，先完成封批");
  return publicView(record);
}

export function resolveReviewItem(labRoot: string, batchId: string, ticket: string): ReviewItemInternal {
  const record = readReviewRecord(labRoot, batchId);
  if (!record) throw new ReviewError(409, "还没有封批");
  const item = record.items.find((row) => row.ticket === ticket);
  if (!item) throw new ReviewError(404, "匿名作品票据无效");
  return item;
}

/** Issue a fresh opaque preview ticket for one review item; the URL names no trial or attempt. */
export function issueReviewPreviewTicket(labRoot: string, batchId: string, ticket: string): { url: string; expiresAt: string } {
  const item = resolveReviewItem(labRoot, batchId, ticket);
  try {
    const issued = issueLabPreviewTicket(labRoot, item.attemptId);
    return { url: issued.url, expiresAt: issued.expiresAt };
  } catch (error) {
    throw new ReviewError(409, error instanceof Error ? error.message : "无法预览");
  }
}

export function saveReviewEvaluation(labRoot: string, batchId: string, ticket: string, evaluation: { choice: ReviewChoice; note?: string; selfMarked?: boolean; revision: string }): ReviewRecord {
  const record = readReviewRecord(labRoot, batchId);
  if (!record) throw new ReviewError(409, "还没有封批");
  if (record.state === "revealed") throw new ReviewError(409, "已揭晓，首轮评价已锁定");
  if (!evaluation.revision) throw new ReviewError(400, "缺少修订号");
  if (evaluation.revision !== record.revision) throw new ReviewError(409, "其他设备已更新，请刷新进度后重试");
  const item = record.items.find((row) => row.ticket === ticket);
  if (!item) throw new ReviewError(404, "匿名作品票据无效");
  if (!["usable", "needs-work", "later"].includes(evaluation.choice)) throw new ReviewError(400, "评价选项不合法");
  record.evaluations[ticket] = {
    choice: evaluation.choice,
    ...(evaluation.note ? { note: evaluation.note } : {}),
    ...(evaluation.selfMarked ? { selfMarked: true } : {}),
    updatedAt: new Date().toISOString(),
  };
  record.revision = randomUUID();
  writeReview(labRoot, record);
  return record;
}
