// 任务行：左侧状态条 + 满宽标题，展开后用语义分区看概述、步骤、验收、依赖、证据与变更记录。
// 状态切换与低频操作仍收在 ⋮ 菜单里；行内 ⋮ 与菜单收进底座卡片的元信息行（Popover 收口在后续任务）。
import {useEffect, useRef} from "react";
import {Icon} from "../common/Icon";
import {ExpandableCardRow, type CardBadge, type CardTone} from "../common/ExpandableCardRow";
import {SectionBox, SectionChangeLog} from "../common/SectionBox";
import {api} from "../../store/runtime";
import {labels as statusLabels, type Task, type TaskBoard, type TaskChange} from "../../domain/taskBoard";

const statuses=["pending","active","blocked","done"] as const;
const toneOf=(status:Task["status"]):CardTone=>status==="done"?"ok":status==="blocked"?"err":status==="active"?"active":"muted";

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
  const badges:CardBadge[]=[
    {key:"steps",icon:<Icon slot="ui.checklist" size={14}/>,count:children.length,label:"步骤"},
    {key:"dep",icon:<Icon slot="ui.ports" size={14}/>,count:item.depends?.length??0,label:"依赖"},
    {key:"acc",icon:<Icon slot="ui.toolOk" size={14}/>,count:item.acceptance?.length??0,label:"验收"},
    {key:"proof",icon:<Icon slot="ui.attach" size={14}/>,count:evidence.length,label:"证据"},
  ];
  const menuRef=useRef<HTMLDivElement>(null);
  // 菜单开着时点别处收起：跳过触发按钮（data-menu-anchor），由它自己 toggle。
  useEffect(()=>{
    if(!menuOpen) return;
    const away=(event:PointerEvent)=>{
      const target=event.target as Node;
      if(menuRef.current?.contains(target)) return;
      if(target instanceof Element && target.closest("[data-menu-anchor]")) return;
      onMenu(false);
    };
    document.addEventListener("pointerdown",away);
    return ()=>document.removeEventListener("pointerdown",away);
  },[menuOpen,onMenu]);
  const overview=item.outcome||item.result||item.next;
  const doneSteps=children.filter(child=>child.status==="done").length;
  const menu=menuOpen?<div className="task-row-menu" ref={menuRef} role="menu" aria-label={`${id} 操作`}>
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
  </div>:null;
  return <ExpandableCardRow tone={toneOf(status)} id={id} title={text} badges={badges}
    statusAriaLabel={`${id} 状态：${statusLabels[status]}，点按切换`} onStatusClick={()=>mark(nextStatus(status) as Task["status"])}
    expanded={expanded} onToggle={toggle} menu={menu} menuOpen={menuOpen} onMenuToggle={()=>onMenu(!menuOpen)}
    menuLabel="更多操作">
    {overview&&<SectionBox kind="overview">
      {item.outcome&&<p>{item.outcome}</p>}
      {item.result&&<p>{item.result}</p>}
      {item.next&&<p>{item.next}</p>}
    </SectionBox>}
    {item.app&&<div className="task-app-entry">
      <button type="button" className="ui-btn" onClick={()=>openApp(id)}><Icon slot="ui.doc" size={14}/>打开应用</button>
      <small className="muted">哈希 {item.app.hash} · {Math.round(item.app.size/1024)}KB</small>
      <button type="button" className="ui-btn" onClick={()=>openVersions(id)}>历史版本</button>
    </div>}
    {children.length>0&&<SectionBox kind="steps" progress={{done:doneSteps,total:children.length}}
      items={children.map(child=>({key:child.id,text:child.text,detail:child.result,tone:toneOf(child.status)}))}/>}
    {!!item.acceptance?.length&&<SectionBox kind="acceptance" items={item.acceptance.map((criterion,index)=>{
      const check=item.checks?.[index];
      return {key:`acc-${index}`,text:criterion,detail:check?.result,passed:check?.passed};
    })}/>}
    {!!item.depends?.length&&<p className="task-depends"><Icon slot="ui.ports" size={14}/>{" "}{item.depends.map(dep=>rows.find(row=>row.id===dep)?.text??dep).join("、")}</p>}
    {evidence.map(row=>{
      const proof=row.proof;
      const href=/^https?:\/\//.test(proof)?proof:api.fileUrl(proof,sessionFile);
      return <a key={row.id} className="task-proof" href={href} target="_blank" rel="noreferrer"><Icon slot="ui.attach" size={14}/>{" "}{proof.split("/").at(-1)}</a>;
    })}
    {history?.length?<SectionChangeLog count={history.length}>
      {history.map((event,i)=><p key={i}><small>{new Date(event.at).toLocaleString()}</small> {event.summary}</p>)}
    </SectionChangeLog>:null}
  </ExpandableCardRow>;
}
