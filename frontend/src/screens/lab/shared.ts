// 实验室前端共用：限额校验、Token 字节格式化、失败原因短标签与结果归类。
import type {LabOutcome} from "../../domain/labReport";
import {labConfig, labSamples, limits, type LabConfig} from "../../domain/labSamples";

export type LimitKey = "repeat" | "minutes" | "requests" | "tokens";

export const LIMIT_FIELDS: {key: LimitKey; label: string; max: number; step?: number}[] = [
  {key: "repeat", label: "次数", max: limits.repeat},
  {key: "minutes", label: "分钟", max: limits.minutes},
  {key: "requests", label: "请求", max: limits.requests},
  {key: "tokens", label: "Token", max: limits.tokens, step: 10000},
];

export function fmtTokens(value: number){
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 1 : 2)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}K`;
  return String(Math.round(value));
}

export function fmtBytes(value: number){
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function baseSample(id: string){
  return labSamples.find(row => row.id === id) ?? labSamples[0];
}

export function sampleTitle(id: string){
  return baseSample(id).title;
}

export function validateLabConfig(config?: LabConfig): string | undefined {
  if (!config) return "配置未就绪";
  for (const field of LIMIT_FIELDS) {
    const value = config[field.key];
    if (!Number.isInteger(value) || value < 1 || value > field.max)
      return `${field.label}超出范围（1–${field.max}）`;
  }
  if (!config.questions.some(row => row.selected)) return "至少选择 1 题";
  for (const row of config.questions) {
    if (!row.prompt.trim()) return "题面不能为空";
    const base = baseSample(row.sample);
    if (row.prompt !== base.prompt && !row.generic) return "改题后请确认通用检查";
  }
  if (!labConfig.safeParse(config).success) return "配置无效";
  return undefined;
}

export function selectedCount(config?: LabConfig){
  return config?.questions.filter(row => row.selected).length ?? 0;
}

const STOP_LABELS: Record<string, string> = {
  timeout: "超时",
  "request-limit": "超请求",
  "token-limit": "超 Token",
  "over-limit": "超限额",
  "unknown-usage": "用量未知",
  error: "报错",
  help: "求助",
  empty: "空答",
  aborted: "中止",
  stopped: "手动中止",
};

/** 未交付统一写成「失败 · 超时」这类短标签；未知代号回落到「失败」。 */
export function failureLabel(stopReason?: string, phaseLabel = "失败"){
  const reason = stopReason ? STOP_LABELS[stopReason] : undefined;
  return reason ? `${phaseLabel} · ${reason}` : phaseLabel;
}

export function stopReasonShort(reason?: string){
  return reason ? STOP_LABELS[reason] ?? reason : undefined;
}

export type OutcomeCategoryKey = "qualified" | "undelivered" | "check" | "human";

export interface OutcomeCategory {
  key: OutcomeCategoryKey;
  label: string;
  tone: "ok" | "err" | "warn" | "muted";
}

const DELIVERY_REASONS = new Set(Object.keys(STOP_LABELS));

export function programPassed(outcome: LabOutcome){
  if (!outcome.delivered) return false;
  if (outcome.qualified) return true;
  return outcome.reason === "human-dissatisfied" || outcome.reason === "human-pending";
}

export function outcomeCategory(outcome: LabOutcome): OutcomeCategory {
  if (outcome.qualified) return {key: "qualified", label: "独立合格", tone: "ok"};
  const reason = outcome.reason;
  if (outcome.stage === "not-started") return {key: "undelivered", label: "未交付 · 未启动", tone: "muted"};
  if (outcome.stage === "prepare-failed") return {key: "undelivered", label: "未交付 · 准备失败", tone: "muted"};
  if (!outcome.delivered) {
    const short = reason && DELIVERY_REASONS.has(reason) ? stopReasonShort(reason) : "未交付";
    return {key: "undelivered", label: `未交付 · ${short ?? "原因未知"}`, tone: "err"};
  }
  if (reason === "check-failed") return {key: "check", label: "必检未过", tone: "err"};
  if (reason === "check-unknown") return {key: "check", label: "必检未知", tone: "warn"};
  if (reason === "check-missing") return {key: "check", label: "未完成必检", tone: "warn"};
  if (reason === "human-dissatisfied") return {key: "human", label: "人工未过", tone: "err"};
  if (reason === "human-pending") return {key: "human", label: "人工待评", tone: "warn"};
  return {key: "human", label: reason ? stopReasonShort(reason) ?? "未合格" : "未合格", tone: "warn"};
}

export function percent(value: number | null){
  return value === null ? "不可计算" : `${Math.round(value * 100)}%`;
}
