// Batch report foundation: what started, what never started or failed in preparation, and the
// conservative independent-delivery rate (within-limit autonomous delivery + required check passed +
// human satisfied) over all started trials. Platform/preparation outcomes are listed separately and
// never blamed on the model.
import fs from "node:fs";
import path from "node:path";
import { readBatch, type BatchAttempt } from "./lab-batch.mts";
import { readReviewRecord, type ReviewChoice } from "./lab-review.mts";
import type { TrialRecord } from "./lab-run.mts";

export class ReportError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type ReportReason =
  | "request-limit" | "token-limit" | "over-limit" | "unknown-usage" | "timeout" | "help" | "empty" | "aborted" | "stopped" | "error"
  | "check-failed" | "check-unknown" | "check-missing" | "human-dissatisfied" | "human-pending";

const REASON_LABEL: Record<ReportReason, string> = {
  "request-limit": "超出请求次数上限",
  "token-limit": "超出 Token 上限",
  "over-limit": "在途请求超出限额",
  "unknown-usage": "用量未知，停止新增请求",
  timeout: "超过独立限时",
  help: "主动求助或等待外援",
  empty: "空答",
  aborted: "执行被中止",
  stopped: "人工停止",
  error: "执行过程故障或模型错误",
  "check-failed": "必检未通过",
  "check-unknown": "必检结果未知",
  "check-missing": "未完成必检",
  "human-dissatisfied": "人工判断不满意",
  "human-pending": "尚未完成人工盲评",
};

export interface ReportOutcome {
  attemptId: string;
  sample: string;
  repeatIndex: number;
  stage: "not-started" | "prepare-failed" | "started";
  delivered: boolean;
  qualified: boolean;
  reason?: ReportReason;
  reasonLabel?: string;
}

export interface LabReport {
  format: 1;
  batchId: string;
  generatedAt: string;
  planned: number;
  notStarted: number;
  prepareFailed: number;
  started: number;
  independentQualified: number;
  rates: { independentQualified: number | null; denominator: number };
  program: { passed: number; failed: number; unknown: number; missing: number; judged: number; passRate: number | null };
  human: { satisfied: number; dissatisfied: number; later: number; pending: number; judged: number; satisfactionRate: number | null };
  reasons: { code: ReportReason; label: string; count: number }[];
  outcomes: ReportOutcome[];
  definition: string;
  note: string;
}

function latestCheckOutcome(labRoot: string, trialId: string): "passed" | "failed" | "unknown" | "missing" {
  const dir = path.join(labRoot, "library", "trials", trialId, "checks");
  if (!fs.existsSync(dir)) return "missing";
  const results: { outcome?: string; checkedAt?: string }[] = [];
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, "result.json");
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { outcome?: string; checkedAt?: string };
      if (parsed.outcome === "passed" || parsed.outcome === "failed" || parsed.outcome === "unknown") results.push(parsed);
    } catch { /* Skip a damaged check result. */ }
  }
  if (!results.length) return "missing";
  results.sort((a, b) => String(b.checkedAt ?? "").localeCompare(String(a.checkedAt ?? "")));
  return results[0]!.outcome as "passed" | "failed" | "unknown";
}

function readTrial(labRoot: string, trialId: string): TrialRecord | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), "utf8")) as TrialRecord;
  } catch {
    return undefined;
  }
}

function wasStarted(trial: TrialRecord | undefined): boolean {
  if (!trial) return false;
  if (trial.startedAt) return true;
  if (trial.status === "completed") return true;
  if (trial.observedModel) return true;
  if (trial.requestStats && trial.requestStats.forwarded > 0) return true;
  return false;
}

