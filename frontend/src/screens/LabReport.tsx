import {useEffect,useState} from "react";
import {SegmentedControl} from "../components/common/Atoms";
import {Button} from "../components/common/Controls";
import {Disclosure} from "../components/common/Disclosure";
import {StatusDot,type StatusTone} from "../components/common/Status";
import {PageStage} from "../components/layout/PageStage";
import type {LabCall,LabOutcome,LabReportState} from "../domain/labReport";
import {api,navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import "./screens.css";
import "./lab.css";

type OutcomeFilter="all"|"qualified"|"unqualified";
const pct=(value:number|null)=>value===null?"不可计算":`${Math.round(value*100)}%`;

export default function LabReport({batchId}:{batchId:string}){
  const online=useAuthStore(s=>s.connection==="online");
  const [report,setReport]=useState<LabReportState>();
  const [loadError,setLoadError]=useState("");
  const [reload,setReload]=useState(0);
  const [sampleFilter,setSampleFilter]=useState<string>("all");
  const [outcomeFilter,setOutcomeFilter]=useState<OutcomeFilter>("all");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [actionError,setActionError]=useState("");

  useEffect(()=>{
    if(!online)return;
    const controller=new AbortController();
    api.labReport(batchId,controller.signal).then(next=>{
      if(controller.signal.aborted)return;
      setReport(next);setLoadError("");
      setSampleFilter(current=>current==="all"||next.byQuestion.some(row=>row.sample===current)?current:"all");
    }).catch(cause=>{if(!controller.signal.aborted)setLoadError(cause instanceof Error?cause.message:"读取报告失败");});
    return ()=>controller.abort();
  },[batchId,online,reload]);

  const copy=async()=>{
    setBusy(true);setActionError("");setNotice("");
    try{
      const result=await api.labBatchAction({action:"copy",batchId});
      setNotice(`已复制为 ${result.batch?.batchId??"新批次"}（未自动启动）`);
    }catch(cause){setActionError(cause instanceof Error?cause.message:"复制失败");}
    finally{setBusy(false);}
  };

  const header=<header className="lab-report-head">
    <Button onClick={()=>navigate({screen:"lab"})}>返回批次</Button>
    <strong>实验报告</strong>
    <span className="spacer"/>
    <Button disabled={busy} onClick={()=>void copy()}>复制再试</Button>
    <Button disabled={!online} onClick={()=>setReload(v=>v+1)}>刷新</Button>
  </header>;

  if(!report){
    return <PageStage id="lab-report" className="lab-report-page">
      {header}
      <p role="status">{loadError||(online?"正在读取报告…":"连接中断，稍后自动重试")}</p>
      {loadError&&<Button onClick={()=>setReload(v=>v+1)}>重试加载</Button>}
    </PageStage>;
  }

  const selectedQuestion=report.byQuestion.find(row=>row.sample===sampleFilter);
  const qualified=selectedQuestion?.independentQualified??report.independentQualified;
  const started=selectedQuestion?.started??report.started;
  const qualifiedRate=selectedQuestion?selectedQuestion.rate:report.rates.independentQualified;
  const program=selectedQuestion?.program??report.program;
  const human=selectedQuestion?.human??report.human;
  const sampleOfTrial=new Map(report.outcomes.map(row=>[row.attemptId,row.sample]));
  const outcomes=report.outcomes.filter(row=>(sampleFilter==="all"||row.sample===sampleFilter)&&(outcomeFilter==="all"||(outcomeFilter==="qualified"?row.qualified:!row.qualified)));
  const calls:LabCall[]=report.cost.calls.filter(call=>sampleFilter==="all"||sampleOfTrial.get(call.trialId)===sampleFilter);
  const tone=(row:LabOutcome):StatusTone=>row.qualified?"ok":row.stage==="started"?"err":"muted";
  const outcomeText=(row:LabOutcome)=>row.qualified?"独立合格":row.reasonLabel??(row.stage==="not-started"?"未启动":row.stage==="prepare-failed"?"准备失败":"未合格");

  return <PageStage id="lab-report" className="lab-report-page">
    {header}
    {notice&&<p role="status">{notice}</p>}
    {actionError&&<p className="error" role="alert">{actionError}</p>}
    <p className="muted lab-report-sub">{`规则 ${report.rules.version} · 计划 ${report.planned} 次 · 未启动 ${report.notStarted} · 准备失败 ${report.prepareFailed}`}</p>
    <SegmentedControl label="按题筛选" value={sampleFilter} onChange={value=>{setSampleFilter(value);}} options={[
      {value:"all",text:"全部",count:report.planned},
      ...report.byQuestion.map(row=>({value:row.sample,text:row.title,count:row.planned})),
    ]}/>

    <div className="lab-report-metrics">
      <Button className="lab-report-metric" onClick={()=>setOutcomeFilter(outcomeFilter==="qualified"?"all":"qualified")}>
        <span className="muted">独立合格</span>
        <strong>{`${qualified}/${started}`}</strong>
        <span className="muted">{pct(qualifiedRate)}</span>
      </Button>
      <Button className="lab-report-metric" onClick={()=>setOutcomeFilter("all")}>
        <span className="muted">人工满意</span>
        <strong>{`${human.satisfied}/${human.judged}`}</strong>
        <span className="muted">{`${pct(human.satisfactionRate)} · 稍后 ${human.later} · 未评 ${human.pending}`}</span>
      </Button>
      <Button className="lab-report-metric" onClick={()=>setOutcomeFilter("all")}>
        <span className="muted">程序通过</span>
        <strong>{`${program.passed}/${program.judged}`}</strong>
        <span className="muted">{`${pct(program.passRate)} · 未知 ${program.unknown} · 未检 ${program.missing}`}</span>
      </Button>
      <div className="lab-report-metric">
        <span className="muted">每份合格成本</span>
        <strong>{report.cost.tokensPerQualified.value===null?"不可计算":`${report.cost.tokensPerQualified.value} Token`}</strong>
        <span className="muted">{report.cost.tokensPerQualified.note}</span>
      </div>
    </div>
    {report.cost.incomplete&&<p className="error" role="alert">{`用量记录不完整：${report.cost.incompleteReasons.join("；")}。仅报告已知部分。`}</p>}
    <p className="muted lab-report-sub">{`已知 Token ${report.cost.totalTokensKnown}（输入 ${report.cost.inputTokensKnown} · 输出 ${report.cost.outputTokensKnown} · 缓存读 ${report.cost.cacheReadTokensKnown} · 缓存写 ${report.cost.cacheWriteTokensKnown}）· 实际调用 ${report.cost.actualCalls} 次（失败 ${report.cost.failedCalls} · 重试 ${report.cost.retryCalls}）· 耗时 ${report.cost.durationMsKnown}ms · ${report.cost.note}`}</p>
    <p className="muted lab-report-sub">{`跨题合格 ${report.crossQuestion.qualifiedQuestions}/${report.crossQuestion.startedQuestions} 题（${pct(report.crossQuestion.qualifiedQuestionRate)}）· 最多重复 ${report.crossQuestion.maxRepeats} 次 · ${report.crossQuestion.note}`}</p>
    <p className="muted lab-report-sub">{`检查范围：${report.rules.checkScope}。${report.note}`}</p>

    <section className="lab-report-section" aria-label="按题表现">
      <h2>按题表现</h2>
      <div className="lab-report-questions">
        {report.byQuestion.map(row=><Button key={row.sample} className={row.sample===sampleFilter?"on":""} aria-pressed={row.sample===sampleFilter} onClick={()=>setSampleFilter(row.sample)}>
          {`${row.title}：${row.independentQualified}/${row.started}（${pct(row.rate)}）`}
        </Button>)}
      </div>
    </section>

    <SegmentedControl label="结果筛选" value={outcomeFilter} onChange={setOutcomeFilter} options={[
      {value:"all",text:"全部"},
      {value:"qualified",text:"独立合格"},
      {value:"unqualified",text:"未合格"},
    ]}/>
    <ul className="lab-report-outcomes">
      {outcomes.length===0&&<li className="muted">没有符合条件的结果</li>}
      {outcomes.map(row=><li key={row.attemptId}>
        <StatusDot tone={tone(row)} label={outcomeText(row)}/>
        <span className="lab-report-outcome-text">{`${row.sample} · 第 ${row.repeatIndex+1} 次 · ${row.stage==="started"?"已启动":row.stage==="prepare-failed"?"准备失败":"未启动"} · ${outcomeText(row)}`}</span>
        <code>{row.attemptId}</code>
      </li>)}
    </ul>
    {report.reasons.length>0&&<p className="muted lab-report-sub">{`失败原因：${report.reasons.map(row=>`${row.label} ${row.count}`).join(" · ")}`}</p>}

    <Disclosure className="lab-report-calls" summary={`调用明细（${calls.length}）`} defaultOpen={false}>
      <ul>
        {calls.length===0&&<li className="muted">没有已知调用记录</li>}
        {calls.map(call=><li key={`${call.trialId}:${call.requestId}`}>
          <code>{call.requestId}</code>
          <span>{`${call.provider}/${call.model} · ${call.totalTokens===null?"用量未知":`${call.totalTokens} Token`}${call.failed?" · 失败":""}${call.retry?" · 重试":""}${call.durationMs===null?"":" · "+call.durationMs+"ms"}`}</span>
        </li>)}
      </ul>
    </Disclosure>
  </PageStage>;
}
