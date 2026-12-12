import {useLayoutEffect,useRef} from "react";
import {useStickToBottom} from "../../hooks/useStickToBottom";
import {useStickyHead} from "../../hooks/useStickyHead";
import {useHistoryPaging} from "../../hooks/useHistoryPaging";
import {useBackdropParallax} from "../../hooks/useBackdropParallax";
import {useChatStore} from "../../store/stores";
import {usePiMotion} from "../../theme/piMotion";
import {Icon} from "../common/Icon";
import {MessageList} from "./MessageList";
import "./chat.css";

export function ChatFlow({sessionFile}:{sessionFile:string}){
  const chat=useChatStore(s=>s.chat), bash=useChatStore(s=>s.bashRunning), sent=useChatStore(s=>s.sent);
  const scroll=useStickToBottom();
  const sticky=useStickyHead(scroll.scroller,scroll.inner,scroll.jumpTo);
  const page=useHistoryPaging(sessionFile,scroll.scroller,scroll.preserve,scroll.isStuck);
  // 背景槽位：基础态 display:none 不渲染，主题插件激活它并用视差变量驱动图层。
  const backdrop=useRef<HTMLDivElement>(null);
  useBackdropParallax(scroll.scroller,backdrop);
  const last=chat.items.at(-1), part=last?.kind==="assistant"?last.parts.at(-1):undefined;
  const phase=bash||last?.kind==="tool"&&last.status==="running"||chat.streaming&&part?.type==="toolCall"?"tool":chat.streaming?(part?.type==="thinking"?"thinking":part?.type==="text"?"generating":"waiting"):"idle";
  const mark=useRef<HTMLButtonElement>(null);
  usePiMotion(mark,phase==="idle"?"space":phase==="tool"||phase==="thinking"?phase:"loading");
  // 贴底时交给 ResizeObserver 逐帧跟随（新消息从 0 行长出来，π 不动）；
  // 只有用户已经脱钉才缓动回底，避免和展开动画抢滚动条。
  useLayoutEffect(()=>{if(!scroll.isStuck)scroll.smoothJump();},[sent]);
  const {smoothJump}=scroll;
  return <div className="chat-area">
    <div className="theme-backdrop" aria-hidden="true" ref={backdrop}>
      <span className="theme-bg-base"/><span className="theme-bg-far"/><span className="theme-bg-near"/><span className="theme-bg-grain"/><span className="theme-bg-vignette"/>
    </div>
    <div className="messages" id="chat-messages" aria-label="对话内容" tabIndex={0} ref={scroll.scroller}>
      <div className="message-content read-width" ref={scroll.inner}>
        <div ref={page.sentinel}/>
        {page.canLoad&&<details id="history-load-more" onToggle={event=>{if(event.currentTarget.open&&!page.error)void page.load();}}><summary>加载更早的消息</summary>
          <div role="status">{page.error?<button className="expand-btn" onClick={()=>void page.load()}>{page.error} · 重试</button>:page.busy?<><span className="load-dot"/> 正在加载…</>:"等待加载"}</div></details>}
        <MessageList chat={chat} sessionFile={sessionFile} holdAnchor={scroll.holdAnchor}/>
        <button className={`chat-fab icon-btn st-${phase}`} id="chat-fab" type="button" ref={mark} aria-label={{idle:"空闲",tool:"工具执行中",thinking:"思考中",waiting:"等待模型响应",generating:"正在生成"}[phase]}><Icon slot="pi" pi size={36} view={48} stroke={4.6}/></button>
      </div>
    </div>
    <div id="sticky-head" hidden ref={sticky.head} role="button" tabIndex={0} onClick={sticky.activate} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();sticky.activate();}}}/>
    <button className="jump-btn icon-btn" hidden={scroll.isStuck} id="btn-jump" aria-label="回到底部" title="回到底部" onClick={smoothJump}><Icon slot="ui.arrowDown"/></button>
  </div>;
}
