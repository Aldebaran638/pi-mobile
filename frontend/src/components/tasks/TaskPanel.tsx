// 任务面板：标题栏就是全部状态（进度数字、自动推进、更多），下面只有两段（需求/已完成）。
// 归档与清单管理是二级视图，靠标题旁的返回箭头回去；灵感不在这里，它有自己的页。
import {useEffect,useRef,useState} from "react";
import type {TaskBoard,TaskChange} from "../../domain/taskBoard";
import {api,send} from "../../store/runtime";
import {useChatStore,useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {ModalSheet} from "../overlays/ModalSheet";
import {useAnimatedClose} from "../../hooks/useAnimatedClose";
import {ScreenLayer} from "../overlays/ScreenLayer";
import {IconButton} from "../../components/common/IconButton";
import {TaskArchive} from "../tasks/TaskArchive";
import {TaskFlow} from "../tasks/TaskFlow";
import {TaskForm,type Draft} from "../tasks/TaskForm";
import {TaskManage} from "../tasks/TaskManage";
import {TaskRow} from "../tasks/TaskRow";
import {DependencyPicker} from "../tasks/DependencyPicker";
import {dependencyGraph} from "../../domain/taskGraph";
import "./tasks.css";

let serial=0;
const list="project";
// 分组名形如「R · 恢复整个工作现场」：筛选按前缀，芯片放不下全名。
const groupKey=(name:string)=>name.split(/[\s·]+/)[0]||name;
// 分组名形如「R · 恢复整个工作现场」：芯片上只放编号（R/C）看不出是什么，
// 显示「·」后面的名字，编号仍用于筛选与新增。
const groupLabel=(name:string)=>name.includes("·")?name.split("·").slice(1).join("·").trim():name;

function ProposalRow({text}:{text:string}){
  return <div className="task-row" data-state="review">
    <div className="task-line">
      <span className="task-dot" data-state="review"/>
      <button className="task-detail" type="button" onClick={()=>send({type:"plan-review"})}>
        <span className="task-description">{text}</span>
      </button>
    </div>
  </div>;
}

export function TaskPanel({sessionFile,board,close}:{sessionFile:string;board:TaskBoard;close:()=>void}){
  const [tab,setTab]=useState<"open"|"done">("open");
  // 列表与流程图同一份数据，两种看法；切换靠透明度，不用 display 硬切。
  const [view,setView]=useState<"list"|"flow">("list");
  const [group,setGroup]=useState("");
  const [sub,setSub]=useState<"archive"|"manage">();
  const [menu,setMenu]=useState(false);
  // 开始是不可逆的花钱动作：同槽位第一下变成「确认」，四秒不动就退回，不额外占一行。
  const [arming,setArming]=useState(false);
  const [expanded,setExpanded]=useState<string>();
  // 行的 ⋮ 菜单与依赖选择浮层由面板统一管：切 tab / 收起行 / Esc 时一起收口。
  const [rowMenu,setRowMenu]=useState<string>();
  const [depTask,setDepTask]=useState<string>();
  const [draft,setDraft]=useState<Draft>();
  const [pending,setPending]=useState<string>();
  const [error,setError]=useState<string>();
  const [appFrame,setAppFrame]=useState<{taskId:string;url:string}|undefined>(undefined);
  const [appError,setAppError]=useState<string|undefined>(undefined);
  const [versions,setVersions]=useState<{taskId:string;current?:{hash:string;at:string;size:number};versions:{hash:string;at:string;size:number}[]}|undefined>(undefined);
  const result=useChatStore(state=>state.taskResult);
  const dialog=useOverlayStore(state=>state.dialog);
  const root=useRef<HTMLElement>(null);
  const bar=useRef<HTMLElement>(null);
  // 归档是标记：主列表与进度都不算上它们，单独一页列出来并可还原。
  const archived=board[list].filter(row=>row.archived);
  const rows=board[list].filter(row=>!row.archived);
  const depItem=depTask?rows.find(row=>row.id===depTask):undefined;
  const done=rows.filter(row=>row.status==="done").length;
  const goals=rows.filter(row=>!row.parent);
  const groups=[...new Set(goals.map(row=>row.group))];
  const keys=[...new Set(groups.map(groupKey))];
  const filter=keys.includes(group)?group:"";
  const visible=rows.filter(row=>!filter||groupKey(row.group)===filter);
  const roots=groups.filter(name=>!filter||groupKey(name)===filter)
    .flatMap(name=>visible.filter(item=>item.group===name&&!item.parent&&(tab==="done")===(item.status==="done")));
  const running=board.run?.list===list&&board.run.state==="running";
  const paused=board.run?.list===list&&board.run.state==="paused";
  const canRun=rows.some(row=>!row.group.includes("需用户明确授权")&&(row.status==="active"||row.status==="pending"));
  const locked=!!pending||!!draft;
  const revision=board.revision;

  useEffect(()=>{root.current?.focus({preventScroll:true});},[]);
  // 收起行或切 tab 时行菜单跟着收：菜单不属于收起后的行。
  useEffect(()=>{if(!expanded)setRowMenu(undefined);},[expanded]);
  useEffect(()=>{
    if(!menu)return;
    const away=(event:PointerEvent)=>{if(!bar.current?.contains(event.target as Node))setMenu(false);};
    document.addEventListener("pointerdown",away);
    return()=>document.removeEventListener("pointerdown",away);
  },[menu]);
  useEffect(()=>{
    if(!pending||result?.requestId!==pending)return;
    setPending(undefined);setError(result.error);
    if(!result.error)setDraft(undefined);
  },[result,pending]);

  function save(change?:TaskChange){
    if(pending)return;
    const requestId=`task-${Date.now()}-${++serial}`;
    const scope={sessionFile,requestId,revision:draft?.revision??revision};
    const sent=change?send({type:"task-edit",...scope,edit:{list,change}}):send({type:"task-import",...scope});
    if(sent){setPending(requestId);setError(undefined);}
  }
  // 一个按钮管三态：没跑就开始（顺手打开任务模式），跑着就暂停，暂停着继续。停止本次执行在「更多」里。
  function toggleRun(){
    if(locked)return;
    if(running){setArming(false);save({kind:"pause"});return;}
    if(!canRun)return;
    if(!arming){setArming(true);setTimeout(()=>setArming(false),4000);return;}
    setArming(false);
    if(board.mode!=="on")send({type:"task-mode",sessionFile,enabled:true});
    save({kind:"start"});
  }
  const restore=(ids:string[])=>save({kind:"unarchive",ids});
  const openVersions=async(taskId:string)=>{
    setAppError(undefined);
    try{ setVersions({taskId,...await api.taskAppVersions(sessionFile,taskId)}); }
    catch(cause){ setAppError(cause instanceof Error?cause.message:"读取历史失败"); }
  };
  const revertTo=async(hash:string)=>{
    if(!versions)return;
    try{
      const next=await api.revertTaskApp(sessionFile,versions.taskId,hash);
      setVersions({taskId:versions.taskId,...next});
    }catch(cause){ setAppError(cause instanceof Error?cause.message:"回退失败"); }
  };
  const openApp=async(taskId:string)=>{
    setAppError(undefined);
    try{
      const {ticket}=await api.openTaskApp(sessionFile,taskId);
      setAppFrame({taskId,url:`/api/apps/task-app?ticket=${encodeURIComponent(ticket)}`});
    }catch(cause){setAppError(cause instanceof Error?cause.message:"打开应用失败");}
  };
  const {closing,requestClose}=useAnimatedClose(close);
  // Esc 逐层收口：行菜单 → 标题栏菜单 → 草稿 → 子页 → 面板；ModalSheet 负责拦住底层并只调这一处。
  const dismissEscape=()=>{
    if(rowMenu){setRowMenu(undefined);return;}
    if(menu){setMenu(false);return;}
    if(draft){setDraft(undefined);setError(undefined);return;}
    if(sub){setSub(undefined);return;}
    requestClose();
  };
  const proposals=board.plan?board.plan.requirements:undefined;
  const title=sub==="archive"?"已归档":sub==="manage"?"清单管理":"任务清单";
  return <>
    <ModalSheet open closing={closing} onClose={()=>{if(rowMenu){setRowMenu(undefined);return;}if(menu){setMenu(false);return;}if(!draft)requestClose();}} onEscape={dismissEscape} overlayClassName="task-overlay" className="task-panel" label={title} panelRef={root} tabIndex={-1}>
      <header className="task-head" ref={bar}>
        {sub&&<IconButton aria-label="返回清单" onClick={()=>setSub(undefined)}><Icon slot="ui.arrowLeft"/></IconButton>}
        <h2>{title}</h2>
        {sub==="archive"?<span className="task-count num">{archived.length}</span>
          :sub?null:<span className="task-count num">{done} / {rows.length}</span>}
        <span className="spacer"/>
        {!sub&&<IconButton className="task-run" aria-pressed={running} data-arming={arming} disabled={locked||(!running&&!canRun)}
          aria-label={running?"暂停自动推进":arming?"确认开始":"自动推进"}
          title={running?"暂停":arming?"再点一次开始":paused?"继续":"自动推进"}
          onClick={toggleRun}><Icon slot={running?"ui.pause":arming?"ui.toolOk":"ui.play"} size={18}/></IconButton>}
        {!sub&&<IconButton aria-label="更多" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon slot="ui.moreV"/></IconButton>}
        <IconButton aria-label="关闭任务面板" onClick={close}><Icon slot="ui.x"/></IconButton>
        {menu&&!sub&&<div className="task-menu">
          <button aria-label="已归档" onClick={()=>{setMenu(false);setSub("archive");}}><Icon slot="ui.ports" size={16}/>已归档<span className="num">{archived.length}</span></button>
          <div className="task-menu-sep"/>
          <button onClick={()=>{setMenu(false);setSub("manage");}}><Icon slot="ui.doc" size={16}/>清单管理</button>
          {(running||paused)&&<button className="danger" onClick={()=>{setMenu(false);save({kind:"cancel"});}}><Icon slot="ui.x" size={16}/>停止本次执行</button>}
        </div>}
      </header>
      {sub==="archive"?<fieldset disabled={locked} className="task-body"><TaskArchive rows={archived} restore={restore}/></fieldset>
      :sub==="manage"?<fieldset disabled={locked} className="task-body"><TaskManage board={board} importList={()=>save()} exportMarkdown={()=>send({type:"task-export",sessionFile,requestId:`export-${Date.now()}`})}/></fieldset>
      :<>
        <div className="task-track"><i style={{width:`${rows.length?done/rows.length*100:0}%`}}/></div>
        <fieldset disabled={locked} className="task-seg">
          <button aria-pressed={tab==="open"} onClick={()=>{setTab("open");setExpanded(undefined);}}>需求 <b className="num">{roots.length?visible.filter(row=>!row.parent&&row.status!=="done").length:0}</b></button>
          <button aria-pressed={tab==="done"} onClick={()=>{setTab("done");setExpanded(undefined);}}>已完成 <b className="num">{visible.filter(row=>!row.parent&&row.status==="done").length}</b></button>
        </fieldset>
        <fieldset disabled={locked} className="task-filters">
          <div className="task-chips">
            <button className="task-chip" aria-pressed={!filter} onClick={()=>{setGroup("");setExpanded(undefined);}}>全部</button>
            {keys.map(key=><button key={key} className="task-chip" aria-pressed={filter===key} onClick={()=>{setGroup(key);setExpanded(undefined);}}>{groupLabel(groups.find(name=>groupKey(name)===key)??key)}</button>)}
          </div>
          <IconButton type="button" className="task-view-toggle" aria-pressed={view==="flow"}
            aria-label={view==="flow"?"看列表":"看依赖流程"} title={view==="flow"?"看列表":"看依赖流程"}
            onClick={()=>setView(view==="flow"?"list":"flow")}><Icon slot={view==="flow"?"ui.checklist":"ui.ports"} size={16}/></IconButton>
        </fieldset>
        {dialog&&<button className="ui-btn task-dialog-hint" onClick={close}>会话有待回答问题，返回查看</button>}
        {error&&<small role="alert" className="error task-error">{error}</small>}
        <fieldset disabled={locked} className="task-body" key={`${tab}:${filter}`}>
          {proposals?.filter(goal=>!filter||groupKey(goal.goal)===filter||!filter).map((goal,index)=><ProposalRow key={`proposal-${index}`} text={goal.goal}/>)}
          {/* 列表与流程图叠在同一格，靠透明度切换；两边的 DOM 都在，切回来不用重建。 */}
          <div className={`task-view${view==="flow"?" show-flow":""}`}>
            <div className="task-view-list" aria-hidden={view==="flow"}>
              {roots.length===0?<div className="task-empty">
                <Icon slot="ui.toolOk" size={26} className="ic task-empty-mark"/>
                <p>{tab==="done"?"还没有完成的任务":"需求都做完了"}</p>
                <button type="button" className="ui-btn" onClick={()=>{setTab(tab==="done"?"open":"done");setExpanded(undefined);}}>{tab==="done"?"看需求":"看已完成"}</button>
              </div>:roots.map((item,index)=>{
                const children=visible.filter(row=>row.parent===item.id);
                const first=roots[index-1]?.group!==item.group;
                return <div key={item.id}>
                  {first&&!filter&&groups.length>1&&<h3>{item.group}</h3>}
                  <TaskRow sessionFile={sessionFile} openApp={openApp} openVersions={openVersions} item={item} children={children} rows={rows}
                    history={board.history?.filter(event=>event.id===item.id&&event.list===list).reverse()}
                    expanded={expanded===item.id} toggle={()=>{setExpanded(expanded===item.id?undefined:item.id);setRowMenu(undefined);}}
                    menuOpen={rowMenu===item.id} onMenu={open=>setRowMenu(open?item.id:undefined)} onDeps={()=>setDepTask(item.id)}
                    add={()=>setDraft({kind:"add",revision,text:"",parent:item.id})}
                    change={save} edit={(kind:"rename"|"delete"|"split")=>setDraft({kind,item,revision,text:kind==="split"?"":item.text})}/>
                </div>;
              })}
            </div>
            <div className="task-view-flow" aria-hidden={view!=="flow"}>
              <TaskFlow graph={dependencyGraph(visible)} rows={visible} onOpen={id=>{setView("list");setExpanded(id);}}/>
            </div>
          </div>
        </fieldset>
        {tab==="open"&&!filter.includes("需用户明确授权")&&<fieldset disabled={locked} className="task-add">
          <button type="button" className="ui-btn" aria-label="新增需求" onClick={()=>setDraft({kind:"add",text:"",revision,group:groups.find(name=>groupKey(name)===filter)})}><Icon slot="ui.plus" size={16}/>新增需求</button>
        </fieldset>}
      </>}
      {draft&&!sub&&<TaskForm draft={draft} stale={!pending&&draft.revision!==revision} waiting={!!pending} save={save} cancel={()=>{setDraft(undefined);setError(undefined);}}/>}
    </ModalSheet>
    {depItem&&<DependencyPicker task={depItem} rows={rows}
      onSave={depends=>save({kind:"dependencies",id:depItem.id,depends})} onClose={()=>setDepTask(undefined)}/>}
    {appError&&<p role="alert" className="error task-app-error">{appError}</p>}
    {versions&&<ScreenLayer className="task-app-frame" role="dialog">
      <header className="task-app-head"><strong>历史版本 · {versions.taskId}</strong>
        <IconButton aria-label="关闭历史版本" onClick={()=>setVersions(undefined)}><Icon slot="ui.x" size={16}/></IconButton>
      </header>
      <div className="task-app-versions">
        {versions.current&&<div className="task-app-version current"><span>当前</span><small>{versions.current.hash} · {Math.round(versions.current.size/1024)}KB</small></div>}
        {versions.versions.length===0&&<p className="muted">还没有更早的版本。</p>}
        {versions.versions.map(version=><div className="task-app-version" key={version.hash}>
          <span>{new Date(version.at).toLocaleString()}</span>
          <small>{version.hash} · {Math.round(version.size/1024)}KB</small>
          <button type="button" className="ui-btn" onClick={()=>void revertTo(version.hash)}>回退到此版</button>
        </div>)}
      </div>
    </ScreenLayer>}
    {appFrame&&<ScreenLayer className="task-app-frame" role="dialog">
      <header className="task-app-head"><strong>任务应用</strong>
        <IconButton aria-label="关闭应用" onClick={()=>setAppFrame(undefined)}><Icon slot="ui.x" size={16}/></IconButton>
      </header>
      {/* 沙箱只给脚本，不给同源：页面拿不到会话、存储或 token。 */}
      <iframe className="task-app-view" title="任务应用" src={appFrame.url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>
    </ScreenLayer>}
  </>;
}