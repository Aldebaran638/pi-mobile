import {useEffect,useRef,useState,type ReactNode} from "react";
import {motionTokens} from "../../theme/motionTokens";
import type {ChatItem,Tool} from "../../domain/chatModel";
import {object,text} from "../../domain/chatModel";
import {diffLines} from "../../domain/diff";
import {Icon, type IconSlot} from "../common/Icon";
import {Disclosure} from "../common/Disclosure";
import {ChatAppCard,appMarkers} from "./ChatAppCard";
import {DeferredBodyStatus,deferredSize,useDeferredBody} from "./DeferredBody";

const CLIP=240;
export function CollapsibleOutput({children}:{children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null),content=useRef<HTMLDivElement>(null);
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined),frame=useRef(0);
  const [long,setLong]=useState(false),[open,setOpen]=useState(false);
  useEffect(()=>{
    const el=content.current;if(!el)return;
    const measure=()=>{if(el.getBoundingClientRect().height>0)setLong(el.scrollHeight>CLIP);};
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(measure);observer?.observe(el);measure();return()=>observer?.disconnect();
  },[children]);
  useEffect(()=>()=>{clearTimeout(timer.current);cancelAnimationFrame(frame.current);},[]);
  // 展开/收起靠 max-height 过渡：先把当前像素高度钉住，下一帧改到目标高度，过渡结束后交还 CSS。
  // 直接切 class 会让正文瞬间撑开/消失，过程块活跃与否都一样，很跳。
  const toggle=()=>{
    const el=ref.current;
    const next=!open;
    if(!el||motionTokens().reduced){setOpen(next);return;}
    clearTimeout(timer.current);cancelAnimationFrame(frame.current);
    // 先把当前高度钉成内联 max-height：setOpen 会摘掉 .long 类，max-height 变回 none 的话
    // 内容会瞬间撑开（之前"有时瞬间展开"就是这个竞态）。内联值盖住类名，强制排版后再过渡到目标高。
    el.style.maxHeight=`${el.getBoundingClientRect().height||CLIP}px`;
    void el.offsetHeight;
    setOpen(next);
    frame.current=requestAnimationFrame(()=>{
      el.style.maxHeight=`${next?el.scrollHeight:CLIP}px`;
      timer.current=setTimeout(()=>{el.style.maxHeight="";},motionTokens().enter+40);
    });
  };
  return <><div className={`tool-body${long&&!open?" long":""}`} ref={ref}><div ref={content}>{children}</div></div>
    {long&&<button className="expand-btn" type="button" aria-expanded={open} onClick={toggle}><Icon slot="ui.arrowDown" size={14}/>{open?"收起":"展开完整输出"}</button>}</>;
}
function useMinimumCycle(ref:React.RefObject<HTMLElement|null>,active:boolean,animate:boolean){
  const [held,setHeld]=useState(animate);
  useEffect(()=>{
    const node=ref.current;if(!animate||!node)return;
    if(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches){setHeld(false);return;}
    let timer:ReturnType<typeof setTimeout>;
    const elapsed=()=>setHeld(false);
    node.addEventListener("animationiteration",elapsed);
    const frame=requestAnimationFrame(()=>{
      const periods=(node.getAnimations?.({subtree:true})??[]).map(animation=>animation.effect?.getComputedTiming()?.duration).filter((duration):duration is number=>typeof duration==="number"&&duration>0&&Number.isFinite(duration));
      timer=setTimeout(elapsed,Math.min(1600,periods.length?Math.min(...periods):480));
    });
    return()=>{cancelAnimationFrame(frame);clearTimeout(timer);node.removeEventListener("animationiteration",elapsed);};
  },[animate,ref]);
  return active||animate&&held;
}
function ToolStatus({state}:{state:"running"|"ok"|"error"}){
  return <span className={`status ${state}`} data-tool-status={state} aria-label={state==="running"?"执行中":state==="ok"?"成功":"失败"}><Icon slot={state==="running"?"ui.toolRunning":state==="ok"?"ui.toolOk":"ui.toolError"} size={15}/></span>;
}
const labels:Record<string,string>={bash:"Bash",read:"读取",edit:"编辑",write:"写入",grep:"搜索",find:"查找",ls:"列目录"};
export function ToolCard({tool,sessionFile}:{tool:Tool;sessionFile?:string}){
  const ref=useRef<HTMLSpanElement>(null), running=useMinimumCycle(ref,tool.status==="running",tool.animate);
  const status=running?"running":tool.status;
  const args=object(tool.args), command=text(args?.command), description=text(args?.description);
  const details=object(tool.details), diff=text(details?.diff);
  const deferred=!!tool.bodyDeferred;
  const {phase,load}=useDeferredBody(tool.historyId,sessionFile,deferred);
  // 工具结果里带了应用标记时，消息里出现的是一张卡片，而不是那行标记与整段路径。
  const apps=sessionFile?appMarkers(tool.output??""):[];
  const summary=command?command.replace(/\s+/g," "):description||text(args?.path)||text(args?.pattern)||text(args?.action);
  const icon=["read","edit","write","grep","find","ls","bash"].includes(tool.name)?tool.name:"default";
  return <Disclosure className={`tool-exec ${status}${tool.parentToolCallId?" nested-tool":""}${deferred?" deferred":""}`}
    onOpenChange={open=>{if(open&&deferred)void load();}} summary={<>
    <span ref={ref}><Icon slot={`tool.${icon}` as IconSlot} size={16} className={running&&tool.animate?"ic tool-motion":"ic"}/></span>
    <span className="tool-label">{labels[tool.name]??tool.name}</span><span className="tool-args">{summary}</span>
    {deferred&&<span className="tool-size">{deferredSize(tool.deferredBytes)}</span>}
    <ToolStatus state={status}/>
  </>}>
    {apps.map(app=><ChatAppCard key={`${app.name}-${app.hash}`} {...app} sessionFile={sessionFile!}/>)}
    {deferred
      ?<DeferredBodyStatus phase={phase} bytes={tool.deferredBytes} onRetry={()=>void load()}/>
      :<CollapsibleOutput>{command&&<pre className="tool-cmd">{command}</pre>}{diff?<pre className="diff">{diffLines(diff).map((line,index)=><span key={index} data-diff={line.kind}>{line.text}{"\n"}</span>)}</pre>:<pre className="tool-out">{tool.output||(tool.status==="running"?"":"(无输出)")}</pre>}</CollapsibleOutput>}
  </Disclosure>;
}
export function BashCard({item,sessionFile}:{item:Extract<ChatItem,{kind:"bash"}>;sessionFile?:string}){
  const ref=useRef<HTMLSpanElement>(null),rendered=useRef(item.status==="running");
  const running=useMinimumCycle(ref,item.status==="running",rendered.current);
  const status=running?"running":item.status;
  const deferred=!!item.bodyDeferred;
  const {phase,load}=useDeferredBody(item.historyId,sessionFile,deferred);
  return <Disclosure className={`tool-exec bash ${status}${deferred?" deferred":""}`} defaultOpen={!deferred}
    onOpenChange={open=>{if(open&&deferred)void load();}} summary={<>
    <span ref={ref}><Icon slot="tool.bash" size={16} className={running?"ic tool-motion":"ic"}/></span><span className="tool-label">{item.excluded?"!!":"!"}</span><span className="tool-args">{item.command}</span>
    {deferred&&<span className="tool-size">{deferredSize(item.deferredBytes)}</span>}<ToolStatus state={status}/>
  </>}>
    {deferred
      ?<DeferredBodyStatus phase={phase} bytes={item.deferredBytes} onRetry={()=>void load()}/>
      :<CollapsibleOutput>{(item.command.includes("\n")||item.command.length>80)&&<pre className="tool-cmd">{item.command}</pre>}<pre className="tool-out">{item.output||(item.status==="running"?"":"(无输出)")}</pre>{item.truncated&&<small>输出已截断</small>}</CollapsibleOutput>}
  </Disclosure>;
}
