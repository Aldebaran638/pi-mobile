// Persistent task-mode status above the composer: an icon, the remaining count of this run, and an off switch.
import type {TaskBoard} from "../../domain/taskBoard";
import {send} from "../../store/runtime";
import {Icon} from "../common/Icon";

export function TaskModeBar({board,sessionFile,open}:{board:TaskBoard;sessionFile:string;open:()=>void}){
  if(board.mode!=="on")return null;
  const run=board.run;
  const rows=board.project;
  let scopeRows=rows;
  if(run?.scope?.length){
    const allowed=new Set(run.scope);
    const parents=new Map(rows.map(row=>[row.id,row.parent]));
    scopeRows=rows.filter(row=>{
      for(let id:string|undefined=row.id;id;id=parents.get(id))if(allowed.has(id))return true;
      return false;
    });
  }
  const left=scopeRows.filter(row=>row.status==="pending"||row.status==="active").length;
  const state=run?.state;
  const counting=state==="running"||state==="paused";
  return <div className="task-mode-bar" data-state={state??"idle"}>
    <button type="button" className="tmb-main" onClick={open} aria-label={counting?`任务模式 剩余 ${left}`:"任务模式"}>
      <Icon slot="ui.loop" size={16}/>
      {counting&&<b className="tmb-count">{left}</b>}
    </button>
    <button type="button" className="tmb-off" onClick={()=>send({type:"task-mode",sessionFile,enabled:false})} aria-label="关闭任务模式"><Icon slot="ui.power" size={16}/></button>
  </div>;
}
