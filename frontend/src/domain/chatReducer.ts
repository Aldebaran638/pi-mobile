import type { AgentEvent, Hello, HistoryItem, ServerMessage } from "./protocol";
import {type Chat, type ChatItem, type Part, emptyChat, historyToItems, number, object, queueFrom, text, toolId} from "./chatModel";
import {agentItem, contentParts, toolOutput} from "./agentMessages";

type BashFrame = Extract<ServerMessage,{type:"bash_start"|"bash_chunk"|"bash_result"}>;
export type ChatAction = {type:"snapshot";hello:Hello}|{type:"older";history:HistoryItem[]}
  |{type:"hydrate";item:HistoryItem}|{type:"event";event:AgentEvent}|{type:"bash";frame:BashFrame}|{type:"notice";text:string;tone:string};

const nextId=(chat:Chat)=>`live:${chat.serial+1}`;
function put(chat:Chat,item:ChatItem,match=(old:ChatItem)=>old.id===item.id):Chat {
  const index=chat.items.findLastIndex(match);
  return {...chat,serial:index<0?chat.serial+1:chat.serial,items:index<0?[...chat.items,item]:chat.items.map((old,i)=>i===index?item:old)};
}
function incoming(chat:Chat, item:ChatItem):Chat {
  if(item.kind==="tool"){
    const prior=chat.items.findLast(x=>x.id===item.id && x.kind==="tool");
    if(prior?.kind==="tool")item={...item,args:item.args ?? prior.args,parentToolCallId:item.parentToolCallId ?? prior.parentToolCallId,
      animate:item.animate||prior.animate,status:item.status==="running" && prior.status!=="running" ? prior.status:item.status,
      output:item.status==="running" && prior.status!=="running" ? prior.output:item.output,historyId:item.historyId??prior.historyId};
  }
  if(item.kind==="compaction"||item.kind==="branch"){
    const last=chat.items.at(-1);
    if(last && last.kind===item.kind && last.summary===item.summary && last.tokensBefore===item.tokensBefore)return chat;
  }
  return put(chat,item);
}
function extend(chat:Chat,history:HistoryItem[]) {
  return history.flatMap(historyToItems).reduce(incoming,chat);
}
function current(chat:Chat) {
  const item=chat.items.findLast(x=>x.id===chat.activeAssistant);
  return item?.kind==="assistant" ? item : undefined;
}
function updatePart(parts:Part[],next:Part){
  const index=parts.findIndex(p=>p.contentIndex===next.contentIndex);
  return index<0 ? [...parts,next].sort((a,b)=>(a.contentIndex??0)-(b.contentIndex??0)) : parts.map((p,i)=>i===index?next:p);
}
function delta(chat:Chat,event:AgentEvent):Chat {
  const evt=object(event.assistantMessageEvent);
  const index=number(evt?.contentIndex);
  if(index===undefined||!evt)return chat;
  let part:Part|undefined;
  const item=current(chat);
  if(evt.type==="text_delta"||evt.type==="thinking_delta"){
    const type=evt.type==="text_delta"?"text":"thinking";
    const old=item?.parts.find(p=>p.contentIndex===index);
    const partial=contentParts(object(evt.partial)?.content).find(p=>p.contentIndex===index);
    part={type,text:partial && partial.type===type ? partial.text : (old?.type===type?old.text:"")+text(evt.delta),contentIndex:index};
  }else if(evt.type==="text_end"||evt.type==="thinking_end"){
    part={type:evt.type==="text_end"?"text":"thinking",contentIndex:index,text:text(evt.content)};
  }else if(evt.type==="toolcall_end"){
    const call=object(evt.toolCall);
    if(typeof call?.id==="string"&&typeof call.name==="string")part={type:"toolCall",toolCallId:call.id,toolName:call.name,args:call.arguments,parentToolCallId:text(call.parentToolCallId)||undefined,contentIndex:index};
  }
  if(!part)return chat;
  const assistant=item??{kind:"assistant" as const,id:nextId(chat),parts:[],isStreaming:true,timestamp:number(object(event.message)?.timestamp),enter:"live" as const};
  return {...put(chat,{...assistant,parts:updatePart(assistant.parts,part)}),activeAssistant:assistant.id};
}
function toolEvent(chat:Chat,ev:AgentEvent):Chat {
  if(typeof ev.toolCallId!=="string")return chat;
  const id=toolId(ev.toolCallId), prior=chat.items.findLast(x=>x.id===id);
  const existing=prior?.kind==="tool"?prior:undefined;
  const result=ev.type==="tool_execution_end"?ev.result:ev.partialResult;
  return incoming(chat,{...existing,id,kind:"tool",toolCallId:ev.toolCallId,name:text(ev.toolName)||existing?.name||"工具",
    args:ev.args??existing?.args,parentToolCallId:text(ev.parentToolCallId)||existing?.parentToolCallId,output:result===undefined?existing?.output??"":toolOutput(result),
    details:object(result)?.details??existing?.details,animate:true,enter:"live",status:ev.type==="tool_execution_end"?(ev.isError===true?"error":"ok"):"running"});
}
function customEntry(chat:Chat,raw:unknown):Chat {
  const e=object(raw);if(!e)return chat;
  const id=typeof e.id==="string"?`history:${e.id}`:nextId(chat);
  if(e.type==="compaction"||e.type==="branch_summary")return incoming(chat,{id,kind:e.type==="compaction"?"compaction":"branch",summary:text(e.summary),tokensBefore:number(e.tokensBefore),enter:"live"});
  if(e.type==="custom_message"&&e.display===true)return put(chat,{id,kind:"custom",customType:text(e.customType),text:typeof e.content==="string"?e.content:toolOutput({content:e.content}),enter:"live"});
  if(e.type==="label"&&e.label)return put(chat,{id,kind:"system",tone:"label",text:`📌 ${text(e.label)}`,enter:"live"});
  if(e.type==="model_change")return put(chat,{id,kind:"system",tone:"info",text:`Model → ${text(e.provider)}/${text(e.modelId)}`,enter:"live"});
  return chat;
}
function onEvent(chat:Chat,event:AgentEvent):Chat {
  switch(event.type){
    case "agent_start":return {...chat,streaming:true,pendingUser:undefined};
    case "agent_settled":return {...chat,streaming:false,retry:undefined,activeAssistant:undefined};
    case "message_start":case "message_end":{
      const start=event.type==="message_start";
      const raw=agentItem(nextId(chat),event.message,!start&&typeof event.historyId==="string"?event.historyId:undefined);
      if(!raw)return chat;
      const candidate:ChatItem={...raw,enter:"live"};
      if(start&&(candidate.kind==="assistant"||candidate.kind==="user"))chat={...chat,pendingUser:undefined};
      if(candidate.kind==="assistant"){
        const existing=current(chat);
        if(start&&existing && (existing.timestamp===candidate.timestamp || existing.timestamp===undefined))return chat;
        const item={...candidate,id:(!start&&existing)?existing.id:candidate.id,isStreaming:start,
          ...(!candidate.historyId&&existing?.historyId?{historyId:existing.historyId}:{})};
        return {...put(chat,item),activeAssistant:start?item.id:undefined};
      }
      if(candidate.kind==="tool"&&!start)return incoming(chat,candidate);
      if(candidate.kind==="bash")return chat; // `bash_*` is its live wire path
      return start ? incoming(chat,candidate) : chat;
    }
    case "message_update":return delta(chat,event);
    case "tool_execution_start":case "tool_execution_update":case "tool_execution_end":return toolEvent(chat,event);
    case "queue_update":return {...chat,queue:queueFrom(event)};
    case "compaction_end":{
      const result=object(event.result);
      return typeof result?.summary==="string" && !event.aborted && !event.errorMessage ? incoming(chat,{kind:"compaction",id:nextId(chat),summary:result.summary,tokensBefore:number(result.tokensBefore),enter:"live"}) : chat;
    }
    case "entry_appended":return customEntry(chat,event.entry);
    case "custom_message":return customEntry(chat,event);
    case "auto_retry_start":return {...chat,retry:{attempt:number(event.attempt)??0,maxAttempts:number(event.maxAttempts)??0}};
    case "auto_retry_end":return event.success?{...chat,retry:undefined}:chatReducer({...chat,retry:undefined},{type:"notice",tone:"warn",text:`重试失败：${text(event.finalError)}`});
    case "summarization_retry_scheduled":return chatReducer(chat,{type:"notice",tone:"warn",text:`摘要重试 ${text(String(event.attempt))}/${String(event.maxAttempts)}`});
    default:return chat;
  }
}
function onBash(chat:Chat,frame:BashFrame):Chat {
  if(frame.type==="bash_start")return put(chat,{id:nextId(chat),kind:"bash",command:frame.command,excluded:frame.excluded,output:"",status:"running",enter:"live"});
  const item=chat.items.findLast(item=>item.kind==="bash" && item.status==="running");
  if(item?.kind!=="bash")return chat;
  if(frame.type==="bash_chunk")return put(chat,{...item,output:item.output+frame.chunk});
  return put(chat,{...item,output:frame.output,exitCode:frame.exitCode,cancelled:frame.cancelled,truncated:frame.truncated,status:frame.cancelled||!!frame.exitCode?"error":"ok"});
}
export function chatReducer(chat:Chat,action:ChatAction):Chat {
  switch(action.type){
    case "snapshot":{
      const {hello}=action;
      const restored=hello.history===null?chat:extend(emptyChat(),hello.history);
      // 队列只靠 queue_update 事件增量更新，刷新后要由 hello 的快照补回来
      const base={...restored,streaming:hello.state.streaming,queue:hello.queue?queueFrom(hello.queue):chat.queue,pendingUser:hello.state.streaming||hello.state.compacting||hello.liveTail?undefined:hello.pendingUser};
      if(!hello.liveTail)return base;
      const id=nextId(base);
      return {...put(base,{id,kind:"assistant",parts:hello.liveTail.parts.map((p,i)=>({...p,contentIndex:p.contentIndex??i})),timestamp:hello.liveTail.timestamp,isStreaming:true}),activeAssistant:id};
    }
    case "older":{
      const existing=new Set(chat.items.flatMap(item=>item.historyId?[item.historyId]:[]));
      const older=extend(emptyChat(),action.history.filter(item=>!existing.has(item.historyId)));
      const ids=new Set(chat.items.map(item=>item.id));
      return {...chat,items:[...older.items.filter(item=>!ids.has(item.id)),...chat.items]};
    }
    case "hydrate":{
      const hydrated=historyToItems(action.item);
      return {...chat,items:chat.items.flatMap(item=>item.historyId===action.item.historyId?hydrated:[item])};
    }
    case "event":return onEvent(chat,action.event);
    case "bash":return onBash(chat,action.frame);
    case "notice":return put(chat,{id:nextId(chat),kind:"system",tone:action.tone,text:action.text,enter:"live"});
  }
}
