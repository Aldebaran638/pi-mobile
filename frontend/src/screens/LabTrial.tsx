import {useEffect,useState} from "react";
import {Button} from "../components/common/Controls";
import {StatusDot,type StatusTone} from "../components/common/Status";
import {ModalSheet} from "../components/overlays/ModalSheet";
import type {LabTrialState} from "../domain/labTrial";
import {api,navigate} from "../store/runtime";
import {useAuthStore} from "../store/stores";
import "./screens.css";
import "./lab.css";

const REVIEW_LABEL={none:"未封批",sealed:"已封批，未揭晓",revealed:"已揭晓"} as const;
const BATCH_LABEL:Record<"created"|"running"|"complete"|"stopped"|"paused",string>={created:"已创建",running:"运行中",complete:"已结束",stopped:"已停止",paused:"已暂停"};
const BATCH_TONE:Record<"created"|"running"|"complete"|"stopped"|"paused",StatusTone>={created:"muted",running:"active",complete:"ok",stopped:"muted",paused:"warn"};

export default function LabTrial(){
  const online=useAuthStore(s=>s.connection==="online");
  const [state,setState]=useState<LabTrialState>();
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [reload,setReload]=useState(0);
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!online)return;
    const controller=new AbortController();
    api.labTrial(controller.signal).then(next=>{
      if(controller.signal.aborted)return;
      setState(next);setError("");
    }).catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"读取试跑设置失败");});
    return ()=>controller.abort();
  },[online,reload]);
  const start=async()=>{
    setBusy(true);
    try{
      const result=await api.labTrialStart();
      setNotice(`已创建批次 ${result.batchId}，正在串行试跑；离开页面也会继续。`);
      setError("");setConfirm(false);setReload(value=>value+1);
    }catch(cause){setError(cause instanceof Error?cause.message:"启动失败");setConfirm(false);}
    finally{setBusy(false);}
  };
  const plan=state?.plan;
  const last=state?.lastRun;
  return <section className="lab-trial" aria-label="最小真实试跑">
    <header className="lab-batch-head">
      <h2>最小真实试跑</h2>
      <span className="muted">1 题 × 2 次 · 串行</span>
      <Button disabled={!online} onClick={()=>setReload(value=>value+1)}>刷新</Button>
    </header>
    {error&&<p className="error" role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {!state&&<p className="muted">{online?"正在读取试跑设置…":"连接中断，稍后自动重试"}</p>}
    {state&&!plan&&<p role="status">{state.planError??"试跑设置未就绪"}</p>}
    {plan&&<>
      <p>{`题目：${plan.title} · 每次上限 ${plan.limits.requests} 请求 / ${plan.limits.minutes} 分钟 / ${plan.limits.tokens} Token`}</p>
      <p className="muted">{`最坏总计：${plan.total.attempts} 次 · ${plan.total.requests} 请求 · ${plan.total.minutes} 分钟 · ${plan.total.tokens} Token · 只走 ${plan.model.provider}（${plan.model.id}，思考 ${plan.model.thinking}）`}</p>
      <p className="muted">{`Skill：${plan.skill} · 约束：${plan.constraints.join("、")} · 检查：${plan.checkMode==="generic"?"通用检查 + 人工判断":"题目专属检查"}`}</p>
    </>}
    {state&&state.problems.length>0&&<ul className="error lab-trial-problems" role="alert">{state.problems.map(text=><li key={text}>{text}</li>)}</ul>}
    <div className="row">
      <Button disabled={busy||!online||!state?.ready} variant="primary" onClick={()=>setConfirm(true)}>开始真实试跑…</Button>
    </div>
    <p className="muted">未确认不会发起任何模型请求；确认后最多两次串行，只使用内网 {plan?.model.provider??"qwen-lan"}。</p>
    {last&&<article className="practice-card lab-trial-last">
      <p><strong>{last.mode==="real"?"最近一次真实批次":"最近一次试跑（模拟，开发用）"}</strong> <code>{last.batchId}</code></p>
      <p><StatusDot tone={BATCH_TONE[last.status]} label={BATCH_LABEL[last.status]}/><span>{` ${BATCH_LABEL[last.status]} · 实测：已启动 ${last.measured.started}/2 · 交付 ${last.measured.delivered} · 失败 ${last.measured.failed} · 取消 ${last.measured.cancelled} · 未启动 ${last.measured.pending}`}</span></p>
      <p>{`人工评价（单列）：已评 ${last.human.rated} · 未评 ${last.human.unrated} · ${REVIEW_LABEL[last.human.reviewState]}`}</p>
      {last.human.reviewState!=="none"&&<p className="muted">{`盲评：已判 ${last.human.judged} · 稍后评 ${last.human.later} · 待评 ${last.human.pending}`}</p>}
      <div className="row">
        <Button onClick={()=>navigate({screen:"lab-review",batchId:last.batchId})}>逐件盲评</Button>
        <Button onClick={()=>navigate({screen:"lab-report",batchId:last.batchId})}>成绩报告</Button>
      </div>
    </article>}
    <ModalSheet open={confirm} onClose={()=>{if(!busy)setConfirm(false);}} className="dialog-card lab-trial-confirm" label="确认真实试跑">
      <h2>确认真实试跑</h2>
      {plan&&<p>{`将实际向内网 ${plan.model.provider}（${plan.model.id}）发起请求：${plan.title}，串行 ${plan.total.attempts} 次。最坏 ${plan.total.requests} 请求 / ${plan.total.minutes} 分钟 / ${plan.total.tokens} Token。每次独立新环境，首次正式交付即冻结；离开页面也会继续；人工评价不会自动代填。`}</p>}
      <div className="row">
        <Button disabled={busy} onClick={()=>setConfirm(false)}>取消</Button>
        <Button disabled={busy} variant="primary" onClick={()=>void start()}>确认开始真实试跑</Button>
      </div>
    </ModalSheet>
  </section>;
}
