import {useEffect} from "react";
import {closeSession,navigate,newSession,refreshSession,send} from "../../store/runtime";
import {useChatStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {ThemeGrid} from "./ThemeGrid";

export function SessionMenu({close,rename}:{close:()=>void;rename?:()=>void}){
  const session=useChatStore(s=>s.session),plan=useChatStore(s=>s.plan);
  useEffect(()=>{
    const onKey=(ev:KeyboardEvent)=>{if(ev.key==="Escape"&&!ev.defaultPrevented)close();};document.addEventListener("keydown",onKey);return()=>document.removeEventListener("keydown",onKey);
  },[close]);
  return <div className="overlay" id="menu-overlay" onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <section className="menu-panel" role="dialog" aria-modal="true" aria-label="会话选项">
      <header className="modal-header"><strong>会话选项</strong><span className="spacer"/><button className="icon-btn" aria-label="关闭菜单" onClick={close}><Icon slot="ui.x"/></button></header>
      <ThemeGrid/>
      <div className="menu-actions"><button className="ui-btn" onClick={()=>{navigate({screen:"settings"});close();}}>设置与快捷键</button></div>
      {session&&<div className="menu-actions">
        {rename&&<button className="ui-btn" onClick={()=>{close();rename();}}>重命名会话</button>}
        <button className="ui-btn" onClick={()=>{send({type:"plan-mode"});close();}}>{plan?"关闭计划模式":"计划模式（只读）"}</button>
        {plan&&<button className="ui-btn" onClick={()=>{send({type:"plan-review"});close();}}>审阅计划</button>}
        <button className="ui-btn" onClick={()=>{refreshSession();close();}}>刷新会话</button>
        <button className="ui-btn" onClick={()=>{send({type:"compact"});close();}}>压缩上下文</button>
        <button className="ui-btn" onClick={()=>{if(session.cwd)newSession(session.cwd);close();}}>新会话（同目录）</button>
        <button className="ui-btn danger" onClick={()=>{closeSession();close();}}>关闭会话</button>
      </div>}
    </section>
  </div>;
}
