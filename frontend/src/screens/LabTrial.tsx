// 最小真实试跑条与二次确认：展示实际会用的目标、模型与预算，未确认不发请求。
import {Button} from "../components/common/Controls";
import {Icon} from "../components/common/Icon";
import {StatusBadge, StatusDot, type StatusTone} from "../components/common/Status";
import {ConfirmSheet} from "../components/overlays/ConfirmSheet";
import type {LabTrialLastRun, LabTrialPlan, LabTrialState} from "../domain/labTrial";
import {fmtTokens} from "./lab/shared";

const BATCH_STATUS: Record<LabTrialLastRun["status"], string> = {
  created: "已创建",
  running: "运行中",
  complete: "已完成",
  stopped: "已停止",
  paused: "已暂停",
};
const BATCH_TONE: Record<LabTrialLastRun["status"], StatusTone> = {
  created: "muted",
  running: "active",
  complete: "ok",
  stopped: "muted",
  paused: "warn",
};

export function LabTrialStrip({state, error, online, busy, onStart}:{
  state?: LabTrialState;
  error: string;
  online: boolean;
  busy: boolean;
  onStart: () => void;
}){
  const plan = state?.plan;
  const last = state?.lastRun;
  const ready = !!state?.ready;
  return <section className="lab-panel lab-trial" aria-label="最小真实试跑">
    <header className="lab-panel-head">
      <div className="lab-panel-title">
        <span className="lab-kicker">试跑</span>
        <span className="lab-meta">1 题 × 2 · 串行 · qwen-lan</span>
      </div>
      <Button className="lab-primary" disabled={!online || busy || !ready} onClick={onStart}>
        <Icon slot="ui.play" size={13}/><span>开始试跑</span>
      </Button>
    </header>
    <div className="lab-trial-strip">
      {error && <p className="lab-error" role="alert">{error}</p>}
      {!state && <p className="lab-muted" role="status">{online ? "正在读取试跑设置…" : "连接中断，稍后自动重试"}</p>}
      {state && plan && <div className="lab-trial-info">
        <StatusDot tone={last ? BATCH_TONE[last.status] : "muted"} pulse={last?.status === "running"}/>
        <span className="lab-meta">目标</span>
        <strong className="lab-trial-title">{plan.title}</strong>
        <StatusBadge tone="muted">{`MAX ${plan.total.attempts}× · ${plan.total.requests} 请求 · ${fmtTokens(plan.total.tokens)} Token`}</StatusBadge>
        {last && <span className="lab-meta">{`最近 ${last.batchId} · ${BATCH_STATUS[last.status]}`}</span>}
      </div>}
      {state && !plan && <p role="status">{state.planError ?? "试跑设置未就绪"}</p>}
      {state && state.problems.length > 0 && <ul className="lab-problems" role="alert">
        {state.problems.map(problem => <li key={problem}>{problem}</li>)}
      </ul>}
    </div>
  </section>;
}

export function LabTrialConfirm({open, plan, busy, error, onClose, onConfirm}:{
  open: boolean;
  plan?: LabTrialPlan;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}){
  const summary = plan ? [
    {label: "目标题目", value: plan.title},
    {label: "模型线路", value: `${plan.model.provider} · ${plan.model.id} · 思考 ${plan.model.thinking}`},
    {label: "预算上限", value: `MAX ${plan.total.attempts}× · ${plan.total.requests} 请求 · ${plan.total.minutes} 分 · ${fmtTokens(plan.total.tokens)} Token`},
    {label: "运行隔离", value: "每次独立沙盒，交付即冻结"},
  ] : [{label: "状态", value: "试跑设置未就绪"}];
  return <ConfirmSheet open={open} title="确认真实试跑" summary={summary} error={error} busy={busy}
    confirmLabel="确认开始真实试跑" confirmDisabled={!plan} onClose={onClose} onConfirm={onConfirm}
    className="lab-trial-confirm"/>;
}
