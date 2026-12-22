// 任务行：状态点、名称、计数图标与展开后的详情。拆出来是为了让 TaskPanel 保持在 300 行以内。
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {api} from "../../store/runtime";
import type {Task,TaskBoard,TaskChange} from "../../domain/taskBoard";

const statuses=["pending","active","blocked","done"] as const;

export type OpenTaskApp = (taskId: string) => void;
export type OpenTaskVersions = (taskId: string) => void;

function nextStatus(status:Task["status"]):Task["status"]{
  return status==="pending"?"active":status==="active"?"done":status==="blocked"?"pending":"pending";
}

export function TaskRow({sessionFile,item,children,rows,history,expanded,toggle,change,edit,add,openApp,openVersions}:{sessionFile:string;children:Task[];rows:Task[];history:TaskBoard["history"];add:()=>void;item:Task;expanded:boolean;toggle:()=>void;change:(action:TaskChange)=>void;edit:(kind:"rename"|"delete"|"split")=>void;openApp:(taskId:string)=>void;openVersions:(taskId:string)=>void}){
  const {id,text,status}=item;
  const locked=item.group.includes("需用户明确授权");
  const mark=(value:Task["status"])=>change({kind:"status",id,status:value});
  // 上移/下移按自己在整张表里的位置判断，不靠外层传名次。
  const index=rows.findIndex(row=>row.id===id);
  const first=index<=0, last=index===rows.length-1;
  const evidence=[item,...children].filter(row=>row.proof).map(row=>({id:row.id,proof:row.proof??""}));
  for(const [index,check] of (item.checks??[]).entries()) if(check.proof) evidence.push({id:`${id}-check-${index}`,proof:check.proof});
  return <div className="task-row" data-state={status}>
    <div className="task-line">
      <button type="button" className="task-dot" data-state={status} aria-label={`${id} 状态`} title={status} onClick={()=>mark(nextStatus(status) as Task["status"])}/>
      <button className="task-detail" type="button" aria-expanded={expanded} onClick={toggle}>
        <span className="task-description">{text}</span>
      </button>
      <span className="task-chips-sum">
        {children.length>0&&<span className="chip" data-kind="steps" aria-label={`步骤 ${children.length}`}><Icon slot="ui.checklist" size={14}/><b>{children.length}</b></span>}
        {!!item.depends?.length&&<span className="chip" data-kind="dep" aria-label={`依赖 ${item.depends.length}`}><Icon slot="ui.ports" size={14}/><b>{item.depends.length}</b></span>}
        {!!item.acceptance?.length&&<span className="chip" data-kind="acc" aria-label={`验收 ${item.acceptance.length}`}><Icon slot="ui.toolOk" size={14}/><b>{item.acceptance.length}</b></span>}
        {evidence.length>0&&<span className="chip" data-kind="proof" aria-label={`证据 ${evidence.length}`}><Icon slot="ui.attach" size={14}/><b>{evidence.length}</b></span>}
      </span>
      <IconButton type="button"  aria-label={`展开 ${id}`} aria-expanded={expanded} onClick={toggle}><Icon slot="ui.arrowDown" size={16}/></IconButton>
    </div>
    {/* 展开用 0fr/1fr 过渡，不用条件渲染硬切；内容常驻，收起时高度为 0。 */}
    {/* 收起时不挂详情：一屏上百行、每行详情都常驻就是 20 万字符，手机上滚动会发润。
        首次展开后才挂上，之后常驻，所以收起动画照旧。 */}
    <div className={`task-collapse${expanded?" open":""}`} aria-hidden={!expanded}><div className="task-collapse-inner">{expanded&&<div className="task-controls">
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
      </details></div>}</div></div>
  </div>;
}
