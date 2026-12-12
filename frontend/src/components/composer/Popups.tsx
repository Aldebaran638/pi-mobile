import {useEffect,useState} from "react";
import type {Chat} from "../../domain/chatModel";
import type {PermissionMode} from "../../domain/protocol";
import {send} from "../../store/runtime";
import {Icon} from "../common/Icon";
import {ModelPicker} from "./ModelPicker";
export const permissionNames:Record<PermissionMode,string>={strict:"严格",ask:"询问",allow:"放行"};
export const ModelsPopup=ModelPicker;
export const permissionModes:PermissionMode[]=["strict","ask","allow"];
export function PermissionPopup({current,close,closing}:{current:PermissionMode;close:()=>void;closing?:boolean}){
  return <div className={`ct-pop ct-pop-perm${closing?" closing":""}`} id="perm-pop">{permissionModes.map(mode=><button type="button" className="popover-row" aria-pressed={mode===current} onClick={()=>{send({type:"permission-mode",mode});close();}} key={mode}><Icon slot={`permModes.${mode}`}/>{permissionNames[mode]}</button>)}</div>;
}
export function QueueDock({queue}:{queue:Chat["queue"]}){
  const [open,setOpen]=useState(false);
  const count=queue.steering.length+queue.followUp.length;
  useEffect(()=>{
    const collapse=(event:Event)=>{if(!(event.target instanceof Element)||!event.target.closest(".queue-dock"))setOpen(false);};
    document.addEventListener("pointerdown",collapse);document.addEventListener("scroll",collapse,true);
    return()=>{document.removeEventListener("pointerdown",collapse);document.removeEventListener("scroll",collapse,true);};
  },[]);
  if(!count)return null;
  return <div id="queue-dock" className="queue-dock"><button id="queue-pill" className="queue-pill" aria-controls="queue-pop" aria-expanded={open} onClick={()=>setOpen(!open)}><Icon slot={queue.steering.length?"steer":"queue"} size={15}/>{count} 条排队 · {(queue.steering[0]??queue.followUp[0]??"").slice(0,32)}</button>
    <div id="queue-pop" className="queue-pop" hidden={!open}>{queue.steering.map((x,i)=><p key={`s${i}`}><Icon slot="steer" size={15}/>{x}</p>)}{queue.followUp.map((x,i)=><p key={`q${i}`}><Icon slot="queue" size={15}/>{x}</p>)}</div>
  </div>;
}
