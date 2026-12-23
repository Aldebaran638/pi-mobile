// OpenCode Go subscription allowance: plan, live 5h/week/month meters and daily usage.
import {useCallback,useEffect,useState} from "react";
import {useRequest} from "../hooks/useRequest";
import {api} from "../store/runtime";
import {Button} from "../components/common/Controls";
import "./cockpit.css";

const METER_LABELS={fiveHour:"5 小时",week:"本周",month:"本月"} as const;
const PLAN_NAMES:Record<string,string>={go:"OpenCode Go","go-plus":"OpenCode Go Plus","go-teams":"OpenCode Go Teams"};
const pad=(value:number)=>String(value).padStart(2,"0");
function when(iso:string|null|undefined){
  if(!iso)return "";
  const date=new Date(iso);
  if(Number.isNaN(date.getTime()))return "";
  return `${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
const money=(microCents:number)=>`$${(microCents/1e8).toFixed(2)}`;
const compact=(value:number)=>{
  if(value>=1e6)return `${(value/1e6).toFixed(value>=1e7?0:1)}M`;
  if(value>=1e3)return `${(value/1e3).toFixed(0)}k`;
  return String(value);
};

export default function OpenCodeGo(){
  const [refresh,setRefresh]=useState(0);
  const load=useCallback((signal:AbortSignal)=>api.opencodeGo(signal),[]);
  const {data,error,loading}=useRequest(load,refresh,true);
  // The screen is meant to show live allowance while open; refreshing also stays read-only.
  useEffect(()=>{
    const timer=window.setInterval(()=>setRefresh(n=>n+1),30_000);
    return()=>window.clearInterval(timer);
  },[]);
  return <section className="cockpit">
    <div className="cp-row"><h1>OpenCode 额度</h1>
      <Button disabled={loading} onClick={()=>setRefresh(n=>n+1)}>{loading?"刷新中…":"刷新"}</Button>
    </div>
    {loading&&!data&&<p role="status">正在读取额度…</p>}
    {error!==undefined&&<div role="alert">无法读取 OpenCode 额度：{error} <Button onClick={()=>setRefresh(n=>n+1)}>重试</Button></div>}
    {data&&!data.signedIn&&<div className="cp-box"><strong>未登录</strong>
      <p>{data.error??"还没登录 OpenCode Console。"}</p>
      <p className="cp-meta">在终端运行 npx @opencode/console@latest login，登录后点刷新。</p>
    </div>}
    {data?.signedIn&&<>
      <div className="cp-box cp-overview">
        <div className="cp-row"><strong>{PLAN_NAMES[data.product??"go"]??data.product??"OpenCode Go"}</strong>
          <span className="cp-muted">{data.cancelAtPeriodEnd?"到期后不再续费":data.resumability==="paused"?"续费已暂停":data.resumability==="renewing"?"自动续费中":""}</span></div>
        {data.termEndsAt&&<p className="cp-meta">本期至 {when(data.termEndsAt)}</p>}
        <p className="cp-meta">额度按服务端状态实时读取，折算金额不代表账单。</p>
      </div>
      <div className="cp-cards">
        {data.meters.map(meter=>{
          const label=METER_LABELS[meter.key];
          const remaining=meter.limitMicroCents>0?Math.max(0,Math.min(100,Math.round(((meter.limitMicroCents-meter.usedMicroCents)/meter.limitMicroCents)*100))):null;
          return <article className="cp-box" key={meter.key} aria-label={`${label}额度`}>
            <strong>{label}</strong>
            {remaining===null
              ?<div className="cp-usage"><span>剩余</span><span>未知</span></div>
              :<div className="cp-usage"><span>剩余</span><progress aria-label={`${label}剩余`} max={100} value={remaining}/><span>{remaining}%</span></div>}
            <p className="cp-meta">已用 {money(meter.usedMicroCents)} / {money(meter.limitMicroCents)} 额度</p>
            <p className="cp-meta">{meter.resetsAt?`重置于 ${when(meter.resetsAt)}`:"重置时间未知"}</p>
          </article>;
        })}
      </div>
      <div className="cp-box"><strong>每日用量</strong>
        {data.activity&&data.activity.daily.length>0
          ?data.activity.daily.map(day=><div className="cp-kv" key={day.date}><span>{day.date}</span>
            <span className="cp-muted">{day.requests} 次 · {compact(day.tokens)} Token</span><span>{money(day.costMicroCents)}</span></div>)
          :<p className="cp-meta">还没有用量记录。</p>}
      </div>
      <p className="cp-muted">数据来自 OpenCode Console；每 30 秒自动刷新。更新于 {when(data.fetchedAt)}。</p>
    </>}
  </section>;
}
