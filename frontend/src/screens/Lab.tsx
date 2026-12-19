// The AI lab, first version: on the phone, walk through creating a group, running it (a deterministic
// script model so it works offline), stopping it, reviewing the detection summary, and comparing two
// groups. The savepoint is the shared starting point; two groups differ only in the variable, so a clean
// comparison changes exactly one thing.
import {useCallback,useState} from "react";
import type {LabComparison,LabGroup,LabReview,LabSavepoint} from "../domain/apps";
import {useRequest} from "../hooks/useRequest";
import {api} from "../store/runtime";
import {notify,useChatStore} from "../store/stores";
import "./screens.css";

export default function Lab(){
  const [revision,setRevision]=useState(0);
  const load=useCallback((signal:AbortSignal)=>api.lab(signal),[]);
  const {data,error,loading}=useRequest(load,revision);
  const session=useChatStore(s=>s.session);
  const cwd=session?.cwd??"";
  const [captureCwd,setCaptureCwd]=useState("");
  const [label,setLabel]=useState("");
  const [savepointId,setSavepointId]=useState("");
  const [task,setTask]=useState("");
  const [version,setVersion]=useState("");
  const [threshold,setThreshold]=useState(3);
  const [maxRequests,setMaxRequests]=useState(10);
  const [varParam,setVarParam]=useState("systemPrompt");
  const [varValue,setVarValue]=useState("");
  const [runGroup,setRunGroup]=useState("");
  const [runIndex,setRunIndex]=useState(0);
  const [scenario,setScenario]=useState<"loop"|"clean">("clean");
  const [compareA,setCompareA]=useState("");
  const [compareB,setCompareB]=useState("");
  const [comparison,setComparison]=useState<LabComparison>();
  const [review,setReview]=useState<LabReview>();
  const [evaluation,setEvaluation]=useState<import("../domain/apps").LabActionResult>();
  const [blind,setBlind]=useState<import("../domain/apps").LabActionResult>();
  const [evaluateRel,setEvaluateRel]=useState("");
  const [blindSeed,setBlindSeed]=useState(1);
  const [blindChoice,setBlindChoice]=useState<"left"|"right"|"tie">("tie");
  const [busy,setBusy]=useState(false);
  const groups:LabGroup[]=(data?.groups??[]);
  const savepoints:LabSavepoint[]=(data?.savepoints??[]);

  const act=async(payload:Record<string,unknown>)=>{
    setBusy(true);
    try{
      await api.labAction(payload);
      setRevision(n=>n+1);
    }catch(cause){
      notify(cause instanceof Error?cause.message:"操作失败");
    }finally{setBusy(false);}
  };

  const capture=()=>act({action:"savepoint",cwd:captureCwd.trim()||cwd});
  const createGroup=()=>{
    if(!label.trim()||!savepointId||!task.trim()||!version.trim()||!varValue.trim()){notify("分组字段要填全");return;}
    const id=`g-${label.trim()}`;
    void act({action:"group",id,label:label.trim(),savepointId,task:task.trim(),version:version.trim(),detector:{version:"v1",threshold},caps:{maxRequests},variable:{param:varParam,value:varValue.trim()}});
  };
  const run=()=>{if(!runGroup){notify("先选分组");return;}void act({action:"run",id:runGroup,index:runIndex,scenario});};
  const stop=async()=>{
    if(!runGroup){notify("先选分组");return;}
    setBusy(true);
    try{await api.labAction({action:"stop",runId:`${runGroup}:${runIndex}`});setRevision(n=>n+1);notify("已停止");}
    catch(cause){notify(cause instanceof Error?cause.message:"停止失败");}finally{setBusy(false);}
  };
  const doReview=async()=>{
    setBusy(true);
    try{const result=await api.labAction({action:"review"});setReview(result as unknown as LabReview);}
    catch(cause){notify(cause instanceof Error?cause.message:"回看失败");}finally{setBusy(false);}
  };
  const compare=async()=>{
    if(!compareA||!compareB){notify("选两个分组");return;}
    setBusy(true);
    try{const result=await api.labAction({action:"compare",a:compareA,b:compareB});if(result.error)notify(result.error);else setComparison(result as unknown as LabComparison);}
    catch(cause){notify(cause instanceof Error?cause.message:"对比失败");}finally{setBusy(false);}
  };
  const doEvaluate=async()=>{
    if(!savepointId||!evaluateRel.trim()){notify("选保存点并填要评的文件");return;}
    setBusy(true);
    try{setEvaluation(await api.labAction({action:"evaluate",savepointId,rel:evaluateRel.trim(),dimensions:[{name:"功能正确性",max:5},{name:"布局",max:5},{name:"可读性",max:5}]}));}
    catch(cause){notify(cause instanceof Error?cause.message:"评价失败");}finally{setBusy(false);}
  };
  const doBlind=async()=>{
    if(!compareA||!compareB){notify("先选两个分组");return;}
    setBusy(true);
    try{setBlind(await api.labAction({action:"blind",aId:compareA,aGroup:compareA,bId:compareB,bGroup:compareB,seed:blindSeed}));}
    catch(cause){notify(cause instanceof Error?cause.message:"盲评配对失败");}finally{setBusy(false);}
  };
  const doBlindChoice=async()=>{
    const pair=blind?.pairing?.pairId;if(!pair){notify("先配对");return;}
    setBusy(true);
    try{setBlind(await api.labAction({action:"blind-choice",pairId:pair,choice:blindChoice}));}
    catch(cause){notify(cause instanceof Error?cause.message:"记录选择失败");}finally{setBusy(false);}
  };
  const doBlindReveal=async()=>{
    const pair=blind?.pairing?.pairId;if(!pair){notify("先配对");return;}
    setBusy(true);
    try{setBlind(await api.labAction({action:"blind-reveal",pairId:pair}));}
    catch(cause){notify(cause instanceof Error?cause.message:"揭晓失败");}finally{setBusy(false);}
  };

  return <section className="screen lab">
    <header className="screen-head">
      <h1>AI 实验室</h1>
      <p>同一保存点出发，两组只改一个变量。运行用脚本模型，离线可跑；真实内网模型另有一键验收。</p>
    </header>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p className="muted">正在读取…</p>}
    <h2>保存点</h2>
    <label className="ui-field">工作目录
      <input className="ui-input" aria-label="工作目录" value={captureCwd} onChange={e=>setCaptureCwd(e.target.value)} placeholder={cwd||"默认当前会话目录"}/>
    </label>
    <button className="ui-btn" onClick={capture} disabled={busy}>捕获保存点</button>
    <ul className="lab-list">
      {savepoints.length===0&&<li className="muted">还没有保存点。</li>}
      {savepoints.map(s=><li key={s.id}><code>{s.id}</code> <span className="muted">{s.cwd} · {s.files} 个文件</span></li>)}
    </ul>
    <h2>分组</h2>
    <label className="ui-field">名称<input className="ui-input" aria-label="分组名称" value={label} onChange={e=>setLabel(e.target.value)}/></label>
    <label className="ui-field">保存点
      <select className="ui-input" aria-label="保存点" value={savepointId} onChange={e=>setSavepointId(e.target.value)}>
        <option value="">选择…</option>
        {savepoints.map(s=><option key={s.id} value={s.id}>{s.id}</option>)}
      </select>
    </label>
    <label className="ui-field">任务<input className="ui-input" aria-label="任务" value={task} onChange={e=>setTask(e.target.value)}/></label>
    <label className="ui-field">版本<input className="ui-input" aria-label="版本" value={version} onChange={e=>setVersion(e.target.value)}/></label>
    <div className="lab-row">
      <label className="ui-field">检测阈值<input className="ui-input" type="number" aria-label="检测阈值" value={threshold} onChange={e=>setThreshold(Number(e.target.value))}/></label>
      <label className="ui-field">请求上限<input className="ui-input" type="number" aria-label="请求上限" value={maxRequests} onChange={e=>setMaxRequests(Number(e.target.value))}/></label>
    </div>
    <div className="lab-row">
      <label className="ui-field">变量名<input className="ui-input" aria-label="变量名" value={varParam} onChange={e=>setVarParam(e.target.value)}/></label>
      <label className="ui-field">变量值<input className="ui-input" aria-label="变量值" value={varValue} onChange={e=>setVarValue(e.target.value)}/></label>
    </div>
    <button className="ui-btn" onClick={createGroup} disabled={busy}>建立分组</button>
    <ul className="lab-list">
      {groups.length===0&&<li className="muted">还没有分组。</li>}
      {groups.map(g=><li key={g.id}><strong>{g.label}</strong> <code>{g.id}</code> <span className="muted">{g.variable.param}={g.variable.value}</span></li>)}
    </ul>
    <h2>运行</h2>
    <label className="ui-field">分组
      <select className="ui-input" aria-label="运行分组" value={runGroup} onChange={e=>setRunGroup(e.target.value)}>
        <option value="">选择…</option>
        {groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
      </select>
    </label>
    <div className="lab-row">
      <label className="ui-field">次数<input className="ui-input" type="number" aria-label="运行次数" value={runIndex} onChange={e=>setRunIndex(Number(e.target.value))}/></label>
      <label className="ui-field">场景
        <select className="ui-input" aria-label="场景" value={scenario} onChange={e=>setScenario(e.target.value as "loop"|"clean")}>
          <option value="clean">干净（不循环）</option>
          <option value="loop">循环（触发检测）</option>
        </select>
      </label>
    </div>
    <div className="lab-actions">
      <button className="ui-btn" onClick={run} disabled={busy}>运行</button>
      <button className="ui-btn" onClick={stop} disabled={busy}>停止</button>
      <button className="ui-btn" onClick={doReview} disabled={busy}>回看</button>
    </div>
    {review&&<div className="lab-review">
      <p>已启动 {review.summary.launched} · 检出 {review.summary.detections} · 完成 {review.summary.completed}</p>
      <ul>{review.runs.map((r,i)=><li key={i}>{r.group} → {r.outcome}{r.startVerified?" · 起点已校验":""}</li>)}</ul>
    </div>}
    <h2>对比</h2>
    <div className="lab-row">
      <label className="ui-field">分组 A
        <select className="ui-input" aria-label="对比 A" value={compareA} onChange={e=>setCompareA(e.target.value)}>
          <option value="">选择…</option>
          {groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </label>
      <label className="ui-field">分组 B
        <select className="ui-input" aria-label="对比 B" value={compareB} onChange={e=>setCompareB(e.target.value)}>
          <option value="">选择…</option>
          {groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </label>
    </div>
    <button className="ui-btn" onClick={compare} disabled={busy}>对比</button>
    {comparison&&<p className={comparison.clean?"lab-clean":"lab-dirty"}>
      {comparison.clean?`干净对比：只有 ${comparison.expected.param} 不同（${comparison.expected.a} / ${comparison.expected.b}）`:`意外差异：${comparison.unexpected.map(u=>u.field).join(", ")}`}
    </p>}
    <h2>评价与盲评</h2>
    <label className="ui-field">要评的文件（保存点内相对路径）<input className="ui-input" aria-label="要评的文件" value={evaluateRel} onChange={e=>setEvaluateRel(e.target.value)} placeholder="src/index.html"/></label>
    <button className="ui-btn" onClick={doEvaluate} disabled={busy}>独立评价</button>
    {evaluation&&<div className="lab-review">
      <p>{evaluation.status==="done"?`打分 ${evaluation.modelVersion}`:`评价失败：${evaluation.error}`}</p>
      <ul>{(evaluation.scores??[]).map(s=><li key={s.dimension}>{s.dimension}：{s.score} 分 —— {s.basis}</li>)}</ul>
      {evaluation.disagreement&&<p className="muted">分歧：{evaluation.disagreement.distinct} 种分数，极差 {evaluation.disagreement.spread}</p>}
    </div>}
    <div className="lab-row">
      <label className="ui-field">种子<input className="ui-input" type="number" aria-label="盲评种子" value={blindSeed} onChange={e=>setBlindSeed(Number(e.target.value))}/></label>
      <label className="ui-field">选择
        <select className="ui-input" aria-label="盲评选择" value={blindChoice} onChange={e=>setBlindChoice(e.target.value as "left"|"right"|"tie")}>
          <option value="left">左</option><option value="tie">相当</option><option value="right">右</option>
        </select>
      </label>
    </div>
    <div className="lab-actions">
      <button className="ui-btn" onClick={doBlind} disabled={busy}>盲评配对</button>
      <button className="ui-btn" onClick={doBlindChoice} disabled={busy||!blind}>记录选择</button>
      <button className="ui-btn" onClick={doBlindReveal} disabled={busy||!blind}>揭晓</button>
    </div>
    {blind?.pairing&&<div className="lab-review">
      <p>左侧 {blind.pairing.leftLabel} · 右侧 {blind.pairing.rightLabel}{blind.leaks?" · ⚠ 泄露组别":""}</p>
      {blind.pairing.revealed?<p>揭晓：左 {blind.pairing.leftGroup} / 右 {blind.pairing.rightGroup}{blind.preferredGroup?` · 你选了 ${blind.preferredGroup}`:" · 相当"}</p>:<p className="muted">未揭晓，只见匿名槽位</p>}
    </div>}
  </section>;
}
