import {useCallback,useLayoutEffect,useRef,useState} from "react";

const UNSTICK=48, RESTICK=24;
const remaining=(el:HTMLElement)=>Math.max(0,el.scrollHeight-el.clientHeight-el.scrollTop);

export function useStickToBottom(){
  const scroller=useRef<HTMLDivElement>(null),inner=useRef<HTMLDivElement>(null);
  const stuck=useRef(true), [isStuck,setStuck]=useState(true);
  const direction=useRef<"up"|"down"|undefined>(undefined), intentAt=useRef(0);
  const locked=useRef(false), frame=useRef(0), unlockFrame=useRef(0);
  const set=useCallback((value:boolean)=>{stuck.current=value;setStuck(value);},[]);
  const lock=useCallback(()=>{
    locked.current=true;cancelAnimationFrame(frame.current);cancelAnimationFrame(unlockFrame.current);
    frame.current=requestAnimationFrame(()=>{unlockFrame.current=requestAnimationFrame(()=>{locked.current=false;});});
  },[]);
  const pin=useCallback(()=>{
    const el=scroller.current;if(!el)return;
    lock();el.scrollTop=el.scrollHeight;
  },[lock]);
  const jump=useCallback(()=>{
    direction.current=undefined;intentAt.current=0;set(true);pin();
  },[pin,set]);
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
      lock();el.scrollTop+=node.getBoundingClientRect().top-before;if(remaining(el)>RESTICK)set(false);
    };
  },[lock,set]);
  useLayoutEffect(()=>{
    const el=scroller.current,target=inner.current;if(!el||!target)return;
    let touch:number|undefined,bar=false,lastTop=el.scrollTop;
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
    const wheel=(e:WheelEvent)=>{if(e.deltaY!==0&&!e.ctrlKey&&Math.abs(e.deltaY)>=Math.abs(e.deltaX))user(e.deltaY<0?"up":"down");};
    const down=(e:TouchEvent)=>{touch=e.touches.length===1?e.touches[0]?.clientY:undefined;};
    const move=(e:TouchEvent)=>{
      const y=e.touches[0]?.clientY;
      if(touch!==undefined&&y!==undefined&&Math.abs(y-touch)>3){user(y>touch?"up":"down");touch=y;}
    };
    const pointer=(e:PointerEvent)=>{const x=e.clientX-el.getBoundingClientRect().left;bar=e.pointerType==="mouse"&&e.target===el&&x>=el.clientWidth; if(bar)intentAt.current=performance.now();};
    const up=()=>{bar=false;};
    const keyboard=(e:KeyboardEvent)=>{
      if(e.target!==el)return;
      if(["PageUp","ArrowUp","Home"].includes(e.key)||e.key===" "&&e.shiftKey)user("up");
      if(["PageDown","ArrowDown","End"].includes(e.key)||e.key===" "&&!e.shiftKey)user("down");
    };
    const resized=()=>{lock();if(stuck.current)pin();};
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(resized);
    observer?.observe(target);observer?.observe(el);
    el.addEventListener("scroll",scroll,{passive:true});el.addEventListener("wheel",wheel,{passive:true});
    el.addEventListener("touchstart",down,{passive:true});el.addEventListener("touchmove",move,{passive:true});
    el.addEventListener("pointerdown",pointer);window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);el.addEventListener("keydown",keyboard);
    window.addEventListener("resize",resized);window.visualViewport?.addEventListener("resize",resized);
    pin();
    return()=>{
      observer?.disconnect();cancelAnimationFrame(frame.current);cancelAnimationFrame(unlockFrame.current);
      el.removeEventListener("scroll",scroll);el.removeEventListener("wheel",wheel);
      el.removeEventListener("touchstart",down);el.removeEventListener("touchmove",move);
      el.removeEventListener("pointerdown",pointer);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);el.removeEventListener("keydown",keyboard);
      window.removeEventListener("resize",resized);window.visualViewport?.removeEventListener("resize",resized);
    };
  },[lock,pin,set]);
  return {scroller,inner,isStuck,jump,jumpTo,preserve,holdAnchor};
}
