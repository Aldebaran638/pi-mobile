import {type ChatItem,type Tool,toolId} from "./chatModel";
type Assistant=Extract<ChatItem,{kind:"assistant"}>;
type AssistantMeta={model?:string;provider?:string;usage?:unknown;stopReason?:string;errorMessage?:string};
type TextPart={id:string;kind:"body"|"thinking";text:string;streaming:boolean;memory:string;enter?:"live";timestamp?:number;meta?:AssistantMeta};
export type FlowNode=(Exclude<ChatItem,Assistant>|TextPart|{kind:"errors";id:string;errors:string[]}|{kind:"bodyDeferred";id:string;historyId:string;bytes?:number})&{enter?:"live"};
export type Flow = {kind:"turn";id:string;nodes:FlowNode[];settled:boolean}|{kind:"level";id:string;node:FlowNode};
export const isProcess=(item:FlowNode)=>item.kind==="tool"||item.kind==="thinking";

export function projectFlow(items:ChatItem[],streaming:boolean):Flow[]{
  const output:Flow[]=[];
  const seen=new Set<string>();
  const tools=new Map(items.flatMap(item=>item.kind==="tool"?[[item.id,item] as const]:[]));
  const nested=new Map<string,Tool[]>();
  for(const tool of tools.values())if(tool.parentToolCallId){
    const group=nested.get(tool.parentToolCallId)??[];group.push(tool);nested.set(tool.parentToolCallId,group);
  }
  const mentioned=new Set(items.flatMap(item=>item.kind==="assistant"?item.parts.flatMap(part=>part.type==="toolCall"?[part.toolCallId]:[]):[]));
  let turn:Extract<Flow,{kind:"turn"}>|undefined;
  let turnOwner:string|undefined;
  let continueTurn=false;
  let errors:string[]=[];
  let empty:Assistant|undefined;
  function settle(){
    if(turn && !turn.nodes.length&&empty && !errors.length)turn.nodes.push({kind:"body",id:`${empty.id}:empty`,text:"(空回复)",streaming:false,enter:empty.enter,memory:""});
    if(turn&&!turn.nodes.length)output.splice(output.indexOf(turn),1);
    turn=undefined;continueTurn=false;errors=[];empty=undefined;
  }
  function ensure(id:string){
    if(!turn){turn={kind:"turn",id:`turn:${turnOwner??id}`,nodes:[],settled:false};output.push(turn);}
    return turn;
  }
  function emitTool(tool:Tool){
    if(seen.has(tool.id))return;seen.add(tool.id);ensure(tool.id).nodes.push(tool);
    for(const child of nested.get(tool.toolCallId)??[])emitTool(child);
  }
  for(const item of items){
    if(item.kind==="assistant"){
      const target=ensure(item.id);
      if(!item.isStreaming && !item.parts.some(part=>part.type==="toolCall" || part.text.trim()) && item.stopReason!=="toolUse")empty=item;
      for(const [i,part] of item.parts.entries()){
        if(part.type==="toolCall"){
          const id=toolId(part.toolCallId),known=tools.get(id);
          // enter 必须跟着走：toolcall_end 早于 tool_execution_start 时先由这里现造节点，
          // 漏了标记就会先无动画蹦出来、几毫秒后补上标记再重播一次入场。
          emitTool(known
            ? {...known,args:known.args??part.args,enter:known.enter??item.enter}
            : {kind:"tool",id,toolCallId:part.toolCallId,name:part.toolName,args:part.args,parentToolCallId:part.parentToolCallId,output:"",status:"running",animate:item.isStreaming,enter:item.enter});
        }else if(part.text){
          const partKey=part.contentIndex??i;
          target.nodes.push({kind:part.type==="thinking"?"thinking":"body",id:`${item.id}:${partKey}`,text:part.text,streaming:item.isStreaming,enter:item.enter,timestamp:item.timestamp,meta:{model:item.model,provider:item.provider,usage:item.usage,stopReason:item.stopReason,errorMessage:item.errorMessage},memory:`${item.timestamp??item.id}:${partKey}`});
        }
      }
      if(item.bodyDeferred && item.historyId){
        const prior=target.nodes.find(node=>node.kind==="bodyDeferred");
        target.nodes=target.nodes.filter(node=>node.kind!=="bodyDeferred");
        target.nodes.push({kind:"bodyDeferred",id:`${item.id}:body`,historyId:item.historyId,bytes:item.deferredBytes,enter:prior?.enter??item.enter});
      }
      if(item.stopReason==="error"||item.stopReason==="aborted"){
        errors=[...errors,item.errorMessage??item.stopReason];
        // 错误是重建成同一个 id 的节点：保留已有标记，后续历史条目才不会抹掉首次的入场标记
        const prior=target.nodes.find(node=>node.kind==="errors");
        target.nodes=target.nodes.filter(node=>node.kind!=="errors");
        target.nodes.push({kind:"errors",id:`${target.id}:errors`,errors,enter:prior?.enter??item.enter});
        // 自动重试不会追加用户消息。失败后收到新的用户输入，必须另起一轮。
        continueTurn=false;
      }else if(item.stopReason==="length"){
        if(!target.nodes.length)target.nodes.push({kind:"body",id:`${item.id}:empty`,text:"(空回复)",streaming:false,enter:item.enter,memory:""});
        target.nodes.push({kind:"system",id:`${item.id}:error`,tone:"warn",text:item.errorMessage??"回复因长度上限结束",enter:item.enter});continueTurn=false;
      }else continueTurn=item.isStreaming||item.stopReason==="toolUse";
    }else if(item.kind==="tool"){
      if(mentioned.has(item.toolCallId)||item.parentToolCallId&&tools.has(toolId(item.parentToolCallId)))continue;
      emitTool(item);
    }else if(item.kind==="user"){
      if(turn&&continueTurn)turn.nodes.push(item);
      else{settle();turnOwner=item.id;output.push({kind:"level",id:item.id,node:item});}
    }else if(item.kind==="compaction"||item.kind==="branch"){
      settle();turnOwner=undefined;output.push({kind:"level",id:item.id,node:item});
    }else if(turn)turn.nodes.push(item);
    else output.push({kind:"level",id:item.id,node:item});
  }
  const active=turn;
  if(!streaming)settle();
  for(const flow of output)if(flow.kind==="turn")flow.settled=flow!==active||!streaming;
  return output;
}
