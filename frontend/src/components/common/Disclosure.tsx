// 可折叠卡片：原生 <details> 只管语义，开合由这里控制，因为关闭时浏览器会立刻把内容移出渲染，
// 收起动画根本来不及播。这里延迟 260ms 摘掉 open，期间用 grid-template-rows 把正文收上去。
import {useEffect,useLayoutEffect,useRef,useState,type MouseEvent,type ReactNode} from "react";
import {motionTokens} from "../../theme/motionTokens";

// 展开前先看正文有没有内容：工具还在跑、数据还没到的时候是 0 高，这时先停在 0fr，
// 等内容出来再缓缓展开，避免之后内容一到就瞬间撑开。
const MIN_OPEN_HEIGHT = 1;
const WAIT_READY_MAX_MS = 900;

export function Disclosure({className,summary,children,defaultOpen=false,onOpenChange,id}:{
  className:string;
  summary:ReactNode;
  children:ReactNode;
  defaultOpen?:boolean;
  onOpenChange?:(open:boolean)=>void;
  id?:string;
}){
  const ref=useRef<HTMLDetailsElement>(null),innerRef=useRef<HTMLDivElement>(null);
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined),frames=useRef<number[]>([]);
  const observer=useRef<ResizeObserver|undefined>(undefined);
  const [open,setOpen]=useState(defaultOpen),[collapsed,setCollapsed]=useState(false);
  const phase=useRef<"idle"|"opening"|"closing">("idle");
  const stopWait=()=>{observer.current?.disconnect();observer.current=undefined;};
  const stopAll=()=>{
    clearTimeout(timer.current);
    frames.current.forEach(id=>cancelAnimationFrame(id));
    frames.current=[];
    stopWait();
  };
  useEffect(()=>()=>stopAll(),[]);
  // 展开：先强制算一次样式（把 0fr 记作过渡起点），下一帧再换 1fr，过渡必触发，不会偶尔直接跳开。
  // 正文还没高度时等它出现（最多等 WAIT_READY_MAX_MS），再走同一段过渡。
  useLayoutEffect(()=>{
    if(phase.current!=="opening"||!open)return;
    const inner=innerRef.current;
    if(!inner)return;
    void inner.getBoundingClientRect();
    const finish=()=>{
      if(phase.current!=="opening")return;
      stopWait();
      clearTimeout(timer.current);
      void inner.getBoundingClientRect();
      frames.current.push(requestAnimationFrame(()=>{
        if(phase.current!=="opening")return;
        phase.current="idle";
        setCollapsed(false);
      }));
    };
    if(inner.scrollHeight>MIN_OPEN_HEIGHT||typeof ResizeObserver==="undefined"){finish();return;}
    const watch=new ResizeObserver(()=>{if((innerRef.current?.scrollHeight??0)>MIN_OPEN_HEIGHT)finish();});
    watch.observe(inner);
    observer.current=watch;
    timer.current=setTimeout(finish,WAIT_READY_MAX_MS);
    return ()=>{
      watch.disconnect();
      if(observer.current===watch)observer.current=undefined;
    };
  },[open]);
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
    setOpen(true);setCollapsed(true);                 // 先立在 0fr，等上面的 layout effect 下一帧过渡到 1fr
  };
  const onClick=(event:MouseEvent<HTMLDetailsElement>)=>{
    if(!(event.target as HTMLElement).closest("summary"))return;
    event.preventDefault();                           // 不让浏览器瞬间开合，改由状态驱动
    toggle();
  };
  return <details ref={ref} id={id} className={className} open={open} onClick={onClick} data-collapsed={collapsed?"":undefined}>
    <summary>{summary}</summary>
    <div className="disclosure-body"><div className="disclosure-inner" ref={innerRef}>{children}</div></div>
  </details>;
}
