// Production cost accounting for a batch: every actual model call is read from the archived trial
// traces and de-duplicated by request id. Known input/output/cache/reasoning tokens, duration, retry
// and failure consumption are summed; missing usage or missing traces mark the total incomplete
// instead of being filled with zeros, and subscription/plan balances are never inferred.
import fs from "node:fs";
import path from "node:path";
import { readTrialTrace, type TraceEvent } from "./lab-trace-store.mts";

export interface LabCallDetail {
  trialId: string;
  requestId: string;
  attempt: number;
  model: string;
  provider: string;
  status: number | null;
  confirmed: boolean;
  failed: boolean;
  usageKnown: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  durationMs: number | null;
  retry: boolean;
  retriedFrom?: string;
}

export interface LabCostReport {
  actualCalls: number;
  knownCalls: number;
  missingCalls: number;
  breakdownMissingCalls: number;
  missingTraceTrials: number;
  failedCalls: number;
  retryCalls: number;
  blockedRequests: number;
  compactionEvents: number;
  totalTokensKnown: number;
  inputTokensKnown: number;
  outputTokensKnown: number;
  cacheReadTokensKnown: number;
  cacheWriteTokensKnown: number;
  reasoningTokensKnown: number;
  failedTokensKnown: number;
  durationMsKnown: number;
  durationKnownCalls: number;
  incomplete: boolean;
  incompleteReasons: string[];
  tokensPerQualified: { value: number | null; qualified: number; incomplete: boolean; note: string };
  note: string;
  calls: LabCallDetail[];
}

function readTrialMeta(labRoot: string, trialId: string): { provider: string; model: string } {
  try {
    const trial = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), "utf8")) as {
      model?: { provider?: string; id?: string }; observedModel?: { provider?: string; id?: string };
    };
    const provider = trial.observedModel?.provider ?? trial.model?.provider ?? "qwen-lan";
    const model = trial.observedModel?.id ?? trial.model?.id ?? "";
    return { provider, model };
  } catch {
    return { provider: "qwen-lan", model: "" };
  }
}