/** Build the conservative independent-delivery report for one sealed/revealed batch. */
export function buildLabReport(labRoot: string, batchId: string): LabReport {
  const batch = readBatch(labRoot, batchId);
  const review = readReviewRecord(labRoot, batchId);
  if (review && review.state !== "revealed") throw new ReportError(409, "盲评揭晓后才能汇总成绩");
  const humanChoices = new Map<string, ReviewChoice>();
  if (review?.state === "revealed") {
    for (const item of review.items) {
      const choice = review.evaluations[item.ticket]?.choice;
      if (choice) humanChoices.set(item.attemptId, choice);
    }
  }
  const reasonsCount = new Map<ReportReason, number>();
  const outcomes: ReportOutcome[] = [];
  let notStarted = 0;
  let prepareFailed = 0;
  let started = 0;
  let qualified = 0;
  const program = { passed: 0, failed: 0, unknown: 0, missing: 0, judged: 0, passRate: null as number | null };
  const human = { satisfied: 0, dissatisfied: 0, later: 0, pending: 0, judged: 0, satisfactionRate: null as number | null };
  const addReason = (code: ReportReason) => reasonsCount.set(code, (reasonsCount.get(code) ?? 0) + 1);

  for (const attempt of batch.attempts as BatchAttempt[]) {
    const trialId = attempt.trialId ?? attempt.id;
    const trial = readTrial(labRoot, trialId);
    if (!wasStarted(trial)) {
      const claimed = Boolean(attempt.claimedAt || trial);
      if (claimed) prepareFailed++;
      else notStarted++;
      outcomes.push({
        attemptId: trialId, sample: attempt.sample, repeatIndex: attempt.repeatIndex,
        stage: claimed ? "prepare-failed" : "not-started", delivered: false, qualified: false,
      });
      continue;
    }
    started++;
    const delivered = trial?.status === "completed" && (trial.stopReason === "delivered" || trial.stopReason === undefined);
    const check = latestCheckOutcome(labRoot, trialId);
    if (check === "passed") program.passed++;
    else if (check === "failed") { program.failed++; program.judged++; }
    else if (check === "unknown") program.unknown++;
    else program.missing++;
    if (check === "passed") program.judged++;
    const choice = humanChoices.get(trialId);
    if (choice === "usable") { human.satisfied++; human.judged++; }
    else if (choice === "needs-work") { human.dissatisfied++; human.judged++; }
    else if (choice === "later") human.later++;
    else human.pending++;

    let reason: ReportReason | undefined;
    if (!delivered) {
      const stop = trial?.stopReason;
      if (trial?.usage?.overBudget) reason = "over-limit";
      else if (stop === "request-limit" || stop === "token-limit" || stop === "unknown-usage" || stop === "timeout" || stop === "help" || stop === "empty" || stop === "aborted" || stop === "stopped" || stop === "error") reason = stop;
      else reason = "error";
    } else if (trial?.usage?.overBudget) {
      reason = "over-limit";
    } else if (check === "failed") reason = "check-failed";
    else if (check === "unknown") reason = "check-unknown";
    else if (check === "missing") reason = "check-missing";
    else if (choice !== "usable") reason = choice === "needs-work" ? "human-dissatisfied" : "human-pending";

    if (reason) addReason(reason);
    else qualified++;
    outcomes.push({
      attemptId: trialId, sample: attempt.sample, repeatIndex: attempt.repeatIndex,
      stage: "started", delivered, qualified: !reason,
      ...(reason ? { reason, reasonLabel: REASON_LABEL[reason] } : {}),
    });
  }
  program.passRate = program.judged > 0 ? program.passed / program.judged : null;
  human.satisfactionRate = human.judged > 0 ? human.satisfied / human.judged : null;
  const rate = started > 0 ? qualified / started : null;
  const reasons = [...reasonsCount.entries()]
    .map(([code, count]) => ({ code, label: REASON_LABEL[code], count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return {
    format: 1, batchId, generatedAt: new Date().toISOString(),
    planned: batch.attempts.length, notStarted, prepareFailed, started,
    independentQualified: qualified,
    rates: { independentQualified: rate, denominator: started },
    program, human, reasons, outcomes,
    definition: "独立合格 = 限额内自主交付且必检通过且人工满意；分母为全部开始执行的试做数。",
    note: "独立合格率按实际交付保守计算：准备失败与未启动单独列出；已启动后出现故障、中止、求助、超限或结果未知都不计为成功，并单独列出原因——这些是运行环境或流程结果，不归咎于模型能力。",
  };
}
