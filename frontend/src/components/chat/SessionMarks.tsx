// One session row's status marks: run phase (three states) and how much is waiting on the user.
// Both slots are always rendered so a flip never changes the row's height or shifts its text.
import {useState} from "react";
import type {SessionPending,SessionPhase} from "../../domain/protocol";
import {StatusBadge,StatusDot,type StatusTone} from "../common/Status";

export function PendingDetails({pending}:{pending?:SessionPending}){
  const [open,setOpen]=useState(false);
  const count=waiting(pending);
  if(!pending||!count)return null;
  const groups=[['待回答',pending.questions],['待确认',pending.dialogs],['待审任务书',pending.reviews??0],['任务阻塞',pending.blocked],['排队消息',pending.queue]] as const;
  return <>
    <button type="button" className="pending-toggle" aria-expanded={open} aria-label={`待处理 ${count} 项`} onClick={()=>setOpen(!open)}>
      <span className="row-pending">{count>99?'99+':count}</span>
    </button>
    {open&&<div className="pending-counts">{groups.filter(([,n])=>n>0).map(([label,n])=><span key={label}>{label} <b>{n}</b></span>)}</div>}
  </>;
}

const PHASE_LABEL:Record<SessionPhase,string>={running:"正在运行",ended:"已结束",interrupted:"异常中断"};
const PHASE_TEXT:Record<SessionPhase,string>={running:"运行中",ended:"已结束",interrupted:"中断"};
const PHASE_TONE:Record<SessionPhase,StatusTone>={running:"ok",ended:"muted",interrupted:"err"};

function waiting(pending?:SessionPending):number{
  if(!pending)return 0;
  return pending.questions+pending.dialogs+pending.queue+pending.blocked+(pending.reviews??0);
}

/** Counts only say how many things wait on the user; the labels stay short so rows never grow. */
export function SessionMarks({phase,pending,hideBadge=false}:{phase:SessionPhase;pending?:SessionPending;hideBadge?:boolean}){
  const count=waiting(pending);
  return <span className="row-marks">
    <StatusDot tone={PHASE_TONE[phase]} pulse={phase==="running"} label={PHASE_LABEL[phase]}/>
    {!hideBadge&&count>0&&<StatusBadge tone="warn" className="row-pending" label={`待处理 ${count} 项`}>{count>99?"99+":count}</StatusBadge>}
    <StatusBadge tone={PHASE_TONE[phase]} className={`row-phase ${phase}`} label={PHASE_LABEL[phase]} role="status">{PHASE_TEXT[phase]}</StatusBadge>
  </span>;
}