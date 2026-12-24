// Batch report: how many attempts actually started and delivered, how many were independently
// qualified (within-limit autonomous delivery + required check passed + human satisfied) over all
// started trials, with explicit program/human denominators, unknown/coverage, per-question repeats
// and cross-question performance kept separate. Platform/preparation outcomes are listed separately
// and never blamed on the model.
import fs from "node:fs";
import path from "node:path";
import { labSamples } from "../../frontend/src/domain/labSamples.ts";
import { readBatch, type BatchAttempt } from "./lab-batch.mts";
import { readReviewRecord, type ReviewChoice } from "./lab-review.mts";
import type { TrialRecord } from "./lab-run.mts";
import { buildLabCost, type LabCostReport } from "./lab-cost.mts";

export const LAB_REPORT_RULE_VERSION = "lab-report-v1";
export const LAB_REPORT_CHECK_SCOPE = "通用检查（隔离构建、关键交互、320/390/768 可见性与横向溢出）与人工盲评；某题专属断言在题面修改后失效，只采用通用检查与人工判断。";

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

export interface ProgramStats {
  passed: number;
  failed: number;
  unknown: number;
  missing: number;
  judged: number;
  passRate: number | null;
  coverage: { judged: number; unknown: number; missing: number; totalStarted: number };
}

export interface HumanStats {
  satisfied: number;
  dissatisfied: number;
  later: number;
  pending: number;
  judged: number;
  satisfactionRate: number | null;
  coverage: { judged: number; later: number; pending: number; totalStarted: number; revealed: boolean };
}

export interface QuestionReport {
  sample: string;
  title: string;
  planned: number;
  notStarted: number;
  prepareFailed: number;
  started: number;
  independentQualified: number;
  rate: number | null;
  program: ProgramStats;
  human: HumanStats;
  reasons: { code: ReportReason; label: string; count: number }[];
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
  rates: { independentQualified: number | null; denominator: number; qualifiedQuestionRate: number | null };
  program: ProgramStats;
  human: HumanStats;
  cost: LabCostReport;
  byQuestion: QuestionReport[];
  crossQuestion: {
    questionCount: number;
    startedQuestions: number;
    qualifiedQuestions: number;
    qualifiedQuestionRate: number | null;
    maxRepeats: number;
    note: string;
  };
  reasons: { code: ReportReason; label: string; count: number }[];
  outcomes: ReportOutcome[];
  rules: {
    version: string;
    checkScope: string;
    independentQualified: string;
    programPass: string;
    humanSatisfaction: string;
    cost: string;
  };
  definition: string;
  note: string;
}

interface Row extends ReportOutcome {
  sample: string;
  check: "passed" | "failed" | "unknown" | "missing";
  choice: ReviewChoice | undefined;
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

function emptyProgram(): ProgramStats {
  return { passed: 0, failed: 0, unknown: 0, missing: 0, judged: 0, passRate: null, coverage: { judged: 0, unknown: 0, missing: 0, totalStarted: 0 } };
}
function emptyHuman(revealed: boolean): HumanStats {
  return { satisfied: 0, dissatisfied: 0, later: 0, pending: 0, judged: 0, satisfactionRate: null, coverage: { judged: 0, later: 0, pending: 0, totalStarted: 0, revealed } };
}

function summarize(rows: Row[], revealed: boolean) {
  const program = emptyProgram();
  const human = emptyHuman(revealed);
  const reasonCounts = new Map<ReportReason, number>();
  let notStarted = 0;
  let prepareFailed = 0;
  let started = 0;
  let qualified = 0;
  for (const row of rows) {
    if (row.stage === "not-started") { notStarted++; continue; }
    if (row.stage === "prepare-failed") { prepareFailed++; continue; }
    started++;
    program.coverage.totalStarted++;
    human.coverage.totalStarted++;
    if (row.check === "passed") { program.passed++; program.judged++; program.coverage.judged++; }
    else if (row.check === "failed") { program.failed++; program.judged++; program.coverage.judged++; }
    else if (row.check === "unknown") { program.unknown++; program.coverage.unknown++; }
    else { program.missing++; program.coverage.missing++; }
    if (row.choice === "usable") { human.satisfied++; human.judged++; human.coverage.judged++; }
    else if (row.choice === "needs-work") { human.dissatisfied++; human.judged++; human.coverage.judged++; }
    else if (row.choice === "later") { human.later++; human.coverage.later++; }
    else { human.pending++; human.coverage.pending++; }
    if (row.qualified) qualified++;
    else if (row.reason) reasonCounts.set(row.reason, (reasonCounts.get(row.reason) ?? 0) + 1);
  }
  program.passRate = program.judged > 0 ? program.passed / program.judged : null;
  human.satisfactionRate = human.judged > 0 ? human.satisfied / human.judged : null;
  const reasons = [...reasonCounts.entries()].map(([code, count]) => ({ code, label: REASON_LABEL[code], count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return { notStarted, prepareFailed, started, qualified, program, human, reasons };
}

/** Build the conservative independent-delivery report for one sealed/revealed batch. */
export function buildLabReport(labRoot: string, batchId: string): LabReport {
  const batch = readBatch(labRoot, batchId);
  const review = readReviewRecord(labRoot, batchId);
  if (review && review.state !== "revealed") throw new ReportError(409, "盲评揭晓后才能汇总成绩");
  const revealed = review?.state === "revealed";
  const humanChoices = new Map<string, ReviewChoice>();
  if (revealed && review) {
    for (const item of review.items) {
      const choice = review.evaluations[item.ticket]?.choice;
      if (choice) humanChoices.set(item.attemptId, choice);
    }
  }
  const rows: Row[] = [];
  for (const attempt of batch.attempts as BatchAttempt[]) {
    const trialId = attempt.trialId ?? attempt.id;
    const trial = readTrial(labRoot, trialId);
    if (!wasStarted(trial)) {
      const claimed = Boolean(attempt.claimedAt || trial);
      rows.push({
        attemptId: trialId, sample: attempt.sample, repeatIndex: attempt.repeatIndex,
        stage: claimed ? "prepare-failed" : "not-started", delivered: false, qualified: false,
        check: "missing", choice: undefined, reasonLabel: undefined,
      } as Row);
      continue;
    }
    const delivered = trial?.status === "completed" && (trial.stopReason === "delivered" || trial.stopReason === undefined);
    const check = latestCheckOutcome(labRoot, trialId);
    const choice = humanChoices.get(trialId);
    let reason: ReportReason | undefined;
    if (!delivered) {
      const stop = trial?.stopReason;
      if (stop === "request-limit" || stop === "token-limit" || stop === "unknown-usage" || stop === "timeout" || stop === "help" || stop === "empty" || stop === "aborted" || stop === "stopped" || stop === "error") reason = stop;
      else if (trial?.usage?.overBudget) reason = "over-limit";
      else reason = "error";
    } else if (trial?.usage?.overBudget) {
      reason = "over-limit";
    } else if (check === "failed") reason = "check-failed";
    else if (check === "unknown") reason = "check-unknown";
    else if (check === "missing") reason = "check-missing";
    else if (choice !== "usable") reason = choice === "needs-work" ? "human-dissatisfied" : "human-pending";
    rows.push({
      attemptId: trialId, sample: attempt.sample, repeatIndex: attempt.repeatIndex,
      stage: "started", delivered, qualified: !reason, check, choice,
      ...(reason ? { reason, reasonLabel: REASON_LABEL[reason] } : {}),
    });
  }
  const overall = summarize(rows, revealed);
  const sampleOrder: string[] = [];
  for (const attempt of batch.attempts) if (!sampleOrder.includes(attempt.sample)) sampleOrder.push(attempt.sample);
  const byQuestion: QuestionReport[] = sampleOrder.map((sample) => {
    const qRows = rows.filter((row) => row.sample === sample);
    const q = summarize(qRows, revealed);
    return {
      sample, title: labSamples.find((row) => row.id === sample)?.title ?? sample,
      planned: qRows.length, notStarted: q.notStarted, prepareFailed: q.prepareFailed, started: q.started,
      independentQualified: q.qualified, rate: q.started > 0 ? q.qualified / q.started : null,
      program: q.program, human: q.human, reasons: q.reasons,
    };
  });
  const startedQuestions = byQuestion.filter((row) => row.started > 0).length;
  const qualifiedQuestions = byQuestion.filter((row) => row.independentQualified > 0).length;
  const qualifiedQuestionRate = startedQuestions > 0 ? qualifiedQuestions / startedQuestions : null;
  const maxRepeats = Math.max(0, ...byQuestion.map((row) => row.planned));
  const cost = buildLabCost(labRoot, rows.filter((row) => row.stage === "started").map((row) => row.attemptId), overall.qualified);
  const outcomes: ReportOutcome[] = rows.map(({ sample, repeatIndex, attemptId, stage, delivered, qualified, reason, reasonLabel }) => ({
    attemptId, sample, repeatIndex, stage, delivered, qualified,
    ...(reason ? { reason, reasonLabel } : {}),
  }));
  const definition = "独立合格 = 限额内自主交付且必检通过且人工满意；分母为全部开始执行的试做数。";
  return {
    format: 1, batchId, generatedAt: new Date().toISOString(),
    planned: batch.attempts.length, notStarted: overall.notStarted, prepareFailed: overall.prepareFailed,
    started: overall.started, independentQualified: overall.qualified,
    rates: {
      independentQualified: overall.started > 0 ? overall.qualified / overall.started : null,
      denominator: overall.started,
      qualifiedQuestionRate,
    },
    program: overall.program, human: overall.human, cost, byQuestion,
    crossQuestion: {
      questionCount: byQuestion.length, startedQuestions, qualifiedQuestions, qualifiedQuestionRate, maxRepeats,
      note: "单题多次重复只反映该题的稳定性；跨题合格率按有执行的题目数计算，不按重复次数放大，避免反复跑同一题抬高跨题表现。",
    },
    reasons: overall.reasons, outcomes,
    rules: {
      version: LAB_REPORT_RULE_VERSION,
      checkScope: LAB_REPORT_CHECK_SCOPE,
      independentQualified: "限额内自主交付 + 必检通过 + 人工满意；分母为全部开始执行的试做数",
      programPass: "程序通过 ÷ 已有明确程序结论（passed/failed）的试做数；unknown、missing 与覆盖另列",
      humanSatisfaction: "人工满意 ÷ 已有明确人工判定（满意/不满意）的试做数；稍后评、未评与覆盖另列",
      cost: "按实际模型调用 requestId 去重累加已知 Token/耗时，失败与重试调用计入；总生产消耗 ÷ 独立合格数，零合格不做除零，缺失只报已知部分且不推断订阅额度",
    },
    definition,
    note: "独立合格率按实际交付保守计算：准备失败与未启动单独列出；已启动后出现故障、中止、求助、超限或结果未知都不计为成功，并单独列出原因——这些是运行环境或流程结果，不归咎于模型能力。",
  };
}
