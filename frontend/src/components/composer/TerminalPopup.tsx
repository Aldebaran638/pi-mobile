import {useEffect,useState} from "react";
import {send} from "../../store/runtime";
import {useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";

// 终端列表：和模型/思考强度同一个输入区弹层，不压暗背景。
// 选中某个终端后关闭弹层，由 TerminalPanel 以独立面板接管（那里是真正的操作区）。
export function TerminalPopup({closing,onSelect}:{closing?:boolean;onSelect:(id:string)=>void}){
  const terminals=useOverlayStore(s=>s.terminals);
  const [starting,setStarting]=useState(false);
  useEffect(()=>{send({type:"terminals"});},[]);
  // .ct-pop is overflow:hidden and leaves scrolling to .pop-body, like every other composer popup.
  // Without it a long terminal list was cut off with no way to scroll.
  return <div className={`ct-pop ct-pop-term${closing?" closing":""}`} id="term-pop" aria-label="后台终端列表">
    <div className="pop-body">
    {!terminals.length&&<p className="muted tm-empty">没有后台终端</p>}
    {terminals.map(item=><button type="button" className="popover-row term-row" key={item.id} onClick={()=>onSelect(item.id)}><i className={`row-dot ${item.commandState==="running"?"live":"idle"}`}/><span className="term-name">{item.name}</span><small>{item.state==="exited"?`退出 ${item.exitCode??""}`:item.commandState==="running"?"运行中":"空闲"}</small><Icon slot="ui.arrowRight" size={16}/></button>)}
    {starting?<form className="term-start" onSubmit={event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget);
      if(send({type:"terminal-start",name:String(data.get("name")??""),description:String(data.get("description")??""),command:String(data.get("command")??"")}))setStarting(false);
    }}><input aria-label="名称" name="name" className="ui-input" placeholder="名称" required/><input aria-label="说明" name="description" className="ui-input" placeholder="说明" required/><input aria-label="启动命令" name="command" className="ui-input" placeholder="启动命令" required/><button className="ui-btn primary" type="submit">启动</button></form>
    :<button className="ui-btn" onClick={()=>setStarting(true)}>新建后台终端</button>}
    </div>
  </div>;
}