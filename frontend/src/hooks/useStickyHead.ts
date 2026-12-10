import {useLayoutEffect,useRef,type RefObject} from "react";

export function useStickyHead(scroller:RefObject<HTMLDivElement|null>,inner:RefObject<HTMLDivElement|null>,jumpTo:(node:HTMLElement)=>void){
  const head=useRef<HTMLDivElement>(null);
  const action=useRef<(()=>void)|undefined>(undefined);
  useLayoutEffect(()=>{
    const el=scroller.current,target=inner.current,button=head.current;
    if(!el||!target||!button)return;
    let frame=0, previous:Element|undefined, previousMarkup="";
    const update=()=>{
      frame=0;
      const top=el.getBoundingClientRect().top;
      const open=Array.from(target.querySelectorAll<HTMLDetailsElement>("details.thinking[open],details.compaction-card[open],details.tool-exec[open]"))
        .findLast(details=>{
          const bounds=details.getBoundingClientRect(),summary=details.querySelector("summary");
          return bounds.bottom>top && bounds.top<top && bounds.height>0 && (summary?.getBoundingClientRect().bottom??Infinity)<top
            && (!details.classList.contains("tool-exec")||bounds.height>=200);
        });
      const last=open ? undefined : Array.from(target.querySelectorAll<HTMLElement>(".msg-user")).findLast(node=>{
        const rect=node.getBoundingClientRect();return rect.height>0&&rect.bottom<=top;
      });
      const candidate=open??last;
      const summary=open?.querySelector("summary"),markup=summary?.innerHTML??last?.textContent??"";
      if(previous===candidate&&previousMarkup===markup)return;
      previous=candidate;previousMarkup=markup;
      button.hidden=!candidate;
      if(summary&&open){
        const wrapper=open.cloneNode(false) as HTMLElement;
        wrapper.classList.add("sticky-clone");wrapper.removeAttribute("id");wrapper.setAttribute("aria-hidden","true");
        const clone=summary.cloneNode(true) as HTMLElement;clone.tabIndex=-1;clone.setAttribute("aria-hidden","true");wrapper.append(clone);
        button.replaceChildren(wrapper);action.current=()=>summary.click();
        button.setAttribute("aria-label","折叠吸顶板块");
      }else if(last){
        const span=document.createElement("span");span.className="su-text";span.textContent=markup;
        button.replaceChildren(span);action.current=()=>jumpTo(last);button.setAttribute("aria-label","回到上一条提问");
      }else{button.replaceChildren();action.current=undefined;}
      button.parentElement?.style.setProperty("--sticky-h",`${button.offsetHeight}px`);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(schedule);
    observer?.observe(el);observer?.observe(target);
    const mutation=new MutationObserver(schedule);mutation.observe(target,{subtree:true,childList:true,attributes:true,attributeFilter:["open","class"]});
    el.addEventListener("scroll",schedule,{passive:true});schedule();
    return()=>{el.removeEventListener("scroll",schedule);observer?.disconnect();mutation.disconnect();cancelAnimationFrame(frame);};
  },[scroller,inner,jumpTo]);
  return {head,activate:()=>action.current?.()};
}
