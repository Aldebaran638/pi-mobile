import {useCallback,useEffect,useRef,useState} from "react";
import type {CockpitChange,CockpitSnapshot} from "../domain/apps";
import {useRequest} from "../hooks/useRequest";
import {api} from "../store/runtime";
import {CockpitLogin} from "./CockpitLogin";
import "./cockpit.css";
import {Button,Input} from "../components/common/Controls";
import {StatusBadge} from "../components/common/Status";

type Account=CockpitSnapshot["accounts"][number];
const membership={active:"在池",paused:"已暂停",outside:"未入池"};
const filters={
  全部:()=>true,
  号池中:(row:Account)=>row.membership!=="outside",
  未入池:(row:Account)=>row.membership==="outside",
  异常:(row:Account)=>row.requiresReauth||row.quotaFailed||row.membership==="paused",
};

export default function Cockpit(){
  const [revision,reload]=useState(0);
  const [login,setLogin]=useState<Account|"new">();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [pending,setPending]=useState<{change:CockpitChange;accepted:boolean}>();
  const load=useCallback(async(signal:AbortSignal)=>{
    const result=await api.cockpit(signal);
    if(pending&&!signal.aborted){
      const {change,accepted}=pending;
      const current=result.accounts.find(a=>a.id===change.id);
      const verified=current&&(change.action==="refresh"?!current.quotaFailed:
        change.action==="join"?current.membership!=="outside":current.membership==="outside");
      setNotice(accepted&&verified?"已核对最新账号状态":"未能确认操作成功，请核对最新状态。未自动重试。");
    }
    return result;
  },[pending]);
  const {data,error,loading}=useRequest(load,revision,true);
  const [syncing,setSyncing]=useState(0);
  const synced=useRef<boolean|{cancel?:boolean}>(false);
  // Quota in the snapshot is whatever the account last stored, so one open of this
  // screen asks each account for its current windows. Refreshing never touches the pool.
  useEffect(()=>{
    if(!data||synced.current)return;
    const gate:{cancel?:boolean}={};
    synced.current=gate;
    void (async()=>{
      let changed=false;
      for(const row of data.accounts){
        if(row.membership==="outside"&&row.requiresReauth)continue;
        setSyncing(n=>n+1);
        changed=await api.changeAccount({id:row.id,action:"refresh",expected:row.membership}).then(()=>true,()=>changed);
        setSyncing(n=>n-1);
      }
      if(changed&&!gate.cancel){reload(n=>n+1);}
    })();
    return()=>{gate.cancel=true;};
  },[data,reload]);
  async function submit(row:Account,action:CockpitChange["action"]){
    if(busy||loading)return;
    if(action==="remove"&&!window.confirm(`将 ${row.email} 移出号池？账号会保留。`))return;
    const change={id:row.id,action,expected:row.membership};
    setBusy(true);setNotice("");
    const accepted=await api.changeAccount(change).then(()=>true,()=>false);
    setPending({change,accepted});setBusy(false);
  }
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState<keyof typeof filters>("全部");
  const refresh=()=>{setNotice("");if(data)setPending(undefined);reload(n=>n+1);};
  const search=query.trim().toLowerCase();
  const rows=data?.accounts.filter(row=>filters[filter](row)&&row.email.toLowerCase().includes(search));
  if(login)return <CockpitLogin target={login==="new"?undefined:login} close={message=>{
    setLogin(undefined);refresh();setNotice(message);setFilter("全部");setQuery("");
  }}/>;
  return <section className="cockpit">
    <div className="cp-row"><h1>Cockpit</h1>
      {data&&<Button disabled={busy||loading} onClick={refresh}>刷新列表</Button>}
    </div>
    {loading&&<p role="status">正在读取账号…</p>}
    {busy&&<p role="status">正在提交…</p>}
    {syncing>0&&<p role="status">正在同步实时额度 —— 还有 {syncing} 个账号没读到…</p>}
    {!loading&&!error&&notice&&<p role="status">{notice}</p>}
    {error!==undefined&&<div role="alert">{pending&&"操作结果未确认，请重试读取列表。"}Cockpit 暂不可用，请检查服务和主机授权。 <Button onClick={refresh}>重试</Button></div>}
    {data&&rows&&<>
      <Overview {...data}/>
      <Button disabled={busy||loading} onClick={()=>setLogin("new")}>添加账号</Button>
      {data.accounts.length===0?<p>暂无 Codex 账号</p>:<>
        <Input type="search" aria-label="搜索邮箱" placeholder="搜索邮箱" value={query} onChange={e=>setQuery(e.target.value)}/>
        <div className="cp-grid" role="group" aria-label="筛选账号">
          {Object.keys(filters).map(name=><Button key={name} aria-pressed={filter===name}
            onClick={()=>setFilter(name as keyof typeof filters)}>{name}</Button>)}
        </div>
        {rows.length===0&&<p>没有匹配的账号 <Button onClick={()=>{setFilter("全部");setQuery("");}}>清除筛选</Button></p>}
        <div className="cp-cards">
          {rows.map(row=><AccountCard key={row.id} row={row} disabled={busy||loading} submit={submit} login={()=>setLogin(row)}/>)}
        </div>
      </>}
    </>}
  </section>;
}

