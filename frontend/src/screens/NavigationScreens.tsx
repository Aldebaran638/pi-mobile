import {useCallback,useState,type FormEvent} from "react";
import {api,authenticate,navigate,newSession,recents} from "../store/runtime";
import {useAuthStore,useChatStore,useNavigationStore} from "../store/stores";
import type {SessionRow} from "../domain/protocol";
import {useRequest} from "../hooks/useRequest";
import {Icon} from "../components/common/Icon";
import {SessionMarks} from "../components/common/SessionMarks";
import {SessionList,Status} from "../components/navigation/SessionList";
import {PageStage} from "../components/layout/PageStage";
import {KpiGrid} from "../components/common/Atoms";
import "./screens.css";

export function TokenScreen(){
  const [token,setToken]=useState("");
  const problem=useNavigationStore(s=>s.problem),connection=useAuthStore(s=>s.connection);
  const submit=(event:FormEvent)=>{event.preventDefault();authenticate(token);};
  return <main className="token-screen"><form onSubmit={submit} className="token-form">
    <div className="brand" aria-hidden="true"><Icon slot="pi" size={46} view={48} stroke={4.6}/></div><h1>π Mobile</h1><p className="muted">输入访问令牌以连接</p>
    <label htmlFor="token-input">访问令牌</label><input id="token-input" type="password" className="ui-input" value={token} onChange={event=>setToken(event.target.value)} autoComplete="off"/>
    <button type="submit" className="ui-btn primary" disabled={!token.trim()||connection==="connecting"}>连接</button>
    {problem&&<p role="alert" className="error">{problem}</p>}
  </form></main>;
}
export function HomeScreen(){
  const session=useChatStore(s=>s.session),connection=useAuthStore(s=>s.connection);
  // 概览卡只报真实数字：会话总数与运行中来自同一份列表，目录数来自本地最近记录。
  const loader=useCallback((signal:AbortSignal)=>api.sessions(undefined,signal),[]);
  const {data}=useRequest(loader);
  const rows=data?.sessions??[];
  const running=rows.filter(row=>row.running).length;
  // 本地最近选择可能为空（换设备/清缓存），而侧栏的活跃目录来自会话列表。
  // 两处不同源会让首页写「工作目录 0」却能从侧栏看到目录 —— 这里回退到会话里的目录。
  const local=recents();
  const fromSessions=[...new Set(rows.map(row=>row.cwd).filter((cwd):cwd is string => !!cwd))].slice(0,5);
  const dirs=local.length?local:fromSessions;
  return <PageStage id="screen-home">
    <KpiGrid items={[
      {label:"会话",value:data?rows.length:"—",hint:"全部历史会话"},
      {label:"运行中",value:data?running:"—",hint:running?"正在出结果":"当前空闲"},
      {label:"工作目录",value:dirs.length,hint:local.length?"最近用过":"会话所在"},
      {label:"连接",value:connection==="online"?"在线":connection==="connecting"?"连接中":"断开",hint:connection==="online"?"本机服务可达":"正在恢复"},
    ]}/>
    <div className="page-actions">
      <button className="ui-btn primary" onClick={()=>navigate({screen:"browse"})}>选择工作目录</button>
      <button className="ui-btn" onClick={()=>navigate({screen:"sessions"})}>全部历史会话</button>
      <button className="ui-btn" onClick={()=>navigate({screen:"ports"})}>端口转发</button>
      {session?.cwd&&session.sessionFile&&<button className="ui-btn" onClick={()=>{if(session.cwd&&session.sessionFile)navigate({screen:"chat",target:{cwd:session.cwd,sessionFile:session.sessionFile}});}}>返回当前会话</button>}
    </div>
    <h2>最近使用</h2>{dirs.length?<div className="row-list">{dirs.map(cwd=><button key={cwd} className="nav-row" onClick={()=>navigate({screen:"sessions",cwd})}><Icon slot="ui.folder"/><span title={cwd}>{cwd}</span><Icon slot="ui.arrowRight" size={16}/></button>)}</div>:<p className="muted">还没有使用过目录。</p>}
  </PageStage>;
}
export function BrowseScreen({cwd}:{cwd?:string}){
  const loader=useCallback((signal:AbortSignal)=>api.browse(cwd??"~",signal),[cwd]);
  const {data,error,loading}=useRequest(loader);
  return <PageStage id="screen-browse"><h1>选择工作目录</h1><Status loading={loading} error={error}/>
    <div className="page-actions"><button className="ui-btn root-chip" aria-haspopup="menu" onClick={()=>navigate({screen:"browse",cwd:"/mnt/c"})}>
      Windows · /mnt/c<Icon slot="ui.arrowRight" size={14}/>
    </button></div>
    {data&&<><p className="path-bar">{data.path}</p><div className="row-list">
      {data.parent&&<button className="nav-row" onClick={()=>navigate({screen:"browse",cwd:data.parent??"/"})}><Icon slot="ui.arrowLeft"/>上级目录</button>}
      {data.dirs.map(dir=><button className="nav-row" key={dir} onClick={()=>navigate({screen:"browse",cwd:`${data.path.replace(/\/$/,"")}/${dir}`})}><Icon slot="ui.folder"/><span>{dir}</span><Icon slot="ui.arrowRight" size={16}/></button>)}
    </div><div className="page-actions"><button className="ui-btn primary" onClick={()=>navigate({screen:"sessions",cwd:data.path})}>在此目录开始</button></div></>}
  </PageStage>;
}
export function SessionsScreen({cwd}:{cwd?:string}){
  return <PageStage id="screen-sessions"><h1>{cwd?"历史会话":"全部历史会话"}</h1>{cwd&&<p className="path-bar">{cwd}</p>}<SessionList cwd={cwd}/></PageStage>;
}
export function PortsScreen(){
  const loader=useCallback((signal:AbortSignal)=>api.ports(signal),[]);
  const {data,error,loading}=useRequest(loader);
  return <PageStage id="screen-ports"><h1>端口转发 · PortProxy</h1><Status loading={loading} error={error}/>{data&&<>
    <p className="muted">WSL IP：{data.wslIp??"未知"}</p>
    {!data.firewallLan&&!data.firewallRule&&<p className="warn">未找到防火墙放行规则。</p>}
    {data.rules.some(rule=>rule.status==="stale")&&<p className="warn">有规则指向旧 WSL IP，可在 Windows 重新执行端口转发脚本。</p>}
    <ul className="row-list ports-list">{data.rules.map(rule=><li className="nav-row" key={`${rule.listenAddress}:${rule.listenPort}`}><span>{rule.listenAddress}:{rule.listenPort} → {rule.connectAddress}:{rule.connectPort}</span><strong>{{ok:"生效中",stale:"已失效",windows:"Windows 本机",external:"外部主机"}[rule.status]}</strong></li>)}</ul>
    {!data.rules.length&&<p className="muted">没有任何转发规则。</p>}</>}
  </PageStage>;
}
