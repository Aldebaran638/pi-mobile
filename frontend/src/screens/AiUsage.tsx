import {useEffect,useMemo,useState} from "react";
import Heatmap,{buildYear,buildRecords} from "../components/usage/Heatmap";
import {useRequest} from "../hooks/useRequest";
import {api} from "../store/runtime";
import "./cockpit.css";
import {Button,Input} from "../components/common/Controls";
import {CustomModule} from "../components/common/CustomModule";

const compact=(value:number)=>{
  if(value>=1e9)return `${(value/1e9).toFixed(2)}B`;
  if(value>=1e6)return `${(value/1e6).toFixed(value>=1e7?0:1)}M`;
  if(value>=1e3)return `${(value/1e3).toFixed(0)}k`;
  return String(value);
};
const day=(offset:number)=>{
  const date=new Date(Date.now()-offset*24*3600*1000);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
};
const yearDays=(year:number)=>({from:`${year}-01-01`,to:`${year}-12-31`});

export default function AiUsageScreen(){
  const [range,setRange]=useState({from:day(6),to:day(0)});
  const [provider,setProvider]=useState("");
  const [model,setModel]=useState("");
  const [refresh,trigger]=useState(0);
  const [backfilling,setBackfilling]=useState(false);
  const [year,setYear]=useState(new Date().getFullYear());
  const [metric,setMetric]=useState<"total"|"requests">("total");
  const [picked,setPicked]=useState<string|null>(null);
  const params=useMemo(()=>({
    ...(range.from?{from:range.from}:{}),...(range.to?{to:range.to}:{}),
    ...(provider?{provider}:{}),...(model?{model}:{}),
  }),[range,provider,model]);
  const load=useMemo(()=>(signal:AbortSignal)=>api.aiUsage(params,signal),[params]);
  const {data,error,loading}=useRequest(load,refresh);
  const yearParams=useMemo(()=>yearDays(year),[year]);
  const yearLoad=useMemo(()=>(signal:AbortSignal)=>api.aiUsage(yearParams,signal),[yearParams]);
  const {data:yearData}=useRequest(yearLoad,refresh);
  const allLoad=useMemo(()=>(signal:AbortSignal)=>api.aiUsage({},signal),[]);
  const {data:allData}=useRequest(allLoad,refresh);
  const dayLoad=useMemo(()=>(signal:AbortSignal)=>picked?api.aiUsage({from:picked,to:picked},signal):Promise.resolve(undefined),[picked]);
  const {data:dayData}=useRequest(dayLoad,refresh);
  const known=data?.totalKnown;
  const peak=data?Math.max(1,...data.days.map(d=>d.total)):1;
  const windows=useMemo(()=>{
    if(!allData)return null;
    const by=new Map(allData.days.map(d=>[d.date,d]));
    const sum=(from:Date,to:Date)=>{
      let requests=0,total=0;
      const c=new Date(from);
      while(c<=to){const d=by.get(`${c.getFullYear()}-${String(c.getMonth()+1).padStart(2,"0")}-${String(c.getDate()).padStart(2,"0")}`);if(d){requests+=d.requests;total+=d.total;}c.setDate(c.getDate()+1);}
      return {requests,total};
    };
    const today=new Date();
    const back=(n:number)=>{const d=new Date();d.setDate(d.getDate()-(n-1));return d;};
    const all=[...by.values()].reduce((a,d)=>({requests:a.requests+d.requests,total:a.total+d.total}),{requests:0,total:0});
    return {today:sum(today,today),d7:sum(back(7),today),d30:sum(back(30),today),all};
  },[allData]);
  const years=useMemo(()=>{
    const set=new Set([year,...((allData?.days??yearData?.days??[]).map(d=>Number(d.date.slice(0,4))))]);
    return [...set].sort((a,b)=>b-a);
  },[year,allData,yearData]);
  const chips=windows?[["今天",windows.today],["近 7 天",windows.d7],["近 30 天",windows.d30],["累计",windows.all]] as [string,{requests:number;total:number}][]:[];
  const records=useMemo(()=>allData?buildRecords(allData.days,allData.hours,allData.models):null,[allData]);
  const weeks=useMemo(()=>buildYear(year,yearData?.days??[],year),[year,yearData]);
  const backfill=async()=>{
    setBackfilling(true);
    try{await api.aiUsageBackfill();}catch{trigger(n=>n+1);}
    finally{setBackfilling(false);}
  };
  // 补录是后台进程：稍后再刷新一次拿到新数据。
  useEffect(()=>{
    if(!backfilling)return;
    const timer=setTimeout(()=>trigger(n=>n+1),3000);
    return()=>clearTimeout(timer);
  },[backfilling]);
  // 点热力图只选「看哪天的详情」：不动顶部筛选范围，也不清掉服务商/模型筛选。
  // 之前这里顺手改了 range，点一下就把用户的范围换掉了，取消选中还不还原。
  const pick=(date:string)=>setPicked(p=>(p===date?null:date));
  return <section className="cockpit">
    <div className="cp-row"><h1>AI 用量</h1></div>
    <div className="cp-box usage-filters">
      {/* 写操作（补录历史）与只读筛选分开：按钮靠右，说明写在标题旁 */}
      <div className="cp-row usage-filters-head">
        <strong>筛选</strong>
        <span className="cp-muted">按范围与模型筛选</span>
        <Button disabled={backfilling||loading} onClick={backfill} title="把能确认来源的历史调用补录进来">{backfilling?"补录中…":"补录历史"}</Button>
      </div>
      {/* 标签用 htmlFor 而不是把控件包进 label：包起来会让手机浏览器把点击派发两次，
          下拉和日期选择器一闪就被关掉，看起来就是点了没反应。 */}
      <div className="usage-filter-grid">
        <div className="usage-field">
          <label htmlFor="usage-from">从</label>
          <Input id="usage-from" type="date" value={range.from} onChange={e=>setRange(r=>({...r,from:e.target.value}))}/>
        </div>
        <div className="usage-field">
          <label htmlFor="usage-to">到</label>
          <Input id="usage-to" type="date" value={range.to} onChange={e=>setRange(r=>({...r,to:e.target.value}))}/>
        </div>
        <div className="usage-field">
          <label htmlFor="usage-provider">服务商</label>
          <select id="usage-provider" value={provider} onChange={e=>{setProvider(e.target.value);setModel("");}}>
            <option value="">全部</option>{(data?.models.map(m=>m.provider)??[]).filter((p,i,a)=>a.indexOf(p)===i).map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div className="usage-field">
          <label htmlFor="usage-model">模型</label>
          <select id="usage-model" value={model} onChange={e=>setModel(e.target.value)}>
            <option value="">全部</option>{(data?.models.filter(m=>!provider||m.provider===provider).map(m=>m.model)??[]).filter((p,i,a)=>a.indexOf(p)===i).map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>
    </div>
    {loading&&!data&&<p role="status">正在统计…</p>}
    {error!==undefined&&<div role="alert">无法读取用量。<Button onClick={()=>trigger(n=>n+1)}>重试</Button></div>}
    {data&&known&&<>
      <div className="cp-box cp-overview"><div className="cp-row"><strong>{range.from||range.to?"这一范围":"全部记录"}· 已知用量</strong>
        <span className="cp-muted">{data.coverage.lastAt?`最近一次 ${data.coverage.lastAt.slice(0,16).replace("T"," ")}`:"暂无记录"}</span></div>
        <dl className="cp-grid"><div><dt>请求 · 已知</dt><dd>{known.requests}</dd></div>
          <div><dt>输入</dt><dd>{compact(known.input)}</dd></div>
          <div><dt>输出</dt><dd>{compact(known.output)}</dd></div>
          <div><dt>缓存读</dt><dd>{compact(known.cacheRead)}</dd></div>
          <div><dt>缓存写</dt><dd>{compact(known.cacheWrite)}</dd></div>
          <div><dt>合计</dt><dd>{compact(known.total)}</dd></div></dl>
        {/* 这一张只算有 Token 数据的调用；四窗口那几个数是全部调用次数。
            不写清口径会出现「同一屏 10517 与 10523」的两个请求数。 */}
        {data.unknown.requests>0&&<p className="cp-meta">另有 {data.unknown.requests} 次调用没有 Token 数据，不计入这里的合计（下面四个窗口按全部调用次数计）。</p>}
      </div>
      {/* 记录天数不足 30 天时，「近 30 天」与「累计」必然相同；不说清会以为三张卡是同一个数 */}
      {chips.length>0&&allData&&allData.days.length>0&&allData.days.length<30&&
        <p className="cp-meta">记录从 {allData.days[0]?.date} 开始，共 {allData.days.length} 天 —— 不足 30 天时「近 30 天」与「累计」是同一个数。</p>}
      {chips.length>0&&<div className="cp-chips">
        {chips.map(item=>{const [label,w]=item;return <div key={label} className="cp-chip"><dt>{label}</dt><dd>{compact(w.total)}</dd><span className="cp-muted">{w.requests} 次调用</span></div>;})}
      </div>}
      <CustomModule registryId="usage-heatmap" title={`${year} 年打卡`} subtitle="点一天看当天详情，再点同一天收起" action={<div className="cp-metric">
          {years.map(y=><Button key={y} aria-pressed={y===year} onClick={()=>setYear(y)}>{y}</Button>)}
          <Button aria-pressed={metric==="total"} onClick={()=>setMetric("total")}>Token</Button>
          <Button aria-pressed={metric==="requests"} onClick={()=>setMetric("requests")}>请求</Button>
        </div>}>
        {yearData&&<Heatmap weeks={weeks} metric={metric} onPick={pick} selected={picked}/>}
      </CustomModule>
      {records&&<div className="cp-box cp-records"><strong>个人纪录</strong>
        <dl className="cp-grid">
          <div><dt>当前连续</dt><dd>{records.currentStreak} 天</dd></div>
          <div><dt>最长连续</dt><dd>{records.longestStreak} 天</dd></div>
          <div><dt>活跃天数</dt><dd>{records.activeDays}</dd></div>
          <div><dt>单日峰值</dt><dd>{records.peakDay?compact(records.peakDay.total):"-"}</dd></div>
        </dl>
        {records.topHour&&<p className="cp-meta">最常使用 {String(records.topHour.hour).padStart(2,"0")}:00–{String((records.topHour.hour+1)%24).padStart(2,"0")}:00（{records.topHour.requests} 次）</p>}
        {records.topModel&&<p className="cp-meta">最常用模型 {records.topModel.provider}/{records.topModel.model}（{compact(records.topModel.total)} Token）</p>}
      </div>}
      {picked&&dayData&&<div className="cp-box"><div className="cp-row"><strong>{picked} 详情</strong>
        <Button type="button"  onClick={()=>setPicked(null)}>收起这一天</Button></div>
        {dayData.hours.some(h=>h.requests>0)?dayData.hours.filter(h=>h.requests>0).map(h=>(
          <div key={h.hour} className="cp-usage"><span>{String(h.hour).padStart(2,"0")}:00</span>
            <progress aria-label={`${h.hour} 点请求 ${h.requests}`} max={Math.max(1,...dayData.hours.map(x=>x.requests))} value={h.requests}/>
            <span>{h.requests} 次</span></div>
        )):<p className="cp-meta">这一天没有已记录的调用。</p>}
        {dayData.models.length>0&&<div className="cp-usage-cp"><strong>模型占比</strong>
          {dayData.models.map(m=><div key={`${m.provider}/${m.model}`} className="cp-usage"><span>{m.model}</span>
            <progress aria-label={`${m.model} 占比`} max={Math.max(1,dayData.models[0]?.total??1)} value={m.total}/>
            <span>{m.requests} 次</span></div>)}</div>}
        <details><summary>逐笔明细（{dayData.records.total} 笔）</summary>
          {dayData.records.items.map((r,i)=>{
            const when=new Date(r.t).toLocaleTimeString();
            const state=r.status==="interrupted"?" · 中断":r.status!=="ok"?" · 无用量":"";
            const used=r.usage?`${compact(r.usage.input)}入 ${compact(r.usage.output)}出`:"—";
            const sum=r.usage?compact(r.usage.input+r.usage.output+r.usage.cacheRead+r.usage.cacheWrite):"—";
            return <div key={i} className="cp-kv"><span>{when} {r.provider}/{r.model}（{r.purpose}）{state}</span>
              <span className="cp-muted">{used}</span><span>{sum}</span></div>;
          })}</details>
      </div>}
      {data.days.length===0?<p>这段时间没有已记录的调用。</p>:
        <div className="cp-box"><strong>每天用量</strong>
          {data.days.map(d=><div key={d.date} className="cp-usage"><span>{d.date.slice(5)}</span>
            <progress aria-label={`${d.date} 用量`} max={peak} value={d.total}/><span>{compact(d.total)}</span></div>)}
        </div>}
      {data.models.length>0&&<div className="cp-box"><strong>按模型</strong>
        {data.models.map(m=><div key={`${m.provider}/${m.model}`} className="cp-kv"><span>{m.provider}/{m.model}</span>
          <span className="cp-muted">{m.requests} 次</span><span>{compact(m.total)}</span></div>)}
      </div>}
      {(data.unknown.requests>0)&&<div className="cp-box cp-warning"><strong>未上报用量</strong>
        <span className="cp-muted">{data.unknown.requests} 次调用没有 Token 数据（{data.unknown.noUsage} 次无返回、{data.unknown.interrupted} 次中断），不计入合计。</span></div>}
      {(data.unattributed.requests>0)&&<div className="cp-box cp-meta"><strong>未归类会话</strong>
        <span className="cp-muted">{data.unattributed.requests} 次调用来自没有 Mobile 标记的会话（{data.unattributed.providers.join("、")}），单列不混入总数。</span></div>}
      <p className="cp-muted">统计的是本 Mobile 实际发生的模型调用，不是套餐剩余额度。思考 Token 已含在输出里，不重复相加。</p>
    </>}
  </section>;
}
