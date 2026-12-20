import {useState} from "react";
import type {TaskBoard,Task} from "../../domain/taskBoard";
import {api} from "../../store/runtime";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";

type Plan=NonNullable<TaskBoard["plan"]>;

export function planChanges(plan:Plan,rows:Task[]=[]){
  const base=plan.baseline??[];
  const labels=new Map(rows.map(row=>[row.id,row.text]));
  for(const goal of plan.requirements)if(goal.key)labels.set(goal.key,goal.goal);
  const name=(id:string)=>labels.get(id)??id;
  const used=new Set<number>();
  const changes:string[]=[];
  plan.requirements.forEach((goal,index)=>{
    const previous=base.findIndex((old,i)=>!used.has(i)&&(goal.id?old.id===goal.id:!old.id&&old.goal===goal.goal));
    const old=base[previous];
    if(!old){changes.push(`新增：${goal.goal}`);return;}
    used.add(previous);
    if(previous!==index)changes.push(`${goal.goal} · 顺序：${previous+1} → ${index+1}`);
    if(old.goal!==goal.goal)changes.push(`需求：${old.goal} → ${goal.goal}`);
    if(old.outcome!==goal.outcome)changes.push(`${goal.goal} · 预期结果：${old.outcome} → ${goal.outcome}`);
    for(const field of ["depends","steps","acceptance"] as const){
      const label={depends:"依赖",steps:"步骤",acceptance:"验收"}[field];
      const before=old[field]??[],after=goal[field]??[];
      if(field==="depends"&&(!old.depends)!==(!goal.depends))changes.push(`${goal.goal} · 依赖：${goal.depends?"指定依赖":"沿用原表"}`);
      const show=(value:string|undefined)=>value===undefined?"无":field==="depends"?name(value):value;
      for(let i=0;i<Math.max(before.length,after.length);i++){
        if(before[i]!==after[i])changes.push(`${goal.goal} · ${label} ${i+1}：${show(before[i])} → ${show(after[i])}`);
      }
    }
  });
  base.forEach((goal,i)=>{if(!used.has(i))changes.push(`移出草稿：${goal.goal}`);});
  return changes;
}

export function PlanGoals({plan,rows,sessionFile}:{plan:NonNullable<TaskBoard["plan"]>;rows:Task[];sessionFile:string}){
  const [open,setOpen]=useState<number>();
  const byId=new Map(rows.map(row=>[row.id,row]));
  const byKey=new Map(plan.requirements.filter(goal=>goal.key).map(goal=>[goal.key!,goal]));
  const dependencyName=(id:string)=>byId.get(id)?.text??byKey.get(id)?.goal??id;
  const changes=plan.baseline?planChanges(plan,rows):[];
  return <>
    {changes.length>0&&<details className="task-diff"><summary>与上一版相比 {changes.length} 处变化</summary>
      {changes.map((line,i)=><p key={i}>{line}</p>)}
    </details>}
    {plan.requirements.map((goal,index)=>{
      const existing=goal.id?byId.get(goal.id):undefined;
      const dependencies=goal.depends??existing?.depends??[];
      const evidence=existing?[existing,...rows.filter(row=>row.parent===existing.id)].filter(row=>row.proof):[];
      const expanded=open===index;
      return <div className="task-row" data-state="review" key={index}>
        <div className="task-line">
          <span className="task-dot" data-state="review"/>
          <button type="button" className="task-detail" aria-expanded={expanded} onClick={()=>setOpen(expanded?undefined:index)}>
            <span className="task-description">{goal.goal}</span>
            {goal.outcome&&<div className="task-description"><small>{goal.outcome}</small></div>}
          </button>
          <span className="task-chips">
            <span className="chip"><Icon slot="ui.checklist" size={14}/><b>{goal.steps.length}</b></span>
            {dependencies.length>0&&<span className="chip"><Icon slot="ui.ports" size={14}/><b>{dependencies.length}</b></span>}
            <span className="chip"><Icon slot="ui.toolOk" size={14}/><b>{goal.acceptance.length}</b></span>
            {evidence.length>0&&<span className="chip"><Icon slot="ui.attach" size={14}/><b>{evidence.length}</b></span>}
          </span>
          <IconButton type="button"  aria-label="展开" aria-expanded={expanded} onClick={()=>setOpen(expanded?undefined:index)}><Icon slot="ui.arrowDown" size={16}/></IconButton>
        </div>
        {expanded&&<div className="task-controls">
          <ol className="task-steps">{goal.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
          <ul className="task-accept">{goal.acceptance.map((check,i)=><li key={i}><Icon slot="ui.toolOk" size={14}/><span>{check}</span></li>)}</ul>
          {dependencies.length>0&&<p className="task-depends"><Icon slot="ui.ports" size={14}/>{" "}{dependencies.map(dependencyName).join("、")}</p>}
          {evidence.map(row=>{
            const proof=row.proof??"";
            const href=/^https?:\/\//.test(proof)?proof:api.fileUrl(proof,sessionFile);
            return <a key={row.id} className="task-proof" href={href} target="_blank" rel="noreferrer"><Icon slot="ui.attach" size={14}/>{" "}{proof.split("/").at(-1)}</a>;
          })}
        </div>}
      </div>;
    })}
  </>;
}
