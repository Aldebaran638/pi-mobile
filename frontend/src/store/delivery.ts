// Keep the submitted copy separate from the next draft, including while the phone reconnects.
import {create} from "zustand";
import type {ClientMessage,ServerMessage} from "../domain/protocol";
import {persistDraft,persistedDraft} from "./draftPersistence";
import {clearDraft,notify,readDraft,setDraft,useChatStore,type Draft} from "./stores";

type Send=(message:ClientMessage)=>boolean;
type Pending=Draft & {messageId:string};
type Delivery={input:Pending;state:"saving"|"sending"|"checking"|"missing"|"unknown"};
export const useDelivery=create<Record<string,Delivery|undefined>>(()=>({}));
const timers=new Map<string,ReturnType<typeof setTimeout>>();
const key=(file:string)=>`pending:${file}`;
const current=(file:string)=>useDelivery.getState()[file];

function wait(file:string,input:Pending,state:"sending"|"checking"){
  clearTimeout(timers.get(file));
  useDelivery.setState({[file]:{input,state}});
  timers.set(file,setTimeout(()=>{
    if(current(file)?.input===input)useDelivery.setState({[file]:{input,state:"unknown"}});
    timers.delete(file);
  },10000));
}

export function checkDelivery(file:string,send:Send){
  const row=current(file);
  if(!row||row.state==="saving")return;
  wait(file,row.input,"checking");
  send({type:"prompt-status",sessionFile:file,messageId:row.input.messageId});
}

export async function restoreDelivery(file:string,send:Send){
  const saved=await persistedDraft(key(file));
  if(!current(file)&&saved?.messageId){
    useDelivery.setState({[file]:{input:{...saved,messageId:saved.messageId},state:"unknown"}});
  }
  checkDelivery(file,send);
}

export function receipt({sessionFile:file,messageId,status}:Extract<ServerMessage,{type:"prompt-receipt"}>){
  const row=current(file);
  if(!row||row.input.messageId!==messageId)return;
  if(status==="pending")return;
  clearTimeout(timers.get(file));timers.delete(file);
  if(status!=="saved"){
    useDelivery.setState({[file]:{input:row.input,state:status}});
    return;
  }
  useDelivery.setState({[file]:undefined});
  if(readDraft(file).messageId===messageId)clearDraft(file);
  void persistDraft(key(file),{text:"",files:[],bang:0});
  if(useChatStore.getState().session?.sessionFile===file)useChatStore.setState(s=>({sent:s.sent+1}));
}

export async function deliver(file:string,send:Send,queue?:Pending["queue"],discussion?:string){
  const prior=current(file);
  if(prior){
    if(!discussion&&prior.state==="missing"&&readDraft(file).messageId===prior.input.messageId)retryDelivery(file,send);
    else notify("请先核对上一条消息，当前草稿已保留");
    return;
  }
  const draft:Draft=discussion?{text:discussion,files:[],bang:0}:readDraft(file);
  // getRandomValues also works on local-network HTTP, unlike randomUUID.
  const messageId=draft.messageId??Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,"0")).join("");
  const input={...draft,messageId,queue:draft.messageId?draft.queue:queue};
  useDelivery.setState({[file]:{input,state:"saving"}});
  if(!discussion)setDraft(file,input);
  if(!await persistDraft(key(file),input)){
    useDelivery.setState({[file]:undefined});
    notify("无法保存待发消息，未发送。请检查浏览器存储空间");return;
  }
  transmit(file,input,send);
  return true;
}

function transmit(file:string,input:Pending,send:Send){
  wait(file,input,"sending");
  if(useChatStore.getState().session?.sessionFile!==file||!send({...input,type:"prompt",sessionFile:file})){
    useDelivery.setState({[file]:{input,state:"unknown"}});
  }
}

export function retryDelivery(file:string,send:Send){
  const row=current(file);
  if(row?.state==="missing")transmit(file,row.input,send);
}

export function discardDelivery(file:string){
  const row=current(file);
  if(row?.state!=="missing")return;
  if(readDraft(file).messageId===row.input.messageId)setDraft(file,{});
  useDelivery.setState({[file]:undefined});
  void persistDraft(key(file),{text:"",files:[],bang:0});
}
