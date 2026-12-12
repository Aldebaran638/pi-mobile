import {useEffect,type RefObject} from "react";

// 主题背景视差：把滚动位移翻译成三个位移量与一个泛光量，交给主题插件的 .theme-backdrop 图层消费。
// 只读 scroller.scrollTop（写滚动是 useStickToBottom 的职责），只写 backdrop 上的自定义属性，
// 位移在主题侧一律走 transform，所以滚动既不触发布局也不新增节点。
const FAR_PERIOD=560,NEAR_PERIOD=680; // 远景/近景遮罩平铺周期，与主题的 mask-size 一致；两者互质，不会周期性对齐露接缝
const JUMP_SCALE=160,JUMP_LIMIT=68; // 单次滚动超过 JUMP_SCALE 像素按 tanh 压平，一次事件最多贡献 JUMP_LIMIT 位移
const MAX_STEP=11,EASE=0.065; // 每帧最大步长与追平系数：刷屏再快背景也只是匀速缓行
const GLOW_GAIN=0.09,GLOW_EASE=0.1; // 泛光随速度的上限与惯性
const REST=0.12,GLOW_REST=0.002; // 落定阈值，低于两者即停 rAF
const FAR_RATE=0.055,NEAR_RATE=0.12; // 远景慢、近景快，两层速率差就是景深
const DRIFT_PHASE=0.0014,DRIFT_AMPLITUDE=26; // 星云呼吸：每单位位移的正弦相位与幅度
const STYLE_CHECK_EVERY=8; // 读样式会强制解析，运行中每这么多帧复查一次激活态

const wrapMod=(value:number,period:number)=>((value%period)+period)%period;

export function useBackdropParallax(scroller:RefObject<HTMLElement|null>,backdrop:RefObject<HTMLElement|null>){
  useEffect(()=>{
    const view=scroller.current,layer=backdrop.current;
    if(!view||!layer)return;
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    let target=0,smooth=0,glow=0,last=view.scrollTop,frame=0,ticks=0;
    // 主题没激活槽位（基础样式 display:none）或系统要求减少动效时，视差整体不跑。
    const off=()=>motion.matches||getComputedStyle(layer).display==="none";
    const paint=()=>{
      layer.style.setProperty("--bg-px-base",`${(Math.sin(smooth*DRIFT_PHASE)*DRIFT_AMPLITUDE).toFixed(2)}px`);
      layer.style.setProperty("--bg-px-far",`${(-wrapMod(smooth*FAR_RATE,FAR_PERIOD)).toFixed(2)}px`);
      layer.style.setProperty("--bg-px-near",`${(-wrapMod(smooth*NEAR_RATE,NEAR_PERIOD)).toFixed(2)}px`);
      layer.style.setProperty("--bg-scroll-glow",glow.toFixed(3));
    };
    const tick=()=>{
      frame=0;ticks++;
      // 主题中途关掉槽位时直接抹平进度：否则切回来会拿攒下的差值补一段长滑。
      if(ticks%STYLE_CHECK_EVERY===1&&off()){target=smooth=view.scrollTop;glow=0;return;}
      const diff=target-smooth,step=Math.max(-MAX_STEP,Math.min(MAX_STEP,diff*EASE));
      smooth+=step;
      glow+=(Math.min(1,Math.abs(step)/MAX_STEP)*GLOW_GAIN-glow)*GLOW_EASE;
      paint();
      // 停稳即休眠：静止时 rAF 归零，不占 CPU。
      if(Math.abs(target-smooth)>REST||glow>GLOW_REST)frame=requestAnimationFrame(tick);
      else{glow=0;paint();}
    };
    const onScroll=()=>{
      const next=view.scrollTop,delta=next-last;
      last=next;
      // 只在静止态做样式检查，一次滚动脉冲读一次；运行中的复查摊在 tick 里。
      // 未激活期间让位移跟着滚动走，主题切回来时不会补一段长滑。
      if(!frame&&off()){target=smooth=next;return;}
      target+=Math.tanh(delta/JUMP_SCALE)*JUMP_LIMIT;
      if(!frame)frame=requestAnimationFrame(tick);
    };
    view.addEventListener("scroll",onScroll,{passive:true});
    return ()=>{view.removeEventListener("scroll",onScroll);cancelAnimationFrame(frame);};
  },[scroller,backdrop]);
}
