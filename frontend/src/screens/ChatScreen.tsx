import {Fragment,useEffect,useState,type FormEvent} from "react";
import {navigate,send} from "../store/runtime";
import {useChatStore,useNavigationStore,useOverlayStore} from "../store/stores";
import {QuestionBar,SessionInbox} from "../components/inbox/SessionInbox";
import {TerminalPanel} from "../components/terminal/TerminalPanel";
import {Appearance,NavToggle} from "../components/navigation/AppChrome";
import {ChatFlow} from "../components/chat/ChatFlow";
import {TaskModeBar} from "../components/chat/TaskModeBar";
import {Composer} from "../components/composer/Composer";
import {PendingDialog} from "../components/pending/PendingDialog";
import {TaskPanel} from "../components/tasks/TaskPanel";
import {SessionMenu} from "../components/menus/SessionMenu";
import {Icon} from "../components/common/Icon";
import {IconButton} from "../components/common/IconButton";
import {PageHeader} from "../components/layout/PageHeader";

export function ChatScreen({sessionFile}:{sessionFile:string}){
  const session=useChatStore(s=>s.session);
  const board=useChatStore(s=>s.board);
  const reviewCount=useNavigationStore(s=>s.statuses[sessionFile]?.pending?.reviews??0);
  const pendingExecution=useChatStore(s=>s.pendingExecution);
  const reviewPending=reviewCount>0||pendingExecution;
  const [panel,setPanel]=useState<"inbox"|"tasks"|"terminal"|undefined>(()=>useOverlayStore.getState().terminalId?"terminal":undefined);
  const closePanel=()=>setPanel(undefined);
  // Cards and the inbox can ask for the requirement tree without owning the panel state.
  const request=useOverlayStore(s=>s.panelRequest);
  useEffect(()=>{/* The request is consumed once: an old click must not reopen the panel after a remount. */
    if(request){setPanel(request.panel);useOverlayStore.setState({panelRequest:undefined});}
  },[request]);
  // Render from the request directly so the panel appears in the same commit as the click; the effect only clears it.
  const openPanel=panel??request?.panel;
  const [menu,setMenu]=useState(false),[title,setTitle]=useState<string>();
  const rename=(event:FormEvent)=>{event.preventDefault();if(title?.trim())send({type:"rename",name:title.trim()});setTitle(undefined);};
  const ctx=session?.contextUsage, usage=ctx?.percent;
  // 上下文窗口总量：宽度够时一起显示，让"29%"有个可比的基数
  const window=ctx?.contextWindow, total=typeof window==="number"?window>=1000?`${Math.round(window/1000)}k`:String(window):undefined;
  return <section className="screen-chat" id="screen-chat">
    <PageHeader className="chat-top" mainClassName="chat-top-main"
      left={<Fragment><NavToggle/><IconButton aria-label="返回主页" onClick={()=>navigate({screen:"home"})}><Icon slot="ui.arrowLeft"/></IconButton></Fragment>}
      main={<Fragment>{title===undefined?<div id="chat-title" className="chat-title" title={session?.sessionTitle} onDoubleClick={()=>setTitle(session?.sessionTitle??"")}>{session?.sessionTitle??"新会话"}</div>:<form onSubmit={rename}><input className="title-edit" autoFocus aria-label="会话名称" value={title} onChange={event=>setTitle(event.target.value)} onKeyDown={event=>{if(event.key==="Escape")setTitle(undefined);}} onBlur={()=>setTitle(undefined)}/></form>}
      {typeof usage==="number"&&<IconButton id="ctx-chip" className={`ctx-chip ${usage>=90?" danger":usage>=75?" warn":""}`} title={`点击压缩上下文${total?` · 上限 ${total}`:""}`} aria-label={`上下文占用 ${Math.round(usage)}%${total?`，上限 ${total}`:""}`} onClick={()=>send({type:"compact"})}>
        <span className="ctx-bar"><span className="ctx-fill" style={{width:`${Math.max(0,Math.min(100,usage))}%`}}/></span><span className="ctx-label">{Math.round(usage)}%</span>{total&&<span className="ctx-total">/ {total}</span>}
      </IconButton>}</Fragment>}
      right={<Fragment><IconButton id="chat-menu" aria-label="会话选项" aria-expanded={menu} data-menu-anchor onClick={()=>setMenu(open=>!open)}><Icon slot="ui.moreV"/></IconButton><Appearance/></Fragment>}
    />
    {/* key 让会话切换重建 ChatFlow：贴底状态、分页游标、滚动位置全部从干净状态开始 */}
    <ChatFlow key={sessionFile} sessionFile={sessionFile}/>
    {board&&<TaskModeBar board={board} sessionFile={sessionFile} reviewPending={reviewPending} open={()=>setPanel("tasks")}/>}
    <QuestionBar open={()=>setPanel("inbox")}/><PendingDialog/><Composer sessionFile={sessionFile}/>
    {menu&&<SessionMenu close={()=>setMenu(false)} rename={()=>setTitle(session?.sessionTitle??"")} tasks={board?()=>setPanel("tasks"):undefined} inbox={()=>setPanel("inbox")} prompts={()=>navigate({screen:"prompts"})} skills={()=>navigate({screen:"skills"})} requests={()=>navigate({screen:"requests"})}/>}
    {openPanel==="inbox"&&<SessionInbox sessionFile={sessionFile} close={closePanel} tasks={()=>setPanel("tasks")} terminal={id=>{
      useOverlayStore.setState({terminalId:id,terminalText:""});setPanel("terminal");
    }}/>}
    {openPanel==="terminal"&&<TerminalPanel close={()=>{closePanel();useOverlayStore.setState({terminalId:undefined,terminalText:""});}}/>}
    {openPanel==="tasks"&&board&&<TaskPanel board={board} sessionFile={sessionFile} close={closePanel}/>}
  </section>;
}
