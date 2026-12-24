// 单次模型请求的账单详情：状态、时间、模型、Token 明细、缓存命中率与费用来源。
// 只从请求账单领域模型渲染，颜色走主题令牌，数字用等宽数字；平时由调用方按需挂载。
import {StatusBadge, type StatusTone} from "../common/Status";
import type {RequestBill, RequestBillStatus} from "../../domain/requestBill";
import "./chat.css";

const statusView: Record<RequestBillStatus, {label: string; tone: StatusTone}> = {
  normal: {label: "正常", tone: "ok"},
  length: {label: "长度上限", tone: "warn"},
  interrupted: {label: "中断", tone: "warn"},
  failed: {label: "失败", tone: "err"},
  unrecorded: {label: "未记录", tone: "muted"},
};

function when(timestamp?: number) {
  if (!timestamp || !Number.isFinite(timestamp)) return "—";
  const date = new Date(timestamp);
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}`;
}

function formatCount(value: number | null) {
  return value === null ? "—" : value.toLocaleString("en-US");
}

function formatRate(value: number | null) {
  if (value === null) return "—";
  const percent = value * 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
}

function formatUsd(value: number) {
  if (value === 0) return "$0";
  const fixed = value.toFixed(value < 0.01 ? 6 : 4);
  return `$${fixed.replace(/0+$/, "").replace(/\.$/, "")}`;
}

function costLine(bill: RequestBill) {
  if (!bill.cost.source) return "费用未知";
  const amount = bill.cost.total === null ? "—" : formatUsd(bill.cost.total);
  return bill.cost.source === "provider" ? `服务商账单 ${amount}` : `目录价估算 ≈${amount}`;
}

export function RequestBillBlock({bill, timestamp, model, errorMessage}:{
  bill: RequestBill;
  timestamp?: number;
  model?: string;
  errorMessage?: string;
}) {
  const status = statusView[bill.status];
  const hasTokens = [bill.tokens.input, bill.tokens.output, bill.tokens.cacheRead, bill.tokens.cacheWrite, bill.tokens.reasoning, bill.tokens.total]
    .some(value => value !== null);
  const cells: Array<{label: string; value: number | null}> = [
    {label: "输入", value: bill.tokens.input},
    {label: "输出", value: bill.tokens.output},
    {label: "缓存读", value: bill.tokens.cacheRead},
    {label: "缓存写", value: bill.tokens.cacheWrite},
    ...(bill.tokens.reasoning !== null ? [{label: "推理", value: bill.tokens.reasoning}] : []),
    {label: "合计", value: bill.tokens.total},
  ];
  return <section className="request-bill" aria-label="请求账单" data-status={bill.status}>
    <div className="request-bill-head">
      <StatusBadge tone={status.tone} label={`状态：${status.label}`}>{status.label}</StatusBadge>
      <span className="request-bill-time"><span className="request-bill-label">时间</span> {when(timestamp)}</span>
      <span className="request-bill-model"><span className="request-bill-label">模型</span> {model ?? "—"}</span>
    </div>
    {hasTokens
      ? <dl className="request-bill-grid" aria-label="Token 明细">
          {cells.map(cell => <div className="request-bill-cell" key={cell.label}>
            <dt>{cell.label}</dt><dd>{formatCount(cell.value)}</dd>
          </div>)}
        </dl>
      : <p className="request-bill-missing">未记录用量</p>}
    <div className="request-bill-foot">
      <span>缓存命中率 <b>{formatRate(bill.cacheHitRate)}</b></span>
      <span>费用 <b>{costLine(bill)}</b></span>
    </div>
    {errorMessage && <p className="request-bill-error">错误：{errorMessage}</p>}
  </section>;
}
