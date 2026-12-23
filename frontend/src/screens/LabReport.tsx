// 报告体（Lab 报告 tab 与独立 #/lab-report 共用）：批次切换、可点 KPI、结果分类与折叠调用明细。
import {useEffect, useMemo, useState} from "react";
import {CollapsePanel} from "../components/common/Collapse";
import {Button} from "../components/common/Controls";
import {Icon} from "../components/common/Icon";
import {StatusBadge, StatusDot} from "../components/common/Status";
import {PageStage} from "../components/layout/PageStage";
import type {LabBatch, LabBatchActionState} from "../domain/apps";
import type {LabOutcome, LabReportState} from "../domain/labReport";
import {api, navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import {fmtTokens, outcomeCategory, percent, programPassed} from "./lab/shared";
import "./lab.css";
import "./lab-report.css";

type OutcomeFilter = "all" | "qualified" | "unqualified" | "program" | "human";

const OUTCOME_FILTERS: {key: OutcomeFilter; label: string}[] = [
  {key: "all", label: "全部"},
  {key: "qualified", label: "独立合格"},
  {key: "unqualified", label: "未合格"},
  {key: "program", label: "自动通过"},
  {key: "human", label: "人工"},
];

function matchesFilter(row: LabOutcome, filter: OutcomeFilter){
  if (filter === "all") return true;
  if (filter === "qualified") return row.qualified;
  if (filter === "unqualified") return !row.qualified;
  if (filter === "program") return programPassed(row);
  return outcomeCategory(row).key === "human";
}

export function LabReportBody({batchId, batches, online, refreshKey, onSelectBatch, onReview, onCopied}:{
  batchId: string;
  batches?: LabBatch[];
  online: boolean;
  refreshKey?: number;
  onSelectBatch?: (batchId: string) => void;
  onReview: (batchId: string) => void | Promise<void>;
  onCopied?: (result: LabBatchActionState) => void;
}){
  const [report, setReport] = useState<LabReportState>();
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [sampleFilter, setSampleFilter] = useState("all");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [callsOpen, setCallsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    setOutcomeFilter("all");
    setCallsOpen(false);
    setNotice("");
    setActionError("");
  }, [batchId]);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    api.labReport(batchId, controller.signal).then(next => {
      if (controller.signal.aborted) return;
      setReport(next);
      setLoadError("");
      setSampleFilter(current => current === "all" || next.byQuestion.some(row => row.sample === current) ? current : "all");
    }).catch(cause => {
      if (controller.signal.aborted) return;
      setLoadError(cause instanceof Error ? cause.message : "读取报告失败");
    });
    return () => controller.abort();
  }, [batchId, online, reload, refreshKey]);

  const toggleOutcome = (value: OutcomeFilter) => setOutcomeFilter(current => current === value ? "all" : value);
  const review = async () => {
    setActionError("");
    try { await onReview(batchId); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : "封批失败"); }
  };
  const copy = async () => {
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const result = await api.labBatchAction({action: "copy", batchId});
      setNotice(`已复制为 ${result.batch?.batchId ?? "新批次"}（未启动）`);
      onCopied?.(result);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "复制失败");
    } finally {
      setBusy(false);
    }
  };

  const loaded = report && report.batchId === batchId;
  const selectedQuestion = loaded ? report.byQuestion.find(row => row.sample === sampleFilter) : undefined;
  const qualified = selectedQuestion?.independentQualified ?? report?.independentQualified ?? 0;
  const started = selectedQuestion?.started ?? report?.started ?? 0;
  const qualifiedRate = selectedQuestion ? selectedQuestion.rate : report?.rates.independentQualified ?? null;
  const program = selectedQuestion?.program ?? report?.program;
  const human = selectedQuestion?.human ?? report?.human;
  const sampleOfTrial = useMemo(() => new Map((report?.outcomes ?? []).map(row => [row.attemptId, row.sample])), [report]);
  const outcomes = useMemo(() => (report?.outcomes ?? []).filter(row =>
    (sampleFilter === "all" || row.sample === sampleFilter) && matchesFilter(row, outcomeFilter)), [report, sampleFilter, outcomeFilter]);
  const calls = useMemo(() => (report?.cost.calls ?? []).filter(call => sampleFilter === "all" || sampleOfTrial.get(call.trialId) === sampleFilter), [report, sampleFilter, sampleOfTrial]);

  const batchPicker = batches && batches.length > 0
    ? <div className="lab-scroll-chips" role="group" aria-label="切换批次">
      {batches.map(batch => <Button key={batch.batchId} className="lab-chip lab-batch-pill" aria-pressed={batch.batchId === batchId}
        title={batch.batchId} onClick={() => onSelectBatch?.(batch.batchId)}>{batch.batchId}</Button>)}
    </div>
    : <span className="lab-meta">{batchId}</span>;

  if (!loaded) {
    return <section className="lab-panel" aria-label="实验报告">
      <header className="lab-panel-head">
        <div className="lab-panel-title"><span className="lab-kicker">报告</span>{batchPicker}</div>
      </header>
      <div className="lab-report-state">
        <p role="status">{loadError || (online ? "正在读取报告…" : "连接中断，稍后自动重试")}</p>
        <div className="lab-head-actions">
          {loadError && <Button className="lab-outline-btn" onClick={() => setReload(value => value + 1)}>重试</Button>}
          {loadError && <Button className="lab-outline-btn" onClick={() => void review()}>盲评</Button>}
        </div>
      </div>
    </section>;
  }

  return <>
    <section className="lab-panel" aria-label="报告概览">
      <header className="lab-panel-head">
        <div className="lab-panel-title">
          <span className="lab-kicker">报告</span>
          {batchPicker}
        </div>
        <div className="lab-head-actions">
          <Button className="lab-outline-btn" disabled={busy} onClick={() => void review()}>盲评</Button>
          <Button className="lab-primary" disabled={busy || !online} onClick={() => void copy()}>再跑</Button>
        </div>
      </header>
      <div className="kpi-grid lab-kpis">
        <Button className="kpi-card lab-kpi" aria-pressed={outcomeFilter === "qualified"} onClick={() => toggleOutcome("qualified")}>
          <span className="kpi-label">独立合格</span>
          <strong className="lab-kpi-value">{`${qualified}/${started}`}</strong>
          <span className="lab-kpi-sub">{percent(qualifiedRate)}</span>
        </Button>
        <Button className="kpi-card lab-kpi" aria-pressed={outcomeFilter === "human"} onClick={() => toggleOutcome("human")}>
          <span className="kpi-label">人工满意</span>
          <strong className="lab-kpi-value">{human ? `${human.satisfied}/${human.judged}` : "0/0"}</strong>
          <span className="lab-kpi-sub">{human ? `${percent(human.satisfactionRate)} · 稍后 ${human.later} · 未评 ${human.pending}` : "—"}</span>
        </Button>
        <Button className="kpi-card lab-kpi" aria-pressed={outcomeFilter === "program"} onClick={() => toggleOutcome("program")}>
          <span className="kpi-label">自动通过</span>
          <strong className="lab-kpi-value">{program ? `${program.passed}/${program.judged}` : "0/0"}</strong>
          <span className="lab-kpi-sub">{program ? `${percent(program.passRate)} · 未知 ${program.unknown} · 未检 ${program.missing}` : "—"}</span>
        </Button>
        <Button className="kpi-card lab-kpi" aria-pressed={callsOpen} onClick={() => setCallsOpen(value => !value)}>
          <span className="kpi-label">合格成本</span>
          <strong className="lab-kpi-value">{report.cost.tokensPerQualified.value === null ? "不可计算" : `${report.cost.tokensPerQualified.value} Token`}</strong>
          <span className="lab-kpi-sub">{`已知 ${fmtTokens(report.cost.totalTokensKnown)} 总消耗`}</span>
        </Button>
      </div>
      <div className="lab-report-meta">
        <span>{`规则 ${report.rules.version} · 计划 ${report.planned} · 未启动 ${report.notStarted} · 准备失败 ${report.prepareFailed}`}</span>
        <span>{`跨题 ${report.crossQuestion.qualifiedQuestions}/${report.crossQuestion.startedQuestions} · 已知 Token ${report.cost.totalTokensKnown}`}</span>
      </div>
    </section>

    <section className="lab-panel" aria-label="结果">
      <header className="lab-panel-head">
        <div className="lab-panel-title">
          <span className="lab-kicker">结果</span>
          <div className="lab-scroll-chips" role="group" aria-label="按题筛选">
            <Button className="lab-chip" aria-pressed={sampleFilter === "all"} onClick={() => setSampleFilter("all")}>全部</Button>
            {report.byQuestion.map(row => <Button key={row.sample} className="lab-chip" aria-pressed={sampleFilter === row.sample}
              title={`${row.title}：${row.independentQualified}/${row.started}`} onClick={() => setSampleFilter(row.sample)}>
              <span>{row.title}</span><span className="lab-chip-count">{`${row.independentQualified}/${row.started}`}</span>
            </Button>)}
          </div>
        </div>
        <div className="lab-chips" role="group" aria-label="结果筛选">
          {OUTCOME_FILTERS.map(filter => <Button key={filter.key} className="lab-chip" aria-pressed={outcomeFilter === filter.key}
            onClick={() => setOutcomeFilter(filter.key)}>{filter.label}</Button>)}
        </div>
      </header>
      <div className="lab-report-body">
        {notice && <p className="lab-notice" role="status">{notice}</p>}
        {actionError && <p className="lab-error" role="alert">{actionError}</p>}
        {report.cost.incomplete && <p className="lab-error" role="alert">{`用量记录不完整：${report.cost.incompleteReasons.join("；")}。仅报告已知部分。`}</p>}
        {report.reasons.length > 0 && <p className="lab-muted lab-reasons">{`失败原因：${report.reasons.map(row => `${row.label} ${row.count}`).join(" · ")}`}</p>}
        <ul className="lab-outcomes">
          {outcomes.length === 0 && <li className="lab-empty" role="status">没有符合条件的结果</li>}
          {outcomes.map(row => {
            const category = outcomeCategory(row);
            return <li key={row.attemptId} className="lab-outcome">
              <StatusDot tone={category.tone}/>
              <span className="lab-outcome-main">{`${row.sample} · 第 ${row.repeatIndex + 1} 次`}</span>
              <StatusBadge tone={category.tone}>{category.label}</StatusBadge>
              <code className="lab-outcome-id">{row.attemptId}</code>
            </li>;
          })}
        </ul>
        <div className="lab-calls">
          <Button className="lab-calls-toggle" aria-expanded={callsOpen} aria-controls="lab-report-calls" onClick={() => setCallsOpen(value => !value)}>
            <span>{`调用明细（${calls.length}）`}</span><Icon slot="ui.arrowDown" size={14} className="lab-caret"/>
          </Button>
          <CollapsePanel open={callsOpen}>
            <div id="lab-report-calls" className="lab-calls-body">
              {calls.length === 0 && <p className="lab-muted">没有已知调用记录</p>}
              {calls.map(call => <div key={`${call.trialId}:${call.requestId}`} className="lab-call">
                <code>{call.requestId}</code>
                <span>{`${call.provider}/${call.model} · ${call.totalTokens === null ? "用量未知" : `${call.totalTokens} Token`}${call.failed ? " · 失败" : ""}${call.retry ? " · 重试" : ""}${call.durationMs === null ? "" : ` · ${call.durationMs}ms`}`}</span>
              </div>)}
            </div>
          </CollapsePanel>
        </div>
        <p className="lab-muted lab-report-note" title={report.rules.checkScope}>{report.note}</p>
      </div>
    </section>
  </>;
}

export default function LabReport({batchId}:{batchId:string}){
  const online = useAuthStore(state => state.connection === "online");
  const [refreshKey, setRefreshKey] = useState(0);
  const onReview = async (id: string) => {
    await api.labReviewSeal(id);
    navigate({screen: "lab-review", batchId: id});
  };
  return <PageStage id="lab-report" className="lab-report-page">
    <header className="lab-page-head">
      <Button onClick={() => navigate({screen: "lab"})}>返回批次</Button>
      <h1>实验报告</h1>
      <span className="spacer"/>
      <Button disabled={!online} onClick={() => setRefreshKey(value => value + 1)}>刷新</Button>
    </header>
    <LabReportBody batchId={batchId} online={online} refreshKey={refreshKey} onReview={onReview}/>
  </PageStage>;
}
