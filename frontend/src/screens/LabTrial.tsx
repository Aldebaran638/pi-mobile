// 最小真实试跑条与二次确认：展示实际会用的目标、模型与预算，未确认不发请求。
import {Button} from "../components/common/Controls";
import {Icon} from "../components/common/Icon";
import {StatusBadge, StatusDot, type StatusTone} from "../components/common/Status";
import {ModalSheet} from "../components/overlays/ModalSheet";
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
  return <ModalSheet open={open} onClose={() => { if (!busy) onClose(); }} className="lab-confirm lab-trial-confirm" label="确认真实试跑">
    <header className="lab-sheet-head">
      <strong className="lab-sheet-title">确认真实试跑</strong>
      <Button className="lab-sheet-x" aria-label="关闭" disabled={busy} onClick={onClose}><Icon slot="ui.x"/></Button>
    </header>
    {error && <p className="lab-error" role="alert">{error}</p>}
    {plan && <>
      <div className="lab-spec-grid">
        <div className="lab-spec-box"><span className="lab-spec-label">目标题目</span><span className="lab-spec-value">{plan.title}</span></div>
        <div className="lab-spec-box"><span className="lab-spec-label">模型线路</span><span className="lab-spec-value">{`${plan.model.provider} · ${plan.model.id} · 思考 ${plan.model.thinking}`}</span></div>
        <div className="lab-spec-box"><span className="lab-spec-label">预算上限</span><span className="lab-spec-value">{`MAX ${plan.total.attempts}× · ${plan.total.requests} 请求 · ${plan.total.minutes} 分 · ${fmtTokens(plan.total.tokens)} Token`}</span></div>
        <div className="lab-spec-box"><span className="lab-spec-label">运行隔离</span><span className="lab-spec-value">每次独立沙盒，交付即冻结</span></div>
      </div>
      <p className="lab-confirm-copy">{`将实际向内网 ${plan.model.provider}（${plan.model.id}）发起请求：${plan.title}，串行 ${plan.total.attempts} 次。最坏 ${plan.total.requests} 请求 / ${plan.total.minutes} 分钟 / ${plan.total.tokens} Token。`}</p>
      <p className="lab-muted">每次独立新环境，首次正式交付即冻结；离开页面也会继续；人工评价不会自动代填。</p>
    </>}
    <p className="lab-muted">未确认不会发起任何模型请求；只使用内网 {plan?.model.provider ?? "qwen-lan"}。</p>
    <div className="lab-confirm-actions">
      <Button disabled={busy} onClick={onClose}>取消</Button>
      <Button disabled={busy || !plan} variant="primary" onClick={onConfirm}>确认开始真实试跑</Button>
    </div>
  </ModalSheet>;
}