function readAllEvents(labRoot: string, trialId: string): TraceEvent[] | undefined {
  const first = readTrialTrace(labRoot, trialId, { afterSeq: 0, limit: 500 });
  if ("error" in first) return undefined;
  const events = [...first.events];
  let afterSeq = first.nextAfterSeq;
  while (afterSeq !== undefined) {
    const page = readTrialTrace(labRoot, trialId, { afterSeq, limit: 500 });
    if ("error" in page || !page.events.length) break;
    events.push(...page.events);
    afterSeq = page.nextAfterSeq;
  }
  return events;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Build the token/time/failure cost report for the given started trials and independent qualified count. */
export function buildLabCost(labRoot: string, startedTrialIds: string[], qualified: number): LabCostReport {
  const calls: LabCallDetail[] = [];
  let missingCalls = 0;
  let breakdownMissingCalls = 0;
  let missingTraceTrials = 0;
  let failedCalls = 0;
  let retryCalls = 0;
  let blockedRequests = 0;
  let compactionEvents = 0;
  let totalTokensKnown = 0;
  let inputTokensKnown = 0;
  let outputTokensKnown = 0;
  let cacheReadTokensKnown = 0;
  let cacheWriteTokensKnown = 0;
  let reasoningTokensKnown = 0;
  let failedTokensKnown = 0;
  let durationMsKnown = 0;
  let durationKnownCalls = 0;
  const seenRequestIds = new Set<string>();
  for (const trialId of startedTrialIds) {
    const events = readAllEvents(labRoot, trialId);
    if (!events) { missingTraceTrials++; continue; }
    const meta = readTrialMeta(labRoot, trialId);
    const requests = new Map<string, TraceEvent>();
    const responses = new Map<string, TraceEvent>();
    const errors = new Map<string, TraceEvent>();
    const blocked = new Set<string>();
    for (const event of events) {
      if (event.type === "session_compact" || event.type === "session_compact_failed") compactionEvents++;
      const requestId = typeof event.requestId === "string" ? event.requestId : "";
      if (!requestId) continue;
      if (event.type === "provider_request" && !requests.has(requestId)) requests.set(requestId, event);
      else if (event.type === "provider_response") responses.set(requestId, event);
      else if (event.type === "provider_error" && !errors.has(requestId)) errors.set(requestId, event);
      else if (event.type === "budget_blocked") blocked.add(requestId);
    }
    for (const [requestId, request] of requests) {
      const uniqueKey = `${trialId}:${requestId}`;
      if (seenRequestIds.has(uniqueKey)) continue;
      seenRequestIds.add(uniqueKey);
      if (blocked.has(requestId)) { blockedRequests++; continue; }
      const response = responses.get(requestId);
      const error = errors.get(requestId);
      const status = numberOrNull(response?.status);
      const failed = !response || response.failed === true || (status !== null && status >= 400) || error !== undefined;
      const usageKnown = response?.usageKnown === true && numberOrNull(response?.usage) !== null;
      const totalTokens = usageKnown ? numberOrNull(response?.usage) : null;
      const inputTokens = usageKnown ? numberOrNull(response?.inputTokens) : null;
      const outputTokens = usageKnown ? numberOrNull(response?.outputTokens) : null;
      const cacheReadTokens = usageKnown ? numberOrNull(response?.cacheReadTokens) : null;
      const cacheWriteTokens = usageKnown ? numberOrNull(response?.cacheWriteTokens) : null;
      const reasoningTokens = usageKnown ? numberOrNull(response?.reasoningTokens) : null;
      const durationMs = numberOrNull(response?.durationMs);
      const retry = request.sameAsPrevious === true || typeof request.linkedRequestId === "string";
      const detail: LabCallDetail = {
        trialId, requestId, attempt: numberOrNull(request.attempt) ?? 0,
        model: typeof request.model === "string" && request.model ? request.model : meta.model,
        provider: meta.provider,
        status, confirmed: response?.confirmed === true, failed, usageKnown,
        inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, totalTokens, durationMs, retry,
        ...(typeof request.linkedRequestId === "string" ? { retriedFrom: request.linkedRequestId } : {}),
      };
      calls.push(detail);
      if (retry) retryCalls++;
      if (failed) failedCalls++;
      if (!usageKnown) missingCalls++;
      else {
        totalTokensKnown += totalTokens ?? 0;
        if (failed) failedTokensKnown += totalTokens ?? 0;
        if (inputTokens === null || outputTokens === null || cacheReadTokens === null || cacheWriteTokens === null) breakdownMissingCalls++;
        if (inputTokens !== null) inputTokensKnown += inputTokens;
        if (outputTokens !== null) outputTokensKnown += outputTokens;
        if (cacheReadTokens !== null) cacheReadTokensKnown += cacheReadTokens;
        if (cacheWriteTokens !== null) cacheWriteTokensKnown += cacheWriteTokens;
        if (reasoningTokens !== null) reasoningTokensKnown += reasoningTokens;
      }
      if (durationMs !== null) { durationMsKnown += durationMs; durationKnownCalls++; }
    }
  }
  const incomplete = missingCalls > 0 || missingTraceTrials > 0;
  const incompleteReasons: string[] = [];
  if (missingCalls > 0) incompleteReasons.push(`${missingCalls} 次实际调用缺少用量或响应`);
  if (missingTraceTrials > 0) incompleteReasons.push(`${missingTraceTrials} 次已启动试做缺少轨迹档案`);
  if (breakdownMissingCalls > 0) incompleteReasons.push(`${breakdownMissingCalls} 次调用缺少输入/输出分项`);
  const perQualified = qualified > 0 ? totalTokensKnown / qualified : null;
  const note = "只统计模型响应或已保存轨迹中能确认的已知用量与耗时；缺失调用不以零补齐，也不推断订阅额度或套餐余额。";
  const tokensPerQualified = {
    value: perQualified, qualified, incomplete,
    note: qualified === 0 ? "没有独立合格成果，每份合格成本不可计算（不做除零）。"
      : incomplete ? "按已知 Token 总量除以独立合格数；存在缺失调用，结果不完整。"
      : "全部实际调用均有已知用量；按已知 Token 总量除以独立合格数。",
  };
  return {
    actualCalls: calls.length, knownCalls: calls.filter((call) => call.usageKnown).length, missingCalls,
    breakdownMissingCalls, missingTraceTrials, failedCalls, retryCalls, blockedRequests, compactionEvents,
    totalTokensKnown, inputTokensKnown, outputTokensKnown, cacheReadTokensKnown, cacheWriteTokensKnown,
    reasoningTokensKnown, failedTokensKnown, durationMsKnown, durationKnownCalls,
    incomplete, incompleteReasons, tokensPerQualified, note, calls,
  };
}
