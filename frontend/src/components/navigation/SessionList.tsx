// 会话行渲染：侧栏与「历史会话」页共用同一套行与状态标记。
// 放在 components/navigation/ 是为了让 layout/ 不再反向依赖 screens/。
import {useCallback,useState} from "react";
import {api,navigate,newSession} from "../../store/runtime";
import {useAuthStore,useChatStore,useNavigationStore} from "../../store/stores";
import type {SessionRow} from "../../domain/protocol";
import {useRequest} from "../../hooks/useRequest";
import {Icon} from "../common/Icon";
import {SessionMarks} from "../chat/SessionMarks";
import {SegmentedControl} from "../common/Atoms";
import {Disclosure} from "../common/Disclosure";

// 加载态不占位：只画一条 2px 细条（绝对定位），加载结束后下面的会话列表不会整体上弹。
// 文字仍在 DOM 里供读屏（sr-only），不是“悄悄没了”。
export function Status({loading,error}:{loading:boolean;error?:string}){
  if(error)return <p className="error" role="alert">{error}</p>;
  return <div className={`status-slot${loading?" is-busy":""}`} role="status">
    <span className="sr-only">{loading?"正在加载…":""}</span>
  </div>;
}

export function SessionCard({row,fallback}:{row:SessionRow;fallback?:string}){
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
  const [filter,setFilter]=useState<"all"|"running"|"idle">("all");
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
  const shown=compact||filter==="all"?display:display.filter(row=>filter==="running"?row.running:!row.running);
  const countOf=(kind:"all"|"running"|"idle")=>kind==="all"?display.length:display.filter(row=>kind==="running"?row.running:!row.running).length;
  return <div className={compact?"sidebar-sessions":"sessions-body"}>
    {cwd&&<div className="page-actions"><button className="ui-btn primary" disabled={pending||connection!=="online"} onClick={()=>newSession(cwd)}>新会话</button></div>}
    {!compact&&<SegmentedControl label="会话筛选" value={filter} onChange={setFilter} options={[
      {value:"all",text:"全部",count:countOf("all")},
      {value:"running",text:"运行中",count:countOf("running")},
      {value:"idle",text:"空闲",count:countOf("idle")},
    ]}/>}
    <Status loading={loading} error={error}/>{data&&!display.length&&<p className="muted">这里还没有会话。</p>}{!compact&&display.length>0&&!shown.length&&<p className="muted">这一档暂时没有会话。</p>}
    {cwd?<div className="row-list">{shown.map(row=><SessionCard key={row.path} row={row} fallback={cwd}/>)}</div>:[...groups].map(([dir,rows0])=>{const rows=rows0.filter(row=>shown.includes(row));return rows.length?<Disclosure className="session-group" key={dir} defaultOpen={!compact} summary={<><span>{dir} · {rows.length}</span><Icon slot="ui.arrowDown" size={14} className="chev"/></>}><div className="row-list">{rows.map(row=><SessionCard key={row.path} row={row}/>)}</div></Disclosure>:null;})}
  </div>;
}
