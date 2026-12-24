// 单次模型请求的账单：只从 Pi assistant message 的原始 usage/stopReason 归一化，
// 缺失字段保持 null，不把未知写成 0，也不把目录价估算冒充服务商账单。
export type RequestBillStatus = "normal" | "length" | "interrupted" | "failed" | "unrecorded";
export type RequestBillCostSource = "provider" | "estimate";

export type RequestBillTokens = {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  /** 输出 Token 的子集；只记录上报值，不计入合计。 */
  reasoning: number | null;
  total: number | null;
};

export type RequestBillCost = {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  total: number | null;
  /** provider = 服务商回传的实际账单；estimate = 按目录价估算；无费用数据时为 null。 */
  source: RequestBillCostSource | null;
};

export type RequestBill = {
  status: RequestBillStatus;
  tokens: RequestBillTokens;
  cost: RequestBillCost;
  /** cacheRead / (input + cacheRead + cacheWrite)，0..1；分母缺失或为 0 时为 null。 */
  cacheHitRate: number | null;
};

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function sumKnown(parts: Array<number | null>): number | null {
  return parts.every((value): value is number => value !== null) ? parts.reduce((sum, value) => sum + value, 0) : null;
}

function requestStatus(stopReason: string | undefined, errorMessage: string | undefined, hasUsageData: boolean): RequestBillStatus {
  switch (stopReason) {
    case "length": return "length";
    case "aborted": return "interrupted";
    case "error": return "failed";
    case "stop":
    case "toolUse": return "normal";
    default:
      if (errorMessage) return "failed";
      return hasUsageData ? "normal" : "unrecorded";
  }
}

/** 从 assistant 消息的原始 usage 与 stopReason 建立统一账单模型。 */
export function buildRequestBill(usage: unknown, stopReason?: string, errorMessage?: string): RequestBill {
  const raw = object(usage) ?? {};
  const input = count(raw.input);
  const output = count(raw.output);
  const cacheRead = count(raw.cacheRead);
  const cacheWrite = count(raw.cacheWrite);
  const reasoning = count(raw.reasoning);
  const totalTokens = count(raw.totalTokens) ?? sumKnown([input, output, cacheRead, cacheWrite]);
  const tokens: RequestBillTokens = { input, output, cacheRead, cacheWrite, reasoning, total: totalTokens };

  const rawCost = object(raw.cost);
  const costInput = count(rawCost?.input);
  const costOutput = count(rawCost?.output);
  const costCacheRead = count(rawCost?.cacheRead);
  const costCacheWrite = count(rawCost?.cacheWrite);
  const costTotal = count(rawCost?.total) ?? sumKnown([costInput, costOutput, costCacheRead, costCacheWrite]);
  const hasCostData = [costInput, costOutput, costCacheRead, costCacheWrite, costTotal].some(value => value !== null);
  const cost: RequestBillCost = {
    input: costInput, output: costOutput, cacheRead: costCacheRead, cacheWrite: costCacheWrite,
    total: costTotal,
    source: hasCostData ? (rawCost?.totalFromProvider === true ? "provider" : "estimate") : null,
  };

  const denominator = sumKnown([input, cacheRead, cacheWrite]);
  const cacheHitRate = denominator !== null && denominator > 0 && cacheRead !== null ? cacheRead / denominator : null;
  const hasUsageData = [input, output, cacheRead, cacheWrite, reasoning, totalTokens].some(value => value !== null);
  return {
    status: requestStatus(stopReason, errorMessage, hasUsageData),
    tokens,
    cost,
    cacheHitRate,
  };
}
