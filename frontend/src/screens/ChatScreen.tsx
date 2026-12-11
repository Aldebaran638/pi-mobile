import {useState,type FormEvent} from "react";
import {navigate,send} from "../store/runtime";
import {useChatStore} from "../store/stores";
import {Appearance,NavToggle} from "../components/layout/AppShell";
import {ChatFlow} from "../components/chat/ChatFlow";
import {Composer} from "../components/composer/Composer";
import {PendingDialog} from "../components/overlays/PendingDialog";
import {SessionMenu} from "../components/overlays/SessionMenu";
import {Icon} from "../components/common/Icon";

export function ChatScreen({sessionFile}:{sessionFile:string}){
  const session=useChatStore(s=>s.session);
  const [menu,setMenu]=useState(false),[title,setTitle]=useState<string>();
  const rename=(event:FormEvent)=>{event.preventDefault();if(title?.trim())send({type:"rename",name:title.trim()});setTitle(undefined);};
  const usage=session?.contextUsage?.percent;
  return <section className="screen-chat" id="screen-chat">
    <header className="topbar chat-top">
      <NavToggle/><button className="icon-btn" aria-label="返回主页" onClick={()=>navigate({screen:"home"})}><Icon slot="ui.arrowLeft"/></button>
      <div className="chat-top-main">{title===undefined?<div id="chat-title" className="chat-title" title={session?.sessionTitle} onDoubleClick={()=>setTitle(session?.sessionTitle??"")}>{session?.sessionTitle??"新会话"}</div>:<form onSubmit={rename}><input className="ui-input title-edit" autoFocus aria-label="会话名称" value={title} onChange={event=>setTitle(event.target.value)} onKeyDown={event=>{if(event.key==="Escape")setTitle(undefined);}} onBlur={()=>setTitle(undefined)}/></form>}
      {typeof usage==="number"&&<button id="ctx-chip" className={`ctx-chip icon-btn${usage>=90?" danger":usage>=75?" warn":""}`} title="点击压缩上下文" aria-label={`上下文占用 ${Math.round(usage)}%`} onClick={()=>send({type:"compact"})}>
        <span className="ctx-bar"><span className="ctx-fill" style={{width:`${Math.max(0,Math.min(100,usage))}%`}}/></span><span className="ctx-label">{Math.round(usage)}%</span>
      </button>}</div>
      <span className="spacer"/><button className="icon-btn" id="chat-menu" aria-label="会话选项" onClick={()=>setMenu(true)}><Icon slot="ui.moreV"/></button><Appearance/>
    </header>
    {/* key 让会话切换重建 ChatFlow：贴底状态、分页游标、滚动位置全部从干净状态开始 */}
    <ChatFlow key={sessionFile} sessionFile={sessionFile}/><PendingDialog/><Composer sessionFile={sessionFile}/>
    {menu&&<SessionMenu close={()=>setMenu(false)} rename={()=>setTitle(session?.sessionTitle??"")}/>}
  </section>;
}
