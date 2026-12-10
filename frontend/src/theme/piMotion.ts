import {useEffect,useRef,type RefObject} from "react";
import {useTheme} from "./themeEngine";
import type {MotionFrame,MotionState} from "./themeTypes";
const rest:MotionFrame={sx:1,sy:1,rot:0,lw:4.6,spark:0};
const keys=["sx","sy","rot","lw","spark"] as const;
function defaultTarget(state:MotionState,t:number):MotionFrame {
  switch(state){
    case "thinking":{const v=Math.sin(t*3.6);return {...rest,sx:1+0.16*v,sy:1-0.14*v,spark:.3};}
    case "loading":return {...rest,lw:4.6+Math.sin(t*3.4)*1.4};
    case "tool":return {...rest,rot:Math.sin(t*3.8)*.14,spark:.75};
    default:return rest;
  }
}
export function usePiMotion(ref:RefObject<HTMLButtonElement|null>,state:MotionState){
  const plugin=useTheme(s=>s.active);
  const frame=useRef<MotionFrame>({...rest});
  useEffect(()=>{
    const button=ref.current;if(!button)return;
    const g=button.querySelector("svg > g"), spark=button.querySelector(".pi-spark");
    if(!g||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const motion=plugin.piMotion;
    let raf=0,last=0,start=0,tapTimer:ReturnType<typeof setTimeout>;
    const tick=(now:number)=>{
      const dt=last?Math.min((now-last)/1000,.05):1/60;last=now;if(!start)start=now;
      const elapsed=(now-start)/1000,base=defaultTarget(state,elapsed),target={...base,...motion?.states?.[state]?.(elapsed,base)};
      const alpha=1-Math.exp(-(motion?.damp && motion.damp>0?motion.damp:12)*dt);
      const current=frame.current;
      for(const k of keys)current[k]+=(target[k]-current[k])*alpha;
      g.setAttribute("transform",`translate(24 24) rotate(${current.rot*180/Math.PI}) scale(${current.sx} ${current.sy}) translate(-24 -24)`);
      g.setAttribute("stroke-width",String(current.lw));spark?.setAttribute("r",String(current.spark*2));spark?.setAttribute("opacity",String(current.spark));
      raf=state!=="space"||keys.some(key=>Math.abs(current[key]-target[key])>.001)?requestAnimationFrame(tick):0;
      if(!raf)last=0;
    };
    const tap=()=>{
      frame.current={...frame.current,...(motion?.onClick?.(frame.current,state)??{sx:1.12,sy:.88,spark:.9})};
      button.classList.add("pi-tap");clearTimeout(tapTimer);tapTimer=setTimeout(()=>button.classList.remove("pi-tap"),460);
      if(!raf)raf=requestAnimationFrame(tick);
    };
    button.addEventListener("click",tap);raf=requestAnimationFrame(tick);
    return()=>{cancelAnimationFrame(raf);clearTimeout(tapTimer);button.classList.remove("pi-tap");button.removeEventListener("click",tap);};
  },[plugin,ref,state]);
}
