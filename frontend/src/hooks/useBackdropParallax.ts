import {useEffect,type RefObject} from "react";

// 主题背景视差：滚动位置直接映射成三层位移，滚得越快背景就移动得越快，不做任何插值。
// 只读 scroller.scrollTop（写滚动是 useStickToBottom 的职责），只写 backdrop 上的自定义属性，
// 位移在主题侧一律走 transform，所以滚动既不触发布局也不新增节点；不滚动时没有任何回调在跑。
const FAR_PERIOD=560,NEAR_PERIOD=680; // 远景/近景遮罩平铺周期，与主题的 mask-size 一致；两者互质，不会周期性对齐露接缝
const FAR_RATE=0.055,NEAR_RATE=0.12; // 远景慢、近景快，两层速率差就是景深
const DRIFT_PHASE=0.0014,DRIFT_AMPLITUDE=26; // 底层星云漂移：每单位滚动位置的正弦相位与幅度

const wrapMod=(value:number,period:number)=>((value%period)+period)%period;

// backdrop 为 null（页面没有挂幕布）时整套视差自然停用。
export function useBackdropParallax(scroller:RefObject<HTMLElement|null>,backdrop:RefObject<HTMLElement|null>|null){
  useEffect(()=>{
    const view=scroller.current,layer=backdrop?.current;
    if(!view||!layer)return;
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    // 主题没激活槽位（基础样式 display:none）或系统要求减少动效时，一个变量都不写。
    // 滚动事件每帧最多来一次，所以这里读一次样式是可接受的代价，换掉的是整套节流状态。
    const off=()=>motion.matches||getComputedStyle(layer).display==="none";
    const paint=(top:number)=>{
      layer.style.setProperty("--bg-px-base",`${(Math.sin(top*DRIFT_PHASE)*DRIFT_AMPLITUDE).toFixed(2)}px`);
      layer.style.setProperty("--bg-px-far",`${(-wrapMod(top*FAR_RATE,FAR_PERIOD)).toFixed(2)}px`);
      layer.style.setProperty("--bg-px-near",`${(-wrapMod(top*NEAR_RATE,NEAR_PERIOD)).toFixed(2)}px`);
    };
    const onScroll=()=>{if(!off())paint(view.scrollTop);};
    view.addEventListener("scroll",onScroll,{passive:true});
    return ()=>view.removeEventListener("scroll",onScroll);
  },[scroller,backdrop]);
}
