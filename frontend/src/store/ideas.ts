// Only an open ideas panel subscribes to private replies. The pool belongs to the directory: the cwd is
// the key, so two sessions in one project share it, and the sessionFile only routes the reply back.
import {create} from "zustand";
import {ideaSchema,type Ideas,type ServerMessage,type ClientMessage} from "../domain/protocol";

type Reply=Extract<ServerMessage,{type:"ideas-result"|"ideas-changed"}>;
type Send=(message:ClientMessage)=>boolean;
type State={cwd:string;sessionFile:string;data?:Ideas;dirty:boolean;error?:string;request?:string;remote?:Ideas};
export const useIdeas=create<State>(()=>({cwd:"",sessionFile:"",dirty:false}));
const key=(cwd:string)=>`private-ideas:${cwd}`;
const set=useIdeas.setState;
// A reconnect may remount the whole chat. Restore queued notes only after the session hello.
export function resumeIdeas(cwd:string,sessionFile:string,send:Send){
  try{
    const value=localStorage.getItem(key(cwd));
    if(value&&JSON.parse(value).dirty===true)openIdeas(cwd,sessionFile,send);
  }catch{return;}
}
export function openIdeas(cwd:string,sessionFile:string,send:Send){
  let data:Ideas|undefined,dirty=false;
  try{
    const saved=localStorage.getItem(key(cwd));
    if(saved){const cached=JSON.parse(saved);data=ideaSchema.parse(cached.data);dirty=cached.dirty===true;}
  }catch{set({cwd,sessionFile,dirty:false,error:"本机记录无法读取，请核对浏览器存储"},true);return;}
  set({cwd,sessionFile,data,dirty},true);
  syncIdeas(send);
}
export function syncIdeas(send:Send){
  const {cwd,sessionFile,dirty,data,remote}=useIdeas.getState();
  if(!cwd||!sessionFile||remote||useIdeas.getState().request)return;
  const requestId=`idea-${Date.now()}-${Math.random()}`;
  set({request:requestId,error:undefined});
  const sent=dirty&&data
    ?send({type:"ideas-save",cwd,sessionFile,requestId,change:data})
    :send({type:"ideas-get",cwd,sessionFile,requestId});
  if(!sent)set({request:undefined,error:"离线 · 仅本机可见"});
  else setTimeout(()=>{if(useIdeas.getState().request===requestId)set({request:undefined,error:"同步未确认，请重试"});},10000);
}
export function storeIdeas(data:Ideas,dirty:boolean,owner?:string){
  const cwd=owner||useIdeas.getState().cwd;
  try{localStorage.setItem(key(cwd),JSON.stringify({data,dirty}));}
  catch{set({error:"本机存储不足，未保存"});return false;}
  set({data,dirty,request:undefined,error:undefined,remote:undefined});return true;
}
export function receiveIdeas(message:Reply,send:Send){
  const current=useIdeas.getState();
  // 面板重挂载会先清空 store，回执可能正好落在这个缝里：目录只作附加校验，
  // 真正的归属靠 requestId 与 sessionFile，落盘目录用回执里的 cwd。
  if(current.cwd&&current.cwd!==message.cwd)return;
  if(message.type==="ideas-changed"){
    if(!current.request&&!current.dirty&&current.data?.revision!==message.revision)syncIdeas(send);
    return;
  }
  if(message.requestId!==current.request)return;
  if(message.snapshot){
    if(current.dirty&&current.error){
      const items=current.data?.items;
      if(items&&items.length===message.snapshot.items.length&&items.every((row,i)=>row.id===message.snapshot?.items[i]?.id&&row.text===message.snapshot.items[i]?.text&&row.done===message.snapshot.items[i]?.done)){
        storeIdeas(message.snapshot,false,message.cwd);return;
      }
      set({remote:message.snapshot,request:undefined});return;
    }
    storeIdeas(message.snapshot,false,message.cwd);return;
  }
  set({error:message.error??"同步失败",request:undefined});
  if(current.dirty&&message.error?.includes("未覆盖")){
    const requestId=`check-${message.requestId}`;
    if(send({type:"ideas-get",cwd:current.cwd,sessionFile:current.sessionFile,requestId}))set({request:requestId});
  }
}