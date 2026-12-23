import {useLayoutEffect,useRef} from "react";
import {useStickToBottom} from "../../hooks/useStickToBottom";
import {useStickyHead} from "../../hooks/useStickyHead";
import {useHistoryPaging} from "../../hooks/useHistoryPaging";
import {useBackdropParallax} from "../../hooks/useBackdropParallax";
import {useChatStore} from "../../store/stores";
import {usePiMotion} from "../../theme/piMotion";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {usePageBackdrop} from "../layout/PageBackdrop";
import {MessageList} from "./MessageList";
import "./chat.css";

export function ChatFlow({sessionFile}:{sessionFile:string}){
  const chat=useChatStore(s=>s.chat), bash=useChatStore(s=>s.bashRunning), sent=useChatStore(s=>s.sent);
  const scroll=useStickToBottom();
  const sticky=useStickyHead(scroll.scroller,scroll.inner,scroll.jumpTo);
  const page=useHistoryPaging(sessionFile,scroll.scroller,scroll.preserve,scroll.isStuck);
  // 背景幕布挂在壳子最底层（全站共用），这里只接回视差：滚动位置写进幕布的自定义属性。
  const backdrop=usePageBackdrop();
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
    <div className="messages" id="chat-messages" aria-label="对话内容" tabIndex={0} ref={scroll.scroller}>
      <div className="message-content read-width" ref={scroll.inner}>
        <div ref={page.sentinel}/>
        {page.canLoad&&<div id="history-load-more" className="history-load" role="status">
          <span className="history-rule" aria-hidden/>
          <button type="button" className="history-trigger" disabled={page.busy} onClick={()=>{if(!page.busy)void page.load();}}>
            {page.busy?<><span className="load-dot"/> 正在加载…</>:page.error?`${page.error} · 重试`:"加载更早的消息"}
          </button>
          <span className="history-rule" aria-hidden/>
        </div>}
        <MessageList chat={chat} sessionFile={sessionFile} holdAnchor={scroll.holdAnchor}/>
        <IconButton className={`chat-fab st-${phase}`} id="chat-fab" type="button" ref={mark} aria-label={{idle:"空闲",tool:"工具执行中",thinking:"思考中",waiting:"等待模型响应",generating:"正在生成"}[phase]}><Icon slot="pi" pi size={36} view={48} stroke={4.6}/></IconButton>
      </div>
    </div>
    <div id="sticky-head" hidden ref={sticky.head} role="button" tabIndex={0} onClick={sticky.activate} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();sticky.activate();}}}/>
    <IconButton className="jump-btn" hidden={scroll.isStuck} id="btn-jump" aria-label="回到底部" title="回到底部" onClick={smoothJump}><Icon slot="ui.arrowDown"/></IconButton>
  </div>;
}
