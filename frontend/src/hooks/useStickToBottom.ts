import {useCallback,useLayoutEffect,useRef,useState} from "react";
import {motionTokens} from "../theme/motionTokens";

const UNSTICK=48, RESTICK=24;
// 触控板微抖常给出 -0.5px 这类 deltaY，远不足以表达"要往上读"，累计到这个量才算意图。
const WHEEL_INTENT=UNSTICK, WHEEL_WINDOW=240;
// 追底时单帧差值小于这个量说明是 0fr→1fr 平滑长高，直接同步贴底，省一次插值。
const SMOOTH_GAP=4;
// 锚定保护比 --dur-enter 多留一点，覆盖过渡结束的抖动。
const HOLD_TAIL=60;
const remaining=(el:HTMLElement)=>Math.max(0,el.scrollHeight-el.clientHeight-el.scrollTop);

export function useStickToBottom(){
  const scroller=useRef<HTMLDivElement>(null),inner=useRef<HTMLDivElement>(null);
  const stuck=useRef(true), [isStuck,setStuck]=useState(true);
  const direction=useRef<"up"|"down"|undefined>(undefined), intentAt=useRef(0);
  const locked=useRef(false), frame=useRef(0), unlockFrame=useRef(0), followFrame=useRef(0), glideFrame=useRef(0), chaseFrame=useRef(0);
  const set=useCallback((value:boolean)=>{stuck.current=value;setStuck(value);},[]);
  const lock=useCallback(()=>{
    locked.current=true;cancelAnimationFrame(frame.current);cancelAnimationFrame(unlockFrame.current);
    frame.current=requestAnimationFrame(()=>{unlockFrame.current=requestAnimationFrame(()=>{locked.current=false;});});
  },[]);
  const pin=useCallback(()=>{
    const el=scroller.current;if(!el)return;
    lock();el.scrollTop=el.scrollHeight;
  },[lock]);
  // 用户手势进来就交还控制权：缓动回底与阻尼追底一起停。
  const stopGlide=useCallback(()=>{
    for(const id of [glideFrame.current,chaseFrame.current])cancelAnimationFrame(id);
    glideFrame.current=0;chaseFrame.current=0;locked.current=false;
  },[]);
  const jump=useCallback(()=>{
    direction.current=undefined;intentAt.current=0;set(true);pin();
  },[pin,set]);
  // 缓动回底：脱钉态发消息或点"回到底部"时用；贴底态继续交给 ResizeObserver 逐帧跟随。
  const smoothJump=useCallback(()=>{
    const el=scroller.current;if(!el)return;
    direction.current=undefined;intentAt.current=0;set(true);
    stopGlide();
    const from=el.scrollTop,to=Math.max(0,el.scrollHeight-el.clientHeight),delta=to-from;
    if(delta<=0){pin();return;}
    locked.current=true;
    const start=performance.now(),duration=motionTokens().jump;
    const step=()=>{
      const progress=Math.min(1,(performance.now()-start)/duration);
      el.scrollTop=from+delta*(1-(1-progress)**3);
      if(progress<1){glideFrame.current=requestAnimationFrame(step);return;}
      glideFrame.current=0;locked.current=false;pin();
    };
    step();
  },[pin,set,stopGlide]);
  // 流式换行是瞬时的整行增高，一帧贴平会让上方内容硬跳一行。
  // 阻尼系数按真实帧间隔算，所以 60Hz 与 120Hz 屏的位移速度完全一致。
  const chase=useCallback(()=>{
    const el=scroller.current;if(!el)return;
    const tokens=motionTokens();
    if(tokens.reduced||remaining(el)<=SMOOTH_GAP){pin();return;}
    cancelAnimationFrame(chaseFrame.current);
    locked.current=true;
    let last=performance.now();
    const step=()=>{
      if(scroller.current!==el){chaseFrame.current=0;return;}
      if(!stuck.current){chaseFrame.current=0;locked.current=false;return;}
      const now=performance.now(),dt=Math.min(64,Math.max(1,now-last));
      last=now;
      // 差值小到这个程度，说明是 0fr→1fr 平滑长高，收尾直接对齐
      const gap=remaining(el);
      if(gap<=SMOOTH_GAP){pin();chaseFrame.current=0;return;}
      lock();
      el.scrollTop+=gap*(1-Math.exp(-dt/tokens.chase));
      chaseFrame.current=requestAnimationFrame(step);
    };
    chaseFrame.current=requestAnimationFrame(step);
  },[lock,pin]);
  const jumpTo=useCallback((node:HTMLElement)=>{
    const el=scroller.current;if(!el)return;
    direction.current=undefined;set(false);lock();
    el.scrollTop+=node.getBoundingClientRect().top-el.getBoundingClientRect().top;
  },[lock,set]);
  const preserve=useCallback((anchor?:HTMLElement)=>{
    const el=scroller.current;if(!el)return ()=>{};
    const beforeHeight=el.scrollHeight,beforeTop=el.scrollTop, beforeAnchor=anchor?.getBoundingClientRect().top;
    const epoch=intentAt.current;
    return ()=>{
      if(scroller.current!==el||intentAt.current!==epoch)return;
      lock();
      if(stuck.current){pin();return;}
      if(anchor?.isConnected&&beforeAnchor!==undefined)el.scrollTop+=anchor.getBoundingClientRect().top-beforeAnchor;
      else el.scrollTop=beforeTop+el.scrollHeight-beforeHeight;
    };
  },[lock,pin]);
  // Explicit interaction (e.g. expanding a process window) anchors its trigger,
  // not the chat bottom, even if the user was previously following the stream.
  const holdAnchor=useCallback((node:HTMLElement)=>{
    const el=scroller.current;if(!el)return ()=>{};
    const before=node.getBoundingClientRect().top;
    return ()=>{
      if(scroller.current!==el||!node.isConnected)return;
      lock();
      // 点开/收起过程块的动画开始时高度还没变，remaining 仍是 0，等它变大再判断就晚了：
      // 展开的这 260ms 里 ResizeObserver 会一直 pin()，把按钮往上顶。所以先无条件脱钉。
      set(false);
      // 高度靠过渡长出来，触发按钮必须在每一帧被拉回原位，否则贴底会把内容一直往下推。
      const until=performance.now()+motionTokens().enter+HOLD_TAIL;
      const follow=()=>{
        if(scroller.current!==el||!node.isConnected)return;
        const delta=node.getBoundingClientRect().top-before;
        if(delta)el.scrollTop+=delta;
        if(performance.now()<until)followFrame.current=requestAnimationFrame(follow);
      };
      cancelAnimationFrame(followFrame.current);follow();
    };
  },[lock,set]);
  useLayoutEffect(()=>{
    const el=scroller.current,target=inner.current;if(!el||!target)return;
    let touch:number|undefined,bar=false,lastTop=el.scrollTop,upDelta=0,upAt=0;
    const user=(way:"up"|"down")=>{
      direction.current=way;intentAt.current=performance.now();
      // Compositor scrolling can already have moved scrollTop to zero by the
      // time a passive wheel arrives; use the actual overflow, not scrollTop.
      if(way==="up"&&el.scrollHeight>el.clientHeight)set(false);
      if(way==="down"&&remaining(el)<RESTICK){set(true);pin();}
    };
    const scroll=()=>{
      const top=el.scrollTop;
      const moved=top!==lastTop;
      if(!locked.current && moved){
        const recent=performance.now()-intentAt.current<700;
        if((bar||recent&&direction.current==="up")&&top<lastTop&&remaining(el)>=UNSTICK)set(false);
        if((bar||recent&&direction.current==="down")&&remaining(el)<RESTICK){set(true);pin();}
      }
      lastTop=top;
    };
    const wheel=(e:WheelEvent)=>{
      if(e.deltaY===0||e.ctrlKey||Math.abs(e.deltaY)<Math.abs(e.deltaX))return;
      stopGlide();
      if(e.deltaY>0){upDelta=0;user("down");return;}
      // 向上的位移先攒着：一帧 1px 的抖动不该解除贴底，攒够 WHEEL_INTENT 才算明确意图。
      const now=performance.now();
      if(now-upAt>WHEEL_WINDOW)upDelta=0;
      upAt=now;upDelta+=Math.abs(e.deltaY);
      direction.current="up";intentAt.current=now;
      if(upDelta>=WHEEL_INTENT&&el.scrollHeight>el.clientHeight)set(false);
    };
    const down=(e:TouchEvent)=>{touch=e.touches.length===1?e.touches[0]?.clientY:undefined;stopGlide();};
    const move=(e:TouchEvent)=>{
      const y=e.touches[0]?.clientY;
      if(touch!==undefined&&y!==undefined&&Math.abs(y-touch)>3){user(y>touch?"up":"down");touch=y;}
    };
    const pointer=(e:PointerEvent)=>{
      stopGlide();
      const x=e.clientX-el.getBoundingClientRect().left;bar=e.pointerType==="mouse"&&e.target===el&&x>=el.clientWidth;
      if(bar)intentAt.current=performance.now();
    };
    const up=()=>{bar=false;};
    const keyboard=(e:KeyboardEvent)=>{
      if(e.target!==el)return;
      stopGlide();
      if(["PageUp","ArrowUp","Home"].includes(e.key)||e.key===" "&&e.shiftKey)user("up");
      if(["PageDown","ArrowDown","End"].includes(e.key)||e.key===" "&&!e.shiftKey)user("down");
    };
    // 贴底时新内容增高走阻尼追底；首次进入与切会话仍用瞬时 pin()。
    const resized=()=>{lock();if(stuck.current)chase();};
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(resized);
    observer?.observe(target);observer?.observe(el);
    el.addEventListener("scroll",scroll,{passive:true});el.addEventListener("wheel",wheel,{passive:true});
    el.addEventListener("touchstart",down,{passive:true});el.addEventListener("touchmove",move,{passive:true});
    el.addEventListener("pointerdown",pointer);window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);el.addEventListener("keydown",keyboard);
    window.addEventListener("resize",resized);window.visualViewport?.addEventListener("resize",resized);
    pin();
    return()=>{
      observer?.disconnect();
      for(const id of [frame.current,unlockFrame.current,followFrame.current,glideFrame.current,chaseFrame.current])cancelAnimationFrame(id);
      el.removeEventListener("scroll",scroll);el.removeEventListener("wheel",wheel);
      el.removeEventListener("touchstart",down);el.removeEventListener("touchmove",move);
      el.removeEventListener("pointerdown",pointer);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);el.removeEventListener("keydown",keyboard);
      window.removeEventListener("resize",resized);window.visualViewport?.removeEventListener("resize",resized);
    };
  },[chase,lock,pin,set,stopGlide]);
  return {scroller,inner,isStuck,jump,smoothJump,jumpTo,preserve,holdAnchor};
}
