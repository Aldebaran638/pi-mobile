// 任务行：状态点、名称、计数图标与展开后的详情。拆出来是为了让 TaskPanel 保持在 300 行以内。
// 状态切换与上移/拆分/删除这类低频操作收进 ⋮ 菜单，不再在展开区平铺一排按钮。
import {useEffect, useRef} from "react";
import {Icon} from "../common/Icon";
import {CollapsePanel} from "../common/Collapse";
import {IconButton} from "../../components/common/IconButton";
import {api} from "../../store/runtime";
import {labels as statusLabels, type Task, type TaskBoard, type TaskChange} from "../../domain/taskBoard";

const statuses=["pending","active","blocked","done"] as const;

export type OpenTaskApp = (taskId: string) => void;
export type OpenTaskVersions = (taskId: string) => void;

function nextStatus(status:Task["status"]):Task["status"]{
  return status==="pending"?"active":status==="active"?"done":status==="blocked"?"pending":"pending";
}

export function TaskRow({sessionFile,item,children,rows,history,expanded,toggle,change,edit,add,openApp,openVersions,menuOpen,onMenu,onDeps}:{
  sessionFile:string;children:Task[];rows:Task[];history:TaskBoard["history"];item:Task;expanded:boolean;
  toggle:()=>void;change:(action:TaskChange)=>void;edit:(kind:"rename"|"delete"|"split")=>void;add:()=>void;
  openApp:(taskId:string)=>void;openVersions:(taskId:string)=>void;
  menuOpen:boolean;onMenu:(open:boolean)=>void;onDeps:()=>void;
}){
  const {id,text,status}=item;
  const locked=item.group.includes("需用户明确授权");
  const mark=(value:Task["status"])=>change({kind:"status",id,status:value});
  // 上移/下移按自己在整张表里的位置判断，不靠外层传名次。
  const index=rows.findIndex(row=>row.id===id);
  const first=index<=0, last=index===rows.length-1;
  const evidence=[item,...children].filter(row=>row.proof).map(row=>({id:row.id,proof:row.proof??""}));
  for(const [index,check] of (item.checks??[]).entries()) if(check.proof) evidence.push({id:`${id}-check-${index}`,proof:check.proof});
  const menuRef=useRef<HTMLDivElement>(null);
  const buttonRef=useRef<HTMLButtonElement>(null);
  // 菜单开着时点别处收起：菜单不靠父层知道点了哪里。
  useEffect(()=>{
    if(!menuOpen) return;
    const away=(event:PointerEvent)=>{
      const target=event.target as Node;
      if(menuRef.current?.contains(target)||buttonRef.current?.contains(target)) return;
      onMenu(false);
    };
    document.addEventListener("pointerdown",away);
    return ()=>document.removeEventListener("pointerdown",away);
  },[menuOpen,onMenu]);
  return <div className="task-row" data-state={status}>
    <div className="task-line">
      <button type="button" className="task-dot" data-state={status} aria-label={`${id} 状态`} title={statusLabels[status]} onClick={()=>mark(nextStatus(status) as Task["status"])}/>
      <button className="task-detail" type="button" aria-expanded={expanded} onClick={toggle}>
        <span className="task-description">{text}</span>
      </button>
      <span className="task-chips-sum">
        {children.length>0&&<span className="chip" data-kind="steps" aria-label={`步骤 ${children.length}`}><Icon slot="ui.checklist" size={14}/><b>{children.length}</b></span>}
        {!!item.depends?.length&&<span className="chip" data-kind="dep" aria-label={`依赖 ${item.depends.length}`}><Icon slot="ui.ports" size={14}/><b>{item.depends.length}</b></span>}
        {!!item.acceptance?.length&&<span className="chip" data-kind="acc" aria-label={`验收 ${item.acceptance.length}`}><Icon slot="ui.toolOk" size={14}/><b>{item.acceptance.length}</b></span>}
        {evidence.length>0&&<span className="chip" data-kind="proof" aria-label={`证据 ${evidence.length}`}><Icon slot="ui.attach" size={14}/><b>{evidence.length}</b></span>}
      </span>
      <IconButton ref={buttonRef} type="button" className="task-ops-toggle" aria-label={`更多操作 ${id}`} aria-haspopup="menu" aria-expanded={menuOpen} onClick={()=>onMenu(!menuOpen)}><Icon slot="ui.moreV" size={16}/></IconButton>
      <IconButton type="button"  aria-label={`展开 ${id}`} aria-expanded={expanded} onClick={toggle}><Icon slot="ui.arrowDown" size={16}/></IconButton>
      {menuOpen&&<div className="task-row-menu" ref={menuRef} role="menu" aria-label={`${id} 操作`}>
        <p className="task-menu-label" aria-hidden="true">状态</p>
        {statuses.map(value=><button key={value} type="button" role="menuitemradio" aria-checked={status===value} onClick={()=>{mark(value);onMenu(false);}}>
          <span className="task-dot" data-state={value} aria-hidden="true"/>{statusLabels[value]}
        </button>)}
        {locked?null:<>
          <div className="task-menu-sep"/>
          <button type="button" role="menuitem" disabled={first} onClick={()=>{onMenu(false);change({kind:"move",id,direction:"up"});}}>上移</button>
          <button type="button" role="menuitem" disabled={last} onClick={()=>{onMenu(false);change({kind:"move",id,direction:"down"});}}>下移</button>
          <button type="button" role="menuitem" onClick={()=>{onMenu(false);edit("rename");}}>改名</button>
          <button type="button" role="menuitem" onClick={()=>{onMenu(false);add();}}>加子项</button>
          <button type="button" role="menuitem" onClick={()=>{onMenu(false);edit("split");}}>拆分</button>
          <button type="button" role="menuitem" onClick={()=>{onMenu(false);onDeps();}}>依赖…</button>
          <button type="button" role="menuitem" className="danger" onClick={()=>{onMenu(false);edit("delete");}}>删除</button>
        </>}
      </div>}
    </div>
    {/* 详情走统一 CollapsePanel（0fr/1fr）；lazy 让收起行不挂内容，一屏上百行不会堆出 20 万字符。
        首次展开后才挂上，之后常驻，所以收起动画照旧。 */}
    <CollapsePanel open={expanded} lazy><div className="task-controls">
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
      {item.result&&<p>{item.result}</p>}
      {item.next&&<p>{item.next}</p>}
      {history?.length?<details className="task-edit"><summary>变更记录 · {history.length}</summary>
        {history.map((event,i)=><p key={i}><small>{new Date(event.at).toLocaleString()}</small> {event.summary}</p>)}
      </details>:null}
    </div></CollapsePanel>
  </div>;
}