function Overview({running,accounts}:CockpitSnapshot){
  const metrics={账号总数:accounts.length,号池成员:accounts.filter(filters.号池中).length,
    其中暂停:accounts.filter(row=>row.membership==="paused").length,需授权:accounts.filter(row=>row.requiresReauth).length};
  return <div className="cp-box cp-overview">
    <div className="cp-row"><strong>Codex / GPT</strong><StatusBadge tone={running?"ok":"warn"}>网关{running?"运行中":"未运行"}</StatusBadge></div>
    <dl className="cp-grid">{Object.entries(metrics).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </div>;
}

function AccountCard({row,disabled,submit,login}: {login:()=>void;row:Account;disabled:boolean;submit:(row:Account,action:CockpitChange["action"])=>Promise<void>}){
  return <article className="cp-box">
    <strong>{row.email}</strong>
    <div className="cp-row cp-meta"><span>{row.plan||"套餐未知"} · {membership[row.membership]}</span>
      <StatusBadge tone={row.requiresReauth?"err":row.membership==="outside"?"muted":"ok"}>{row.requiresReauth?"需重新授权":"授权正常"}</StatusBadge>
    </div>
    {/* 授权失效已经在上面的红字里说了；配额读失败只是数据可能过期，用次要颜色，别两条红字挤在一起 */}
    {row.quotaFailed&&!row.requiresReauth&&<p className="cp-meta">配额读取失败，下面的百分比可能是旧的</p>}
    <Usage label="5 小时" remaining={row.hourlyPercent}/>
    <Usage label="每周" remaining={row.weeklyPercent}/>
    <details><summary>账号详情</summary>
      <div>{row.membership==="outside"?"账号已保留，不参与号池服务。":row.membership==="paused"?"仍在号池中，已暂停服务。":"号池成员，未暂停。"}</div>
      <div><Button disabled={disabled} onClick={login}>重新授权</Button></div>
      <div>账号 ID：{row.id}</div>
      <div className="cp-row">
        <Button disabled={disabled} onClick={()=>void submit(row,"refresh")}>刷新配额</Button>
        {row.membership==="outside"?
          <Button disabled={disabled||row.requiresReauth} onClick={()=>void submit(row,"join")}>加入号池</Button>:
          <Button disabled={disabled} onClick={()=>void submit(row,"remove")}>移出号池</Button>}
      </div>
    </details>
  </article>;
}

function Usage({label,remaining}:{label:string;remaining:number|null}){
  // The bar is what is left: it drains from the right as quota is consumed.
  return <div className="cp-usage"><span>{label}剩余</span>
    {remaining===null?<span/>:<progress aria-label={`${label}剩余`} max={100} value={remaining}/>}
    <span>{remaining===null?"未知":`${remaining}%`}</span>
  </div>;
}
