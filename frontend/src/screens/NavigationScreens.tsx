import {useCallback,useState,type FormEvent} from "react";
import {api,authenticate,navigate,newSession,recents} from "../store/runtime";
import {useAuthStore,useChatStore,useNavigationStore} from "../store/stores";
import type {SessionRow} from "../domain/protocol";
import {useRequest} from "../hooks/useRequest";
import {Icon} from "../components/common/Icon";
import {SessionMarks} from "../components/common/SessionMarks";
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
  return <main className="page read-width" id="screen-home">
    {/* 顶栏已经有品牌名；这里不再重复，只报连接状态（状态由色点表达）。 */}
    <p className="home-status" role="status"><span className={`home-dot ${connection==="online"?"on":"off"}`} aria-hidden/>
      {connection==="online"?"已连接":connection==="connecting"?"正在连接电脑…":"连接暂时中断，正在恢复…"}</p>
    <div className="page-actions"><button className="ui-btn primary" onClick={()=>navigate({screen:"browse"})}>选择工作目录</button><button className="ui-btn" onClick={()=>navigate({screen:"sessions"})}>全部历史会话</button><button className="ui-btn" onClick={()=>navigate({screen:"ports"})}>端口转发</button></div>
    {session?.cwd&&session.sessionFile&&<p><button className="ui-btn" onClick={()=>{if(session.cwd&&session.sessionFile)navigate({screen:"chat",target:{cwd:session.cwd,sessionFile:session.sessionFile}});}}>返回当前会话</button></p>}
    <h2>最近使用</h2>{recents().length?<div className="row-list">{recents().map(cwd=><button key={cwd} className="nav-row" onClick={()=>navigate({screen:"sessions",cwd})}><Icon slot="ui.folder"/><span title={cwd}>{cwd}</span><Icon slot="ui.arrowRight" size={16}/></button>)}</div>:<p className="muted">还没有使用过目录。</p>}
  </main>;
}
function Status({loading,error}:{loading:boolean;error?:string}){
  return loading?<p role="status"><span className="load-dot"/> 正在加载…</p>:error?<p className="error" role="alert">{error}</p>:null;
}
export function BrowseScreen({cwd}:{cwd?:string}){
  const loader=useCallback((signal:AbortSignal)=>api.browse(cwd??"~",signal),[cwd]);
  const {data,error,loading}=useRequest(loader);
  return <main className="page read-width" id="screen-browse"><h1>选择工作目录</h1><Status loading={loading} error={error}/>
    <div className="page-actions"><button className="ui-btn root-chip" aria-haspopup="menu" onClick={()=>navigate({screen:"browse",cwd:"/mnt/c"})}>
      Windows · /mnt/c<Icon slot="ui.arrowRight" size={14}/>
    </button></div>
    {data&&<><p className="path-bar">{data.path}</p><div className="row-list">
      {data.parent&&<button className="nav-row" onClick={()=>navigate({screen:"browse",cwd:data.parent??"/"})}><Icon slot="ui.arrowLeft"/>上级目录</button>}
      {data.dirs.map(dir=><button className="nav-row" key={dir} onClick={()=>navigate({screen:"browse",cwd:`${data.path.replace(/\/$/,"")}/${dir}`})}><Icon slot="ui.folder"/><span>{dir}</span><Icon slot="ui.arrowRight" size={16}/></button>)}
    </div><div className="page-actions"><button className="ui-btn primary" onClick={()=>navigate({screen:"sessions",cwd:data.path})}>在此目录开始</button></div></>}
  </main>;
}
function SessionCard({row,fallback}:{row:SessionRow;fallback?:string}){
  const live=useNavigationStore(s=>s.statuses[row.path]);
  const active=useChatStore(s=>s.session?.sessionFile===row.path);
  const cwd=row.cwd||fallback;
  return <button type="button" className="nav-row session-row" data-path={row.path} aria-current={active?"page":undefined} disabled={!cwd} onClick={()=>cwd&&navigate({screen:"chat",target:{cwd,sessionFile:row.path}})}>
    <Icon slot="ui.chat" size={16}/><span className="session-copy"><strong>{row.name||row.firstMessage.trim().replace(/\s+/g," ")||"新会话"}</strong><small>{row.messageCount} 条消息 · {new Date(row.modified).toLocaleDateString()}</small></span>
    <SessionMarks phase={live?.phase??row.phase??(row.running?"running":row.interrupted?"interrupted":"ended")} pending={live?live.pending:row.pending}/>
  </button>;
}
export function SessionList({cwd,compact=false}:{cwd?:string;compact?:boolean}){
  const revision=useNavigationStore(s=>s.listRevision),active=useChatStore(s=>s.session);
  const loader=useCallback((signal:AbortSignal)=>api.sessions(cwd,signal),[cwd]);
  const {data,error,loading}=useRequest(loader,revision);
  const rows=data?.sessions??[];
  const live=active?.sessionFile && active.cwd && (!cwd||cwd===active.cwd) && !rows.some(row=>row.path===active.sessionFile) ? {
    path:active.sessionFile,id:active.sessionFile,cwd:active.cwd,name:active.sessionTitle,created:new Date().toISOString(),modified:new Date().toISOString(),
    messageCount:0,firstMessage:"",allMessagesText:"",open:true,running:active.streaming,interrupted:false,
  }:undefined;
  const display=live?[live,...rows]:rows;
  const pending=useNavigationStore(s=>s.pending);
  const connection=useAuthStore(s=>s.connection);
  const groups=new Map<string,SessionRow[]>();
  if(!cwd)for(const row of display){const dir=row.cwd||"未知目录";const group=groups.get(dir)??[];group.push(row);groups.set(dir,group);}
  return <div className={compact?"sidebar-sessions":"sessions-body"}>
    {cwd&&<div className="page-actions"><button className="ui-btn primary" disabled={pending||connection!=="online"} onClick={()=>newSession(cwd)}>新会话</button></div>}
    <Status loading={loading} error={error}/>{data&&!display.length&&<p className="muted">这里还没有会话。</p>}
    {cwd?<div className="row-list">{display.map(row=><SessionCard key={row.path} row={row} fallback={cwd}/>)}</div>:[...groups].map(([dir,rows])=><details className="session-group" key={dir} open={!compact}><summary>{dir} · {rows.length}</summary><div className="row-list">{rows.map(row=><SessionCard key={row.path} row={row}/>)}</div></details>)}
  </div>;
}
export function SessionsScreen({cwd}:{cwd?:string}){
  return <main className="page read-width" id="screen-sessions"><h1>{cwd?"历史会话":"全部历史会话"}</h1>{cwd&&<p className="path-bar">{cwd}</p>}<SessionList cwd={cwd}/></main>;
}
export function PortsScreen(){
  const loader=useCallback((signal:AbortSignal)=>api.ports(signal),[]);
  const {data,error,loading}=useRequest(loader);
  return <main className="page read-width" id="screen-ports"><h1>端口转发 · PortProxy</h1><Status loading={loading} error={error}/>{data&&<>
    <p className="muted">WSL IP：{data.wslIp??"未知"}</p>
    {!data.firewallLan&&!data.firewallRule&&<p className="warn">未找到防火墙放行规则。</p>}
    {data.rules.some(rule=>rule.status==="stale")&&<p className="warn">有规则指向旧 WSL IP，可在 Windows 重新执行端口转发脚本。</p>}
    <ul className="row-list ports-list">{data.rules.map(rule=><li className="nav-row" key={`${rule.listenAddress}:${rule.listenPort}`}><span>{rule.listenAddress}:{rule.listenPort} → {rule.connectAddress}:{rule.connectPort}</span><strong>{{ok:"生效中",stale:"已失效",windows:"Windows 本机",external:"外部主机"}[rule.status]}</strong></li>)}</ul>
    {!data.rules.length&&<p className="muted">没有任何转发规则。</p>}</>}
  </main>;
}
