import {useEffect,useRef,useState} from "react";
import type {Task,TaskBoard,TaskChange} from "../../domain/taskBoard";
import {api,send} from "../../store/runtime";
import {useChatStore,useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {IdeasPanel} from "./IdeasPanel";
import {TaskBookView} from "./TaskBookView";
import "./tasks.css";

const statuses=["pending","active","blocked","done"] as const;
type Draft={revision:string;text:string} & (
  | {kind:"add";group?:string;parent?:string}
  | {kind:"rename"|"split"|"delete";item:Task}
);
let serial=0;

function TaskForm({draft,stale,waiting,save,cancel}:{draft:Draft;stale:boolean;waiting:boolean;save:(change:TaskChange)=>void;cancel:()=>void}){
  const [text,setText]=useState(draft.text);
  const parts=text.split("\n").map(line=>line.trim()).filter(Boolean);
  const valid=draft.kind==="split"?parts.length>=2&&parts.length<=12&&parts.every(part=>part.length<=512):!!text.trim();
  const heading={add:"新建任务",rename:"修改任务",split:"拆分为子任务",delete:"删除任务"}[draft.kind];
  function submit(){
    switch(draft.kind){
      case "add":save({kind:"add",text:text.trim(),group:draft.group,parent:draft.parent});break;
      case "rename":save({kind:"rename",id:draft.item.id,text:text.trim()});break;
      case "split":save({kind:"split",id:draft.item.id,parts});break;
      case "delete":save({kind:"delete",id:draft.item.id});break;
    }
  }
  return <form className="task-form" onSubmit={event=>{event.preventDefault();if(valid&&!waiting&&!stale)submit();}}>
    <strong>{heading} {draft.kind!=="add"&&draft.item.id}</strong>
    {draft.kind==="delete"?<div className="task-confirm">确认删除「{draft.item.text}」？</div>:<>
      {draft.kind==="split"&&<small>保留原任务。每行一个子任务，输入 2–12 行。</small>}
      <textarea className="ui-input" autoFocus aria-label={heading} value={text} maxLength={draft.kind==="split"?6155:512}
        rows={draft.kind==="split"?4:3} onChange={event=>setText(event.target.value)}/>
    </>}
    {stale&&<small role="alert">清单已变化，未覆盖新内容。请复制草稿，取消后重新编辑。</small>}
    <div className="menu-actions"><button className="ui-btn" type="button" onClick={cancel} disabled={waiting}>取消</button>
      <button className={`ui-btn ${draft.kind==="delete"?"danger":"primary"}`} disabled={!valid||waiting||stale}>{draft.kind==="delete"?"确认删除":"保存"}</button></div>
  </form>;
}

function nextStatus(status:Task["status"]):Task["status"]{
  return status==="pending"?"active":status==="active"?"done":status==="blocked"?"pending":"pending";
}

function TaskRow({sessionFile,item,children,rows,history,expanded,toggle,change,edit,add,first,last,openApp,openVersions}:{sessionFile:string;children:Task[];rows:Task[];history:TaskBoard["history"];add:()=>void;item:Task;expanded:boolean;toggle:()=>void;change:(action:TaskChange)=>void;edit:(kind:"rename"|"delete"|"split")=>void;first:boolean;last:boolean;openApp:(taskId:string)=>void;openVersions:(taskId:string)=>void}){
  const {id,text,status}=item;
  const locked=item.group.includes("需用户明确授权");
  const mark=(value:Task["status"])=>change({kind:"status",id,status:value});
  const evidence=[item,...children].filter(row=>row.proof).map(row=>({id:row.id,proof:row.proof??""}));
  for(const [index,check] of (item.checks??[]).entries()) if(check.proof) evidence.push({id:`${id}-check-${index}`,proof:check.proof});
  return <div className="task-row" data-state={status}>
    <div className="task-line">
      <button type="button" className="task-dot" aria-label={`${id} 状态`} title={status} onClick={()=>mark(nextStatus(status) as Task["status"])}/>
      <button className="task-detail" type="button" aria-expanded={expanded} onClick={toggle}>
        <span className="task-description">{text}</span>
      </button>
      <span className="task-chips">
        {children.length>0&&<span className="chip" aria-label={`步骤 ${children.length}`}><Icon slot="ui.checklist" size={14}/><b>{children.length}</b></span>}
        {!!item.depends?.length&&<span className="chip" aria-label={`依赖 ${item.depends.length}`}><Icon slot="ui.ports" size={14}/><b>{item.depends.length}</b></span>}
        {!!item.acceptance?.length&&<span className="chip" aria-label={`验收 ${item.acceptance.length}`}><Icon slot="ui.toolOk" size={14}/><b>{item.acceptance.length}</b></span>}
        {evidence.length>0&&<span className="chip" aria-label={`证据 ${evidence.length}`}><Icon slot="ui.attach" size={14}/><b>{evidence.length}</b></span>}
      </span>
      <button type="button" className="icon-btn" aria-label={`展开 ${id}`} aria-expanded={expanded} onClick={toggle}><Icon slot="ui.arrowDown" size={16}/></button>
    </div>
    {/* 展开用 0fr/1fr 过渡，不用条件渲染硬切；内容常驻，收起时高度为 0。 */}
    <div className={`task-collapse${expanded?" open":""}`} aria-hidden={!expanded}><div className="task-collapse-inner"><div className="task-controls">
      {item.outcome&&<p className="task-outcome">{item.outcome}</p>}
      {item.app&&<div className="task-app-entry">
        <button type="button" className="ui-btn" onClick={()=>openApp(id)}><Icon slot="ui.doc" size={14}/>打开应用</button>
        <small className="muted">哈希 {item.app.hash} · {Math.round(item.app.size/1024)}KB</small>
        <button type="button" className="ui-btn" onClick={()=>openVersions(id)}>历史版本</button>
      </div>}
      {children.length>0&&<ol className="task-steps">{children.map(child=><li key={child.id} data-state={child.status}>{child.text}{child.result&&<small> · {child.result}</small>}</li>)}</ol>}
      {!!item.acceptance?.length&&<ul className="task-accept">{item.acceptance.map((criterion,index)=>{
        const check=item.checks?.[index];
        return <li key={index} data-passed={check?.passed}><Icon slot={check?.passed?"ui.toolOk":"ui.toolRunning"} size={14}/><span>{criterion}{check?.result&&<small> · {check.result}</small>}</span></li>;
      })}</ul>}
      {!!item.depends?.length&&<p className="task-depends"><Icon slot="ui.ports" size={14}/>{" "}{item.depends.map(dep=>rows.find(row=>row.id===dep)?.text??dep).join("、")}</p>}
      {evidence.map(row=>{
        const proof=row.proof;
        const href=/^https?:\/\//.test(proof)?proof:api.fileUrl(proof,sessionFile);
        return <a key={row.id} className="task-proof" href={href} target="_blank" rel="noreferrer"><Icon slot="ui.attach" size={14}/>{" "}{proof.split("/").at(-1)}</a>;
      })}
      <details className="task-edit"><summary><Icon slot="ui.moreV" size={14}/>编辑</summary>
        {history?.length?<details><summary>变更记录 · {history.length}</summary>{history.map((event,i)=><p key={i}><small>{new Date(event.at).toLocaleString()}</small> {event.summary}</p>)}</details>:null}
        {item.result&&<p>{item.result}</p>}
        {item.next&&<p>{item.next}</p>}
        <div className="task-dots">{statuses.map(value=><button type="button" key={value} className="task-dot" data-state={value} aria-label={value} aria-pressed={status===value} onClick={()=>mark(value)}/>)}</div>
        {locked?null:<>
          <div>
            <button type="button" disabled={first} onClick={()=>change({kind:"move",id,direction:"up"})}>上移</button>
            <button type="button" disabled={last} onClick={()=>change({kind:"move",id,direction:"down"})}>下移</button>
            <button type="button" onClick={()=>edit("rename")}>改名</button>
            <button type="button" onClick={add}>加子项</button>
            <button type="button" onClick={()=>edit("split")}>拆分</button>
            <button type="button" className="error" onClick={()=>edit("delete")}>删除</button>
          </div>
          <details><summary>依赖</summary>{rows.filter(row=>row.id!==id).map(row=><label key={row.id} className="task-line"><input type="checkbox" checked={item.depends?.includes(row.id)??false} onChange={event=>change({kind:"dependencies",id,depends:event.target.checked?[...item.depends??[],row.id]:(item.depends??[]).filter(dep=>dep!==row.id)})}/><span className="task-description">{row.text}</span></label>)}</details>
        </>}
      </details>
    </div></div></div>
  </div>;
}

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
  const list="project";
  const [maintenance,setMaintenance]=useState(false);
  const [tab,setTab]=useState<"ideas"|"open"|"done"|"archived">("open");
  const [group,setGroup]=useState("");
  const [expanded,setExpanded]=useState<string>();
  const [draft,setDraft]=useState<Draft>();
  const [pending,setPending]=useState<string>();
  const [confirm,setConfirm]=useState<{kind:"start"|"cancel";revision:string}>();
  const [error,setError]=useState<string>();
  const result=useChatStore(state=>state.taskResult);
  // 任务应用在自己的沙箱里跑：一次性票换 HTML，frame 拿不到 token。
  const [appFrame,setAppFrame]=useState<{taskId:string;url:string}|undefined>(undefined);
  const [appError,setAppError]=useState<string|undefined>(undefined);
  // 历史版本：旧版都在磁盘上，回退就是把那一版重新写成当前版。
  const [versions,setVersions]=useState<{taskId:string;current?:{hash:string;at:string;size:number};versions:{hash:string;at:string;size:number}[]}|undefined>(undefined);
  const dialog=useOverlayStore(state=>state.dialog);
  const root=useRef<HTMLElement>(null);
  // 归档是标记：主列表与进度都不算上它们，单独一页列出来并可还原。
  const archivedRows=board[list].filter(row=>row.archived);
  const rows=board[list].filter(row=>!row.archived);
  const goals=rows.filter(row=>!row.parent);
  const groups=[...new Set(goals.map(row=>row.group))];
  const filter=groups.includes(group)?group:"";
  const visible=filter?rows.filter(row=>row.group===filter):rows;
  const roots=groups.flatMap(name=>visible.filter(item=>item.group===name&&!item.parent&&(tab==="done")===(item.status==="done")));
  const restore=(ids:string[])=>save({kind:"unarchive",ids});
  function renderRoots():React.ReactNode{
    return roots.map((item,index)=>{
      const children=visible.filter(row=>row.parent===item.id);
      const first=roots[index-1]?.group!==item.group;
      return <div key={item.id}>
        {first&&!filter&&groups.length>1&&<h3>{item.group}</h3>}
        <TaskRow sessionFile={sessionFile} openApp={openApp} openVersions={openVersions} item={item} children={children} rows={rows}
          history={board.history?.filter(event=>event.id===item.id&&event.list===list).reverse()}
          expanded={expanded===item.id} toggle={()=>setExpanded(expanded===item.id?undefined:item.id)}
          add={()=>setDraft({kind:"add",revision,text:"",parent:item.id})}
          change={save} edit={kind=>setDraft({kind,item,revision,text:kind==="split"?"":item.text})} first={first} last={roots[index+1]?.group!==item.group}/>
      </div>;
    });
  }
  const waiting=!!pending;
  const revision=board.revision;
  const run=board.run;
  const selected=run?.list===list;
  const modeOn=board.mode==="on";
  const canRun=rows.some(row=>!row.group.includes("需用户明确授权")&&(row.status==="active"||row.status==="pending"));
  const locked=waiting||!!draft||!!confirm;
  useEffect(()=>{root.current?.focus({preventScroll:true});},[]);
  useEffect(()=>{
    if(!pending||result?.requestId!==pending)return;
    setPending(undefined);setError(result.error);
    if(!result.error){setDraft(undefined);setConfirm(undefined);}
  },[result,pending]);
  function setMode(enabled:boolean){
    if(waiting)return;
    send({type:"task-mode",sessionFile,enabled});
  }
  function save(change?:TaskChange){
    if(waiting)return;
    const requestId=`task-${Date.now()}-${++serial}`;
    const scope={sessionFile,requestId,revision:draft?.revision??confirm?.revision??revision};
    const sent=change?send({type:"task-edit",...scope,edit:{list,change}}):send({type:"task-import",...scope});
    if(sent){setPending(requestId);setError(undefined);}
  }
  const book=board.book;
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
  const shown=book&&(!filter||book.draft.requirement===filter)?book:undefined;
  const proposals=tab==="open"&&board.plan?board.plan.requirements:undefined;
  return <div className="overlay task-overlay" onClick={event=>{if(!draft&&event.target===event.currentTarget)close();}}>
    <section className="task-panel" ref={root} tabIndex={-1} role="dialog" aria-label="任务清单" aria-modal="true"
      onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();if(draft)setDraft(undefined);else close();}}}>
      <header className="modal-header"><strong>{tab==="ideas"?"灵感池":"需求与任务"}</strong><span className="spacer"/>
        {tab!=="ideas"&&<button className="icon-btn" disabled={locked} aria-label="清单管理" aria-expanded={maintenance} onClick={()=>setMaintenance(!maintenance)}><Icon slot="ui.moreV"/></button>}
        <button className="icon-btn" aria-label="关闭任务面板" onClick={close}><Icon slot="ui.x"/></button></header>
      <fieldset disabled={locked} className="task-nav task-tabs">
        {(["ideas","open","done","archived"] as const).map(key=><button key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);setMaintenance(false);setGroup("");setExpanded(undefined);}}>{{ideas:"灵感",open:"需求",done:"已完成",archived:"已归档"}[key]}</button>)}
      </fieldset>
      {tab==="archived"?<div className="task-archived">
        {archivedRows.length===0&&<p className="muted">还没有归档的任务。归档后它会出现在这里，可随时还原。</p>}
        {archivedRows.map(item=><details className="task-archived-row" key={item.id} data-result={item.archiveResult??"partial"}>
          <summary>
            <Icon slot={item.archiveResult==="done"?"ui.toolOk":"ui.toolRunning"} size={14}/>
            <span className="task-archived-text">{item.text}</span>
            <small className="muted">{item.archiveResult==="done"?"已完成":"部分完成"}</small>
            {/* 还原按钮放在 summary 里，点它不要顺带展开或收起详情。 */}
            <button type="button" className="ui-btn" onClick={event=>{event.preventDefault();event.stopPropagation();restore([item.id]);}}>还原</button>
          </summary>
          {item.outcome&&<p className="task-outcome">{item.outcome}</p>}
          {item.result&&<p className="task-outcome">{item.result}</p>}
          {!!item.acceptance?.length&&<ul className="task-accept">{item.acceptance.map((criterion,index)=><li key={index} data-passed={item.checks?.[index]?.passed}>
            <Icon slot={item.checks?.[index]?.passed?"ui.toolOk":"ui.toolRunning"} size={14}/><span>{criterion}</span>
          </li>)}</ul>}
        </details>)}
        {archivedRows.length>1&&<button type="button" className="ui-btn" onClick={()=>restore(archivedRows.map(row=>row.id))}>全部还原</button>}
      </div>:null}
      {tab!=="archived"&&tab==="ideas"?<IdeasPanel key={sessionFile} cwd={useChatStore.getState().session?.cwd??""} sessionFile={sessionFile} close={close}/>:<>
      <div className="task-track"><div style={{width:`${goals.length?goals.filter(row=>row.status==="done").length/goals.length*100:0}%`}}/></div>
      {tab==="open"&&!maintenance&&<fieldset className="task-run" disabled={locked&&!confirm||waiting}>
        <label className="task-mode"><input type="checkbox" aria-label="任务模式" checked={modeOn} onChange={event=>setMode(event.target.checked)}/></label>
        {modeOn&&(confirm?<>
          <button className="ui-btn" onClick={()=>setConfirm(undefined)}>返回</button>
          <button className="ui-btn primary" disabled={confirm.revision!==revision} onClick={()=>save({kind:confirm.kind})}>{confirm.kind==="start"?"确认执行":"确认取消"}</button>
        </>:<>
          {selected&&run.state==="running"&&<button className="ui-btn" onClick={()=>save({kind:"pause"})}>暂停</button>}
          {selected&&(run.state==="running"||run.state==="paused")&&<button className="ui-btn" onClick={()=>setConfirm({kind:"cancel",revision})}>取消</button>}
          {run?.state!=="running"&&canRun&&<button className="ui-btn primary" onClick={()=>setConfirm({kind:"start",revision})}>{selected&&run.state==="paused"?"继续":"开始"}</button>}
        </>)}
      </fieldset>}
      {!maintenance&&<div className="task-filter">
        <select className="ui-input" aria-label="任务分组" disabled={locked} value={filter} onChange={event=>{setGroup(event.target.value);setExpanded(undefined);}}>
          <option value="">全部分组</option>{groups.map(name=><option key={name}>{name}</option>)}
        </select>
        {tab==="open"&&<button className="ui-btn primary" aria-label="新增需求" onClick={()=>setDraft({kind:"add",text:"",revision,group:filter||undefined})} disabled={locked||filter.includes("需用户明确授权")}><Icon slot="ui.plus" size={16}/></button>}
      </div>}
      {dialog&&<button className="ui-btn" onClick={close}>会话有待回答问题，返回查看</button>}
      {error&&<small role="alert" className="error">{error}</small>}
      {maintenance?<fieldset disabled={locked} className="task-rows">
        <div className="task-filter">
          <button className="ui-btn" onClick={()=>setMaintenance(false)}>返回清单</button>
          <button className="ui-btn" onClick={()=>send({type:"task-export",sessionFile,requestId:`export-${Date.now()}`})}><Icon slot="ui.doc" size={16}/>导出 Markdown</button>
          <button className="ui-btn" onClick={()=>save()}>导入项目清单</button>
        </div>
        {shown&&<details className="book-history"><summary>历史任务书 · {shown.id} v{shown.version}（仅供查看）</summary>
          <TaskBookView book={shown}/>
        </details>}
        {!!board.review?.length&&<details><summary>迁移待复核 · {board.review.length} 项</summary>{board.review.map(row=><p key={row.id}><b>{row.id}</b> · {row.reason}<br/><small>{row.status&&`旧文档：${row.status} · `}{row.original}</small></p>)}</details>}
      </fieldset>:<fieldset disabled={locked} className="task-rows" key={`${tab}:${filter}`}>
        {proposals?.map((goal,index)=><ProposalRow key={`proposal-${index}`} text={goal.goal}/>)}
        {renderRoots()}
      </fieldset>}
      {draft&&<TaskForm draft={draft} stale={!waiting&&draft.revision!==revision} waiting={waiting} save={save} cancel={()=>{setDraft(undefined);setError(undefined);}}/>}
      </>}
    </section>
    {appError&&<p role="alert" className="error task-app-error">{appError}</p>}
    {versions&&<div className="task-app-frame" role="dialog" aria-label="历史版本">
      <header className="task-app-head"><strong>历史版本 · {versions.taskId}</strong>
        <button className="icon-btn" aria-label="关闭历史版本" onClick={()=>setVersions(undefined)}><Icon slot="ui.x" size={16}/></button>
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
    </div>}
    {appFrame&&<div className="task-app-frame" role="dialog" aria-label="任务应用">
      <header className="task-app-head"><strong>任务应用</strong>
        <button className="icon-btn" aria-label="关闭应用" onClick={()=>setAppFrame(undefined)}><Icon slot="ui.x" size={16}/></button>
      </header>
      {/* 沙箱只给脚本，不给同源：页面拿不到会话、存储或 token。 */}
      <iframe className="task-app-view" title="任务应用" src={appFrame.url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>
    </div>}
  </div>;
}
