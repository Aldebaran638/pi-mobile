// AI 实验室：固定顶/底栏 + 配置 / 批次 / 报告三段；只读刷新与保存默认不改在线批次。
import {useEffect, useRef, useState} from "react";
import {Button} from "../components/common/Controls";
import type {StatusTone} from "../components/common/Status";
import type {LabAttempt, LabBatch, LabBatchActionState, LabBatchesState} from "../domain/apps";
import type {LabConfig} from "../domain/labSamples";
import type {LabOutcome} from "../domain/labReport";
import type {LabTrialState} from "../domain/labTrial";
import {api, navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import {LabBatchesPanel, type BatchFilter} from "./LabBatches";
import {LabReportBody} from "./LabReport";
import {LabTrialConfirm, LabTrialStrip} from "./LabTrial";
import {LabBottomBar, LabTopBar, type LabTab} from "./lab/LabChrome";
import {LabConfigView} from "./lab/LabConfigView";
import {fmtBytes, selectedCount, validateLabConfig} from "./lab/shared";
import "./lab.css";
import "./lab-report.css";

function messageOf(cause: unknown, fallback: string){
  return cause instanceof Error ? cause.message : fallback;
}

export default function Lab(){
  const online = useAuthStore(state => state.connection === "online");
  const [config, setConfig] = useState<LabConfig>();
  const [loadError, setLoadError] = useState("");
  const [configRetry, setConfigRetry] = useState(0);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const [transient, setTransient] = useState<{tone: StatusTone; text: string}>();
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<LabTab>("config");

  const [batchesState, setBatchesState] = useState<LabBatchesState>();
  const [batchError, setBatchError] = useState("");
  const [batchNotice, setBatchNotice] = useState("");
  const [batchFilter, setBatchFilter] = useState<BatchFilter>("all");
  const [batchRefresh, setBatchRefresh] = useState(0);
  const [trial, setTrial] = useState<LabTrialState>();
  const [trialError, setTrialError] = useState("");
  const [trialRefresh, setTrialRefresh] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [reportBatchId, setReportBatchId] = useState<string>();
  const [outcomes, setOutcomes] = useState<Record<string, Record<string, LabOutcome>>>({});
  const [outcomesRefresh, setOutcomesRefresh] = useState(0);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    api.labRead(controller.signal).then(next => {
      if (controller.signal.aborted) return;
      if (!dirtyRef.current) setConfig(next);
      setLoadError("");
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(messageOf(cause, "读取配置失败"));
    });
    return () => controller.abort();
  }, [online, configRetry]);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    api.labBatches(controller.signal).then(next => {
      if (controller.signal.aborted) return;
      setBatchesState(next);
      setBatchError("");
      setReportBatchId(current => current && next.batches.some(batch => batch.batchId === current) ? current : next.batches[0]?.batchId);
    }).catch(cause => {
      if (!controller.signal.aborted) setBatchError(messageOf(cause, "读取批次失败"));
    });
    return () => controller.abort();
  }, [online, batchRefresh]);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    api.labTrial(controller.signal).then(next => {
      if (controller.signal.aborted) return;
      setTrial(next);
    }).catch(cause => {
      if (!controller.signal.aborted) setTrialError(messageOf(cause, "读取试跑设置失败"));
    });
    return () => controller.abort();
  }, [online, trialRefresh]);

  useEffect(() => {
    if (!online || !batchesState) return;
    const ended = batchesState.batches.filter(batch => batch.attempts.some(attempt => attempt.phase === "done" || attempt.phase === "failed"));
    if (ended.length === 0) { setOutcomes({}); return; }
    const controller = new AbortController();
    void Promise.all(ended.map(async batch => {
      try {
        const report = await api.labReport(batch.batchId, controller.signal);
        return [batch.batchId, Object.fromEntries(report.outcomes.map(row => [row.attemptId, row]))] as const;
      } catch {
        return undefined;
      }
    })).then(entries => {
      if (controller.signal.aborted) return;
      const next: Record<string, Record<string, LabOutcome>> = {};
      for (const entry of entries) if (entry) next[entry[0]] = entry[1];
      setOutcomes(next);
    });
    return () => controller.abort();
  }, [online, batchesState, outcomesRefresh]);

  const updateConfig = (next: LabConfig) => {
    setConfig(next);
    setDirty(true);
    setTransient(undefined);
  };

  const checkConfig = async () => {
    if (!config || busy) return;
    const invalid = validateLabConfig(config);
    if (invalid) { setTransient({tone: "err", text: invalid}); return; }
    setBusy(true);
    try {
      const checked = await api.labWrite("check", config);
      setConfig(checked);
      setTransient({tone: "ok", text: "参数有效，可保存"});
    } catch (cause) {
      setTransient({tone: "err", text: messageOf(cause, "校验失败")});
    } finally {
      setBusy(false);
    }
  };

  const saveConfig = async () => {
    if (!config || busy) return;
    const invalid = validateLabConfig(config);
    if (invalid) { setTransient({tone: "err", text: invalid}); return; }
    setBusy(true);
    try {
      const saved = await api.labWrite("save", config);
      setConfig(saved);
      setDirty(false);
      setTransient({tone: "ok", text: `已保存 · rev ${saved.revision.slice(0, 8)}`});
      setTrialRefresh(value => value + 1);
    } catch (cause) {
      setTransient({tone: "err", text: messageOf(cause, "保存失败")});
    } finally {
      setBusy(false);
    }
  };

  const startTrial = async () => {
    if (busy) return;
    setBusy(true);
    setConfirmError("");
    try {
      const result = await api.labTrialStart();
      setConfirmOpen(false);
      setTrialError("");
      setBatchError("");
      setBatchNotice(`已创建批次 ${result.batchId}，正在串行试跑；离开页面也会继续。`);
      setActiveTab("runs");
      setBatchRefresh(value => value + 1);
      setTrialRefresh(value => value + 1);
    } catch (cause) {
      const message = messageOf(cause, "启动失败");
      setConfirmError(message);
      setTrialError(message);
    } finally {
      setBusy(false);
    }
  };

  const runBatchAction = async (payload: Parameters<typeof api.labBatchAction>[0], describe: (result: LabBatchActionState) => string) => {
    if (busy) return;
    setBusy(true);
    setBatchError("");
    try {
      const result = await api.labBatchAction(payload);
      setBatchesState(current => current ? {batches: result.batches, storage: result.storage} : current);
      setReportBatchId(current => current && result.batches.some(batch => batch.batchId === current) ? current : result.batches[0]?.batchId);
      setBatchNotice(describe(result));
      setTrialRefresh(value => value + 1);
      setOutcomesRefresh(value => value + 1);
    } catch (cause) {
      setBatchError(messageOf(cause, "操作失败"));
    } finally {
      setBusy(false);
    }
  };

  const rate = (batch: LabBatch, attempt: LabAttempt) => {
    const next = attempt.rating.state === "rated" ? "unrated" : "rated";
    void runBatchAction({action: "rate", batchId: batch.batchId, attemptId: attempt.id, state: next}, () => next === "rated" ? "已标可评" : "已取消");
  };
  const copyBatch = (batch: LabBatch) => void runBatchAction({action: "copy", batchId: batch.batchId},
    result => `已复制为 ${result.batch?.batchId ?? "新批次"}（未启动）`);
  const stopBatch = (batch: LabBatch) => void runBatchAction({action: "stop", batchId: batch.batchId, confirm: true}, () => `已停止 ${batch.batchId}`);
  const cleanupBatch = (batch: LabBatch) => void runBatchAction({action: "cleanup", batchId: batch.batchId, confirm: true}, result => {
    const kept = result.cleanup?.keptShared.length ?? 0;
    return `已清理 ${batch.batchId}${kept ? ` · 保留共享成果 ${kept} 项` : ""}${result.cleanup ? ` · 释放 ${fmtBytes(result.cleanup.freedBytes)}` : ""}`;
  });

  const sealAndOpen = async (batchId: string, rethrow: boolean) => {
    if (busy) return;
    setBusy(true);
    setBatchError("");
    try {
      await api.labReviewSeal(batchId);
      navigate({screen: "lab-review", batchId});
    } catch (cause) {
      setBatchError(messageOf(cause, "封批失败"));
      if (rethrow) throw cause;
    } finally {
      setBusy(false);
    }
  };

  const onCopied = (result: LabBatchActionState) => {
    setBatchesState(current => current ? {batches: result.batches, storage: result.storage} : current);
    setReportBatchId(current => current && result.batches.some(batch => batch.batchId === current) ? current : result.batches[0]?.batchId);
    setOutcomesRefresh(value => value + 1);
    setTrialRefresh(value => value + 1);
  };

  const hasActiveRun = batchesState?.batches.some(batch => batch.attempts.some(attempt => ["preparing", "running", "freezing", "checking"].includes(attempt.phase))) ?? false;
  useEffect(() => {
    if (!online || activeTab !== "runs" || !hasActiveRun) return;
    const timer = window.setInterval(() => setBatchRefresh(value => value + 1), 2000);
    return () => window.clearInterval(timer);
  }, [online, activeTab, hasActiveRun]);

  const selected = selectedCount(config);
  const total = config?.questions.length ?? 0;
  const totalAttempts = selected * (config?.repeat ?? 0);
  const validation = validateLabConfig(config);
  const status: {tone: StatusTone; text: string} = !config
    ? {tone: loadError ? "err" : "muted", text: loadError || (online ? "正在读取配置…" : "连接中断，稍后自动重试")}
    : validation ? {tone: "err", text: validation}
      : transient ?? {tone: dirty ? "warn" : "ok", text: `${dirty ? "未保存" : "就绪"} · ${selected}/${total} 题 · MAX ${totalAttempts}×`};

  const rows = batchesState?.batches ?? [];
  const openReport = (batchId: string) => { setReportBatchId(batchId); setActiveTab("report"); };

  return <section className="lab-shell lab-editor" aria-label="AI 实验室">
    <LabTopBar activeTab={activeTab} onTab={setActiveTab} selected={selected} total={total}
      batchCount={batchesState?.batches.length} storageBytes={batchesState?.storage.totalBytes} plan={trial?.plan ?? undefined}/>
    <div className="lab-stage">
      <div className="lab-col">
        {activeTab === "config" && <div id="lab-view-config" role="tabpanel" aria-labelledby="lab-tab-config" className="lab-view">
          {!config
            ? <section className="lab-panel"><div className="lab-report-state">
              <p role="status">{status.text}</p>
              {loadError && <div className="lab-head-actions"><Button className="lab-outline-btn" onClick={() => { setLoadError(""); setConfigRetry(value => value + 1); }}>重试</Button></div>}
            </div></section>
            : <LabConfigView config={config} plan={trial?.plan ?? undefined} busy={busy} onChange={updateConfig}/>}
        </div>}
        {activeTab === "runs" && <div id="lab-view-runs" role="tabpanel" aria-labelledby="lab-tab-runs" className="lab-view">
          <LabTrialStrip state={trial} error={trialError} online={online} busy={busy}
            onStart={() => { if (trial?.ready && !busy) { setConfirmError(""); setConfirmOpen(true); } }}/>
          <LabBatchesPanel batches={batchesState} error={batchError} notice={batchNotice} online={online} busy={busy}
            filter={batchFilter} onFilter={setBatchFilter} onRefresh={() => setBatchRefresh(value => value + 1)}
            outcomesByBatch={outcomes}
            onRate={rate} onCopy={copyBatch} onCleanup={cleanupBatch} onStop={stopBatch}
            onReview={batch => void sealAndOpen(batch.batchId, false)}
            onReport={batch => openReport(batch.batchId)}/>
        </div>}
        {activeTab === "report" && <div id="lab-view-report" role="tabpanel" aria-labelledby="lab-tab-report" className="lab-view">
          {!batchesState
            ? <section className="lab-panel"><p className="lab-muted lab-report-state" role="status">{online ? "正在读取批次…" : "连接中断，稍后自动重试"}</p></section>
            : rows.length === 0
              ? <section className="lab-panel"><p className="lab-muted lab-report-state" role="status">暂无批次，先在批次页开始试跑。</p></section>
              : <LabReportBody batchId={reportBatchId ?? rows[0]!.batchId} batches={rows} online={online}
                onSelectBatch={setReportBatchId} onReview={batchId => sealAndOpen(batchId, true)} onCopied={onCopied}/>}
        </div>}
      </div>
    </div>
    <LabBottomBar mode={activeTab} tone={status.tone} status={status.text} busy={busy} online={online}
      canCheck={!!config && !validation} canSave={!!config && !validation} canTrial={!!trial?.ready}
      onCheck={() => void checkConfig()} onSave={() => void saveConfig()}
      onTrial={() => { if (trial?.ready && !busy) { setConfirmError(""); setConfirmOpen(true); } }}/>
    <LabTrialConfirm open={confirmOpen} plan={trial?.plan ?? undefined} busy={busy} error={confirmError}
      onClose={() => { if (!busy) { setConfirmOpen(false); setConfirmError(""); } }}
      onConfirm={() => void startTrial()}/>
  </section>;
}
