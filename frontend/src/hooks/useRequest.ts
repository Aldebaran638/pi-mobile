import {useEffect,useState} from "react";
export function useRequest<T>(load:(signal:AbortSignal)=>Promise<T>,revision=0){
  const [state,setState]=useState<{data?:T;error?:string;loading:boolean}>({loading:true});
  useEffect(()=>{
    const controller=new AbortController();
    setState({loading:true});
    void load(controller.signal).then(data=>{if(!controller.signal.aborted)setState({data,loading:false});},error=>{
      if(!controller.signal.aborted)setState({error:error instanceof Error?error.message:String(error),loading:false});
    });
    return()=>controller.abort();
  },[load,revision]);
  return state;
}
