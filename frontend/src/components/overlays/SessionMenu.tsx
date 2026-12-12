import {useEffect,useRef} from "react";
import {closeSession,navigate,newSession,refreshSession,send} from "../../store/runtime";
import {useChatStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {ThemeGrid} from "./ThemeGrid";

// 「⋯」菜单：顶栏下方右侧下拉，从右上角滑下来的小面板。
// 不用居中弹窗 + 遮罩——这里全是轻量操作，聊天区应该一直可读。
export function SessionMenu({close,rename}:{close:()=>void;rename?:()=>void}){
  const session=useChatStore(s=>s.session),plan=useChatStore(s=>s.plan);
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape"&&!event.defaultPrevented)close();};
    const onDown=(event:PointerEvent)=>{
      const target=event.target;
      if(target instanceof Node&&!panel.current?.contains(target))close();
    };
    document.addEventListener("keydown",onKey);
    document.addEventListener("pointerdown",onDown);
    return()=>{document.removeEventListener("keydown",onKey);document.removeEventListener("pointerdown",onDown);};
  },[close]);
  return <div className="menu-pop" id="menu-pop" role="dialog" aria-label="会话选项" ref={panel}>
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
  </div>;
}