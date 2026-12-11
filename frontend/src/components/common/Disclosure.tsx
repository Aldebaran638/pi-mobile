// 可折叠卡片：原生 <details> 只管语义，开合由这里控制，因为关闭时浏览器会立刻把内容移出渲染，
// 收起动画根本来不及播。这里延迟 260ms 摘掉 open，期间用 grid-template-rows 把正文收上去。
import {useEffect,useRef,useState,type MouseEvent,type ReactNode} from "react";
import {motionTokens} from "../../theme/motionTokens";

export function Disclosure({className,summary,children,defaultOpen=false,onOpenChange,id}:{
  className:string;
  summary:ReactNode;
  children:ReactNode;
  defaultOpen?:boolean;
  onOpenChange?:(open:boolean)=>void;
  id?:string;
}){
  const ref=useRef<HTMLDetailsElement>(null),timer=useRef<ReturnType<typeof setTimeout>>(undefined),frames=useRef<number[]>([]);
  const [open,setOpen]=useState(defaultOpen),[collapsed,setCollapsed]=useState(false);
  const phase=useRef<"idle"|"opening"|"closing">("idle");
  const stopAll=()=>{
    clearTimeout(timer.current);
    frames.current.forEach(id=>cancelAnimationFrame(id));
    frames.current=[];
  };
  useEffect(()=>()=>stopAll(),[]);
  const toggle=()=>{
    stopAll();
    // 只有"正在收起"时的点击算撤销；正在展开时点，按收起处理（否则连点两下会卡在展开态）
    // 收起开始时就通知过 false（比如删掉了展开记忆），撤销要把状态补回来
    if(phase.current==="closing"){phase.current="idle";setCollapsed(false);onOpenChange?.(true);return;}
    if(open){
      onOpenChange?.(false);
      phase.current="closing";setCollapsed(true);
      timer.current=setTimeout(()=>{phase.current="idle";setOpen(false);setCollapsed(false);},motionTokens().enter);
      return;
    }
    onOpenChange?.(true);
    phase.current="opening";
    setOpen(true);setCollapsed(true);                 // 先立在 0fr，下一帧再过渡到 1fr
    frames.current.push(requestAnimationFrame(()=>{frames.current.push(requestAnimationFrame(()=>{
      phase.current="idle";setCollapsed(false);
    }));}));
  };
  const onClick=(event:MouseEvent<HTMLDetailsElement>)=>{
    if(!(event.target as HTMLElement).closest("summary"))return;
    event.preventDefault();                           // 不让浏览器瞬间开合，改由状态驱动
    toggle();
  };
  return <details ref={ref} id={id} className={className} open={open} onClick={onClick} data-collapsed={collapsed?"":undefined}>
    <summary>{summary}</summary>
    <div className="disclosure-body"><div className="disclosure-inner">{children}</div></div>
  </details>;
}