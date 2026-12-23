// 批次列表：筛选、逐次状态与失败细分、预览/评价/盲评/报告/再跑/清理（清理二次确认）。
import {useEffect, useRef, useState} from "react";
import {SegmentedControl} from "../components/common/Atoms";
import {CollapsePanel} from "../components/common/Collapse";
import {Button} from "../components/common/Controls";
import {Icon} from "../components/common/Icon";
import {StatusBadge, StatusDot, type StatusTone} from "../components/common/Status";
import {ModalSheet} from "../components/overlays/ModalSheet";
import type {LabAttempt, LabBatch, LabBatchesState} from "../domain/apps";
import type {LabOutcome} from "../domain/labReport";
import {api} from "../store/runtime";
import {failureLabel, fmtTokens, outcomeCategory, sampleTitle} from "./lab/shared";

export type BatchFilter = "all" | "active" | "ended";
const ACTIVE_STATUS: LabBatch["status"][] = ["created", "running", "paused"];
const BATCH_LABEL: Record<LabBatch["status"], string> = {created: "已创建", running: "运行中", complete: "已完成", paused: "已暂停", stopped: "已停止"};
const BATCH_TONE: Record<LabBatch["status"], StatusTone> = {created: "muted", running: "active", complete: "ok", paused: "warn", stopped: "muted"};
const PHASE_LABEL: Record<LabAttempt["phase"], string> = {preparing: "准备", running: "运行", freezing: "封存", checking: "检查", done: "完成", failed: "失败", cancelled: "已取消"};
const PHASE_TONE: Record<LabAttempt["phase"], StatusTone> = {preparing: "muted", running: "active", freezing: "warn", checking: "warn", done: "ok", failed: "err", cancelled: "muted"};

function checkBadge(outcome?: LabOutcome){
  if (!outcome || outcome.delivered === false) return undefined;
  const category = outcomeCategory(outcome);
  if (category.key !== "check") return undefined;
  return category.label;
}

