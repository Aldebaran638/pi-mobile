import {useEffect,useRef,useState,type ReactNode} from "react";
import type {ChatItem,Tool} from "../../domain/chatModel";
import {object,text} from "../../domain/chatModel";
import {diffLines} from "../../domain/diff";
import {Icon} from "../common/Icon";

export function CollapsibleOutput({children}:{children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null),content=useRef<HTMLDivElement>(null);
  const [long,setLong]=useState(false),[open,setOpen]=useState(false);
  useEffect(()=>{
    const el=content.current;if(!el)return;
    const measure=()=>{if(el.getBoundingClientRect().height>0)setLong(el.scrollHeight>240);};
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(measure);observer?.observe(el);measure();return()=>observer?.disconnect();
  },[children]);
  return <><div className={`tool-body${long&&!open?" long":""}`} ref={ref}><div ref={content}>{children}</div></div>
    {long&&<button className="expand-btn" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}><Icon slot="ui.arrowDown" size={14}/>{open?"收起":"展开完整输出"}</button>}</>;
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
export function ToolCard({tool}:{tool:Tool}){
  const ref=useRef<HTMLSpanElement>(null), running=useMinimumCycle(ref,tool.status==="running",tool.animate);
  const status=running?"running":tool.status;
  const args=object(tool.args), command=text(args?.command), description=text(args?.description);
  const details=object(tool.details), diff=text(details?.diff);
  const summary=tool.name==="bash"&&running&&command?command.replace(/\s+/g," "):description||text(args?.path)||text(args?.pattern)|| (command ? "运行命令" : text(args?.action));
  const icon=["read","edit","write","grep","find","ls","bash"].includes(tool.name)?tool.name:"default";
  return <details className={`tool-exec ${status}${tool.parentToolCallId?" nested-tool":""}${running&&tool.name==="bash"&&command?" show-cmd":""}`}>
    <summary><span ref={ref}><Icon slot={`tool.${icon}`} size={16} className={running&&tool.animate?"ic tool-motion":"ic"}/></span>
      <span className="tool-label">{labels[tool.name]??tool.name}</span><span className="tool-args">{summary}</span><ToolStatus state={status}/></summary>
    <CollapsibleOutput>{command&&<pre className="tool-cmd">{command}</pre>}{diff?<pre className="diff">{diffLines(diff).map((line,index)=><span key={index} data-diff={line.kind}>{line.text}{"\n"}</span>)}</pre>:<pre className="tool-out">{tool.output||(tool.status==="running"?"":"(无输出)")}</pre>}</CollapsibleOutput>
  </details>;
}
export function BashCard({item}:{item:Extract<ChatItem,{kind:"bash"}>}){
  const ref=useRef<HTMLSpanElement>(null),rendered=useRef(item.status==="running");
  const running=useMinimumCycle(ref,item.status==="running",rendered.current);
  const status=running?"running":item.status;
  return <details className={`tool-exec bash ${status}`} open><summary><span ref={ref}><Icon slot="tool.bash" size={16} className={running?"ic tool-motion":"ic"}/></span><span className="tool-label">{item.excluded?"!!":"!"}</span><span className="tool-args">{item.command}</span><ToolStatus state={status}/></summary>
    <CollapsibleOutput>{(item.command.includes("\n")||item.command.length>80)&&<pre className="tool-cmd">{item.command}</pre>}<pre className="tool-out">{item.output||(item.status==="running"?"":"(无输出)")}</pre>{item.truncated&&<small>输出已截断</small>}</CollapsibleOutput></details>;
}
