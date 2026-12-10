import {useCallback,useEffect,useLayoutEffect,useRef,useState,type RefObject} from "react";
import {api} from "../store/runtime";
import {updateChat} from "../store/receive";
import {useChatStore} from "../store/stores";

export function useHistoryPaging(sessionFile:string,scroller:RefObject<HTMLDivElement|null>,preserve:(anchor?:HTMLElement)=>()=>void,following:boolean){
  const cursor=useChatStore(s=>s.cursor);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const active=useRef<AbortController|undefined>(undefined), apply=useRef<(()=>void)|undefined>(undefined);
  const sentinel=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>active.current?.abort(),[sessionFile]);
  useLayoutEffect(()=>{apply.current?.();apply.current=undefined;},[cursor]);
  const load=useCallback(async()=>{
    if(active.current||!cursor?.before||cursor.sessionFile!==sessionFile)return;
    const controller=new AbortController();active.current=controller;setBusy(true);setError("");
    try{
      const page=await api.history(sessionFile,cursor.before,controller.signal);
      if(controller.signal.aborted||useChatStore.getState().session?.sessionFile!==sessionFile)return;
      const el=scroller.current;
      const top=el?.getBoundingClientRect().top??0;
      const anchor=el&&Array.from(el.querySelectorAll<HTMLElement>("[data-flow]")).find(node=>node.getBoundingClientRect().bottom>top);
      apply.current=preserve(anchor ?? undefined);
      updateChat({type:"older",history:page.history});useChatStore.setState({cursor:page.historyPage});
    }catch(err){if(!controller.signal.aborted)setError(err instanceof Error?err.message:String(err));}
    finally{active.current=undefined;if(!controller.signal.aborted)setBusy(false);}
  },[cursor,sessionFile,scroller,preserve]);
  useEffect(()=>{
    const el=sentinel.current;
    if(!el||!scroller.current||following||error||!cursor?.before||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(([entry])=>{if(entry?.isIntersecting)void load();},{root:scroller.current,rootMargin:"110px 0px 0px"});
    observer.observe(el);return()=>observer.disconnect();
  },[cursor,load,scroller,following,error]);
  return {sentinel,busy,error,canLoad:!!cursor?.before,load};
}
