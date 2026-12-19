import {useEffect,useState} from "react";
export function useRequest<T>(load:(signal:AbortSignal)=>Promise<T>,revision=0,keepRows=false){
  const [state,setState]=useState<{data?:T;error?:string;loading:boolean}>({loading:true});
  useEffect(()=>{
    const controller=new AbortController();
    // Keep the rows already on screen while a reload runs: a status flip must never blank the list
    // (that is what made every session change look like a whole-list refresh).
    setState(previous=>keepRows&&previous.data?{data:previous.data,loading:true}:{loading:true});
    void load(controller.signal).then(data=>{if(!controller.signal.aborted)setState({data,loading:false});},error=>{
      if(!controller.signal.aborted)setState({error:error instanceof Error?error.message:String(error),loading:false});
    });
    return()=>controller.abort();
  },[load,revision,keepRows]);
  return state;
}
