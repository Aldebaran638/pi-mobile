// Only an open ideas panel subscribes to private replies. No chat or task state receives these notes.
import {create} from "zustand";
import {ideaSchema,type Ideas,type ServerMessage,type ClientMessage} from "../domain/protocol";

type Reply=Extract<ServerMessage,{type:"ideas-result"|"ideas-changed"}>;
type Send=(message:ClientMessage)=>boolean;
type State={file:string;data?:Ideas;dirty:boolean;error?:string;request?:string;remote?:Ideas};
export const useIdeas=create<State>(()=>({file:"",dirty:false}));
const key=(file:string)=>`private-ideas:${file}`;
const set=useIdeas.setState;
// A reconnect may remount the whole chat. Restore queued notes only after the session hello.
export function resumeIdeas(file:string,send:Send){
  try{
    const value=localStorage.getItem(key(file));
    if(value&&JSON.parse(value).dirty===true)openIdeas(file,send);
  }catch{return;}
}
export function openIdeas(file:string,send:Send){
  let data:Ideas|undefined,dirty=false;
  try{
    const saved=localStorage.getItem(key(file));
    if(saved){const cached=JSON.parse(saved);data=ideaSchema.parse(cached.data);dirty=cached.dirty===true;}
  }catch{set({file,dirty:false,error:"本机记录无法读取，请核对浏览器存储"},true);return;}
  set({file,data,dirty},true);
  syncIdeas(send);
}
export function syncIdeas(send:Send){
  const {file,dirty,data,remote}=useIdeas.getState();
  if(!file||remote||useIdeas.getState().request)return;
  const requestId=`idea-${Date.now()}-${Math.random()}`;
  set({request:requestId,error:undefined});
  const sent=dirty&&data?send({type:"ideas-save",sessionFile:file,requestId,change:data}):send({type:"ideas-get",sessionFile:file,requestId});
  if(!sent)set({request:undefined,error:"离线 · 仅本机可见"});
  else setTimeout(()=>{if(useIdeas.getState().request===requestId)set({request:undefined,error:"同步未确认，请重试"});},10000);
}
export function storeIdeas(data:Ideas,dirty:boolean){
  const {file}=useIdeas.getState();
  try{localStorage.setItem(key(file),JSON.stringify({data,dirty}));}
  catch{set({error:"本机存储不足，未保存"});return false;}
  set({data,dirty,request:undefined,error:undefined,remote:undefined});return true;
}
export function receiveIdeas(message:Reply,send:Send){
  const current=useIdeas.getState();
  if(current.file!==message.sessionFile)return;
  if(message.type==="ideas-changed"){
    if(!current.request&&!current.dirty&&current.data?.revision!==message.revision)syncIdeas(send);
    return;
  }
  if(message.requestId!==current.request)return;
  if(message.snapshot){
    if(current.dirty&&current.error){
      const items=current.data?.items;
      if(items&&items.length===message.snapshot.items.length&&items.every((row,i)=>row.id===message.snapshot?.items[i]?.id&&row.text===message.snapshot.items[i]?.text&&row.done===message.snapshot.items[i]?.done)){
        storeIdeas(message.snapshot,false);return;
      }
      set({remote:message.snapshot,request:undefined});return;
    }
    storeIdeas(message.snapshot,false);return;
  }
  set({error:message.error??"同步失败",request:undefined});
  if(current.dirty&&message.error?.includes("未覆盖")){
    const requestId=`check-${message.requestId}`;
    if(send({type:"ideas-get",sessionFile:current.file,requestId}))set({request:requestId});
  }
}