export function LabBatchesPanel({batches, error, notice, online, busy, filter, onFilter, onRefresh, outcomesByBatch, onRate, onCopy, onCleanup, onReview, onReport, onStop}:{
  batches?: LabBatchesState;
  error: string;
  notice: string;
  online: boolean;
  busy: boolean;
  filter: BatchFilter;
  onFilter: (filter: BatchFilter) => void;
  onRefresh: () => void;
  outcomesByBatch?: Record<string, Record<string, LabOutcome>>;
  onRate: (batch: LabBatch, attempt: LabAttempt) => void;
  onCopy: (batch: LabBatch) => void;
  onCleanup: (batch: LabBatch) => void;
  onReview: (batch: LabBatch) => void;
  onReport: (batch: LabBatch) => void;
  onStop: (batch: LabBatch) => void;
}){
  const [confirmCleanup, setConfirmCleanup] = useState<string>();
  const [confirmStop, setConfirmStop] = useState<string>();
  const [expandedAttempt, setExpandedAttempt] = useState<string>();
  const [preview, setPreview] = useState<{title: string; url: string; nonce: number}>();
  const [previewError, setPreviewError] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (confirmCleanup && !batches?.batches.some(batch => batch.batchId === confirmCleanup)) setConfirmCleanup(undefined);
  }, [batches, confirmCleanup]);
  useEffect(() => {
    if (confirmStop && !batches?.batches.some(batch => batch.batchId === confirmStop && ACTIVE_STATUS.includes(batch.status))) setConfirmStop(undefined);
  }, [batches, confirmStop]);

  const rows = batches?.batches ?? [];
  const hasActive = rows.some(batch => batch.attempts.some(attempt => ["preparing", "running", "freezing", "checking"].includes(attempt.phase)));
  useEffect(() => {
    if (!hasActive) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActive]);
  const activeCount = rows.filter(batch => ACTIVE_STATUS.includes(batch.status)).length;
  const shown = rows.filter(batch => filter === "all" || (filter === "active" ? ACTIVE_STATUS.includes(batch.status) : !ACTIVE_STATUS.includes(batch.status)));

  const openPreview = async (attempt: LabAttempt) => {
    if (!attempt.trialId) return;
    setPreviewBusy(true);
    setPreviewError("");
    try {
      const ticket = await api.labPreviewTicket(attempt.trialId);
      setPreview({title: `${sampleTitle(attempt.sample)} · 第 ${attempt.repeatIndex + 1} 次`, url: ticket.url, nonce: 0});
    } catch (cause) {
      setPreviewError(cause instanceof Error ? cause.message : "无法预览");
    } finally {
      setPreviewBusy(false);
    }
  };

  const cleanup = (batch: LabBatch) => {
    if (confirmCleanup !== batch.batchId) {
      setConfirmCleanup(batch.batchId);
      return;
    }
    setConfirmCleanup(undefined);
    onCleanup(batch);
  };

  return <section className="lab-panel lab-batches" aria-label="实验批次">
    <header className="lab-panel-head">
      <div className="lab-panel-title">
        <span className="lab-kicker">批次</span>
        <SegmentedControl label="批次筛选" value={filter} onChange={onFilter} options={[
          {value: "all", text: "全部", count: rows.length},
          {value: "active", text: "进行中", count: activeCount},
          {value: "ended", text: "已结束", count: rows.length - activeCount},
        ]}/>
      </div>
      <Button className="lab-icon-btn" aria-label="刷新批次" disabled={busy || !online} onClick={onRefresh}>
        <Icon slot="refresh" size={15}/>
      </Button>
    </header>
    {(error || previewError) && <p className="lab-error lab-batches-msg" role="alert">{error || previewError}</p>}
    {notice && <p className="lab-notice lab-batches-msg" role="status">{notice}</p>}
    {!batches && <p className="lab-muted lab-batches-msg" role="status">{online ? "正在读取批次…" : "连接中断，稍后自动重试"}</p>}
    <ul className="lab-batch-list" ref={listRef}>
      {batches && shown.length === 0 && <li className="lab-empty" role="status">暂无匹配批次</li>}
      {shown.map(batch => {
        const ended = batch.attempts.filter(attempt => attempt.phase === "done" || attempt.phase === "failed");
        const rated = ended.filter(attempt => attempt.rating.state === "rated").length;
        const outcomes = outcomesByBatch?.[batch.batchId] ?? {};
        const transitionsFor = (attemptId: string) => batch.transitions.filter(entry => entry.attempt === attemptId);
        return <li key={batch.batchId}>
          <article className="lab-batch" data-status={batch.status}>
            <div className="lab-batch-top">
              <div className="lab-batch-title">
                <code className="lab-batch-id">{batch.batchId}</code>
                <StatusBadge tone={BATCH_TONE[batch.status]}>{BATCH_LABEL[batch.status]}</StatusBadge>
                {batch.mode === "mock" && <StatusBadge tone="muted">模拟</StatusBadge>}
                <span className="lab-meta">{`已评 ${rated}/${ended.length}`}</span>
              </div>
              {batch.sourceBatchId && <span className="lab-meta lab-source" title={batch.sourceBatchId}>{`来源 ${batch.sourceBatchId}`}</span>}
            </div>
            <ul className="lab-attempt-list">
              {batch.attempts.map(attempt => {
                const outcome = outcomes[attempt.trialId ?? attempt.id];
                const active = ["preparing", "running", "freezing", "checking"].includes(attempt.phase);
                const manual = attempt.phase === "cancelled" && attempt.stopReason === "stopped";
                const failedText = attempt.phase === "failed" ? failureLabel(attempt.stopReason) : manual ? "失败 · 手动中止" : PHASE_LABEL[attempt.phase];
                const tone = manual ? "err" : PHASE_TONE[attempt.phase];
                const check = attempt.phase === "done" ? checkBadge(outcome) : undefined;
                const startedAt = Date.parse(attempt.claimedAt ?? batch.createdAt);
                const elapsed = Number.isFinite(startedAt) ? Math.max(0, Math.floor((now - startedAt) / 1000)) : null;
                const transitions = transitionsFor(attempt.id);
                const live = attempt.live;
                const expanded = expandedAttempt === attempt.id;
                return <li key={attempt.id} className="lab-attempt" data-phase={attempt.phase}>
                  <StatusDot tone={tone} pulse={attempt.phase === "running"}/>
                  <Button className="lab-attempt-toggle" aria-expanded={expanded}
                    onClick={() => setExpandedAttempt(current => current === attempt.id ? undefined : attempt.id)}>
                    <span>{`${attempt.sample} #${attempt.repeatIndex + 1}`}</span>
                  </Button>
                  <StatusBadge tone={tone}>{failedText}</StatusBadge>
                  {active && <span className="lab-meta lab-live-meta">{live
                    ? `已用 ${elapsed === null ? "—" : `${elapsed}s`} · 请求 ${live.requests}/${batch.limits.maxRequests} · Token ${live.tokens}/${fmtTokens(batch.limits.maxTokens)} · ${live.stage}`
                    : `已用 ${elapsed === null ? "—" : `${elapsed}s`} · 请求 ≤ ${batch.limits.maxRequests} · Token ≤ ${fmtTokens(batch.limits.maxTokens)}`}</span>}
                  {check && <StatusBadge tone={outcome?.reason === "check-failed" ? "err" : "warn"}>{check}</StatusBadge>}
                  {attempt.rating.state === "rated" && <StatusBadge tone="ok">已评</StatusBadge>}
                  <span className="lab-attempt-actions">
                    {(attempt.phase === "done" || attempt.phase === "failed") && <>
                      {attempt.trialId && <Button className="lab-mini-btn" disabled={busy || previewBusy} onClick={() => void openPreview(attempt)}>预览</Button>}
                      <Button className={`lab-mini-btn${attempt.rating.state === "rated" ? " on" : ""}`} disabled={busy}
                        onClick={() => onRate(batch, attempt)}>{attempt.rating.state === "rated" ? "取消" : "标可评"}</Button>
                    </>}
                  </span>
                  <CollapsePanel open={expanded}>
                    <div className="lab-attempt-detail">
                      <span className="lab-meta">{`阶段 ${failedText} · 已用 ${elapsed === null ? "—" : `${elapsed}s`}`}</span>
                      {live?.events.map((event, index) => <span className="lab-meta" key={`${event.at}-${event.type}-${index}`}>{`${new Date(event.at).toLocaleTimeString()} ${event.text}`}</span>)}
                      {(!live || live.events.length === 0) && transitions.length === 0 && <span className="lab-meta">暂无阶段记录</span>}
                      {(!live || live.events.length === 0) && transitions.slice(-6).map(entry => <span className="lab-meta" key={`${entry.at}-${entry.phase}`}>{`${new Date(entry.at).toLocaleTimeString()} ${PHASE_LABEL[entry.phase as LabAttempt["phase"]] ?? entry.phase}${entry.reason ? ` · ${entry.reason}` : ""}`}</span>)}
                      {attempt.error && <span className="lab-error">{attempt.error}</span>}
                    </div>
                  </CollapsePanel>
                </li>;
              })}
            </ul>
            {batch.pauseReason && <p className="lab-muted lab-batch-note">{batch.pauseReason}</p>}
            <div className="lab-batch-actions">
              <Button className="lab-mini-btn" disabled={busy || !online} onClick={() => onReview(batch)}>盲评</Button>
              <Button className="lab-mini-btn" disabled={busy} onClick={() => onReport(batch)}>报告</Button>
              <Button className="lab-mini-btn" disabled={busy || !online} onClick={() => onCopy(batch)}>再跑</Button>
              {ACTIVE_STATUS.includes(batch.status) && <Button className={`lab-mini-btn${confirmStop === batch.batchId ? " lab-danger" : ""}`} disabled={busy || !online}
                onClick={() => {
                  if (confirmStop !== batch.batchId) { setConfirmStop(batch.batchId); return; }
                  setConfirmStop(undefined);
                  onStop(batch);
                }}>{confirmStop === batch.batchId ? "确认停止" : "停止"}</Button>}
              <Button className={`lab-mini-btn${confirmCleanup === batch.batchId ? " lab-danger" : ""}`} disabled={busy || !online}
                onClick={() => cleanup(batch)}>{confirmCleanup === batch.batchId ? "确认清理" : "清理"}</Button>
            </div>
          </article>
        </li>;
      })}
    </ul>
    <ModalSheet open={!!preview} onClose={() => { setPreview(undefined); setPreviewError(""); }} className="lab-preview-panel" label="作品预览">
      <header className="lab-sheet-head">
        <strong className="lab-sheet-title">{preview?.title ?? "作品预览"}</strong>
        <div className="lab-sheet-actions">
          <Button disabled={!preview} onClick={() => setPreview(current => current ? {...current, nonce: current.nonce + 1} : current)}>重置</Button>
          <Button className="lab-sheet-x" aria-label="关闭" onClick={() => { setPreview(undefined); setPreviewError(""); }}><Icon slot="ui.x"/></Button>
        </div>
      </header>
      {preview && <iframe key={preview.nonce} className="lab-preview-frame" title={preview.title} src={preview.url}
        sandbox="allow-scripts" referrerPolicy="no-referrer"/>}
    </ModalSheet>
  </section>;
}
