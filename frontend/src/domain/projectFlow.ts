import {type ChatItem,type Tool,toolId} from "./chatModel";
type Assistant=Extract<ChatItem,{kind:"assistant"}>;
export type AssistantMeta={model?:string;provider?:string;usage?:unknown;stopReason?:string;errorMessage?:string};
type BaseFlow={enter?:"live";requestId?:string;detailAnchorId?:string};
type TextPart={id:string;kind:"body"|"thinking";text:string;streaming:boolean;memory:string;timestamp?:number;meta?:AssistantMeta};
export type RequestDetailNode={kind:"requestDetail";id:string;requestId:string;detailAnchorId:string;timestamp?:number;meta?:AssistantMeta};
export type FlowNode=(Exclude<ChatItem,Assistant>|TextPart|{kind:"errors";id:string;errors:string[]}|{kind:"bodyDeferred";id:string;historyId:string;bytes?:number}|RequestDetailNode)&BaseFlow;
export type RequestSegment={id:string;requestId:string;detailAnchorId:string;hasBody:boolean;complete:boolean;timestamp?:number;meta:AssistantMeta;nodes:FlowNode[]};
export type Flow = {kind:"turn";id:string;nodes:FlowNode[];segments:RequestSegment[];settled:boolean}|{kind:"level";id:string;node:FlowNode};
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
  let empty:{item:Assistant;segment:RequestSegment}|undefined;
  let activeSegment:RequestSegment|undefined;
  function ensure(id:string){
    if(!turn){turn={kind:"turn",id:`turn:${turnOwner??id}`,nodes:[],segments:[],settled:false};output.push(turn);}
    return turn;
  }
  function addNode(node:FlowNode,segment:RequestSegment|undefined=activeSegment){
    const target=ensure(node.id);
    const marked:FlowNode=segment?{...node,requestId:segment.requestId}:node;
    if(segment){
      if(marked.kind==="body")segment.hasBody=true;
      segment.nodes.push(marked);
    }
    target.nodes.push(marked);
    return marked;
  }
  function removeNode(node:FlowNode){
    if(!turn)return;
    turn.nodes=turn.nodes.filter(item=>item!==node);
    for(const segment of turn.segments){
      const index=segment.nodes.indexOf(node);
      if(index>=0)segment.nodes.splice(index,1);
    }
  }
  function settle(){
    if(turn && !turn.nodes.length&&empty && !errors.length)addNode({kind:"body",id:`${empty.item.id}:empty`,text:"(空回复)",streaming:false,enter:empty.item.enter,memory:""},empty.segment);
    if(turn&&!turn.nodes.length)output.splice(output.indexOf(turn),1);
    turn=undefined;continueTurn=false;errors=[];empty=undefined;activeSegment=undefined;
  }
  function emitTool(tool:Tool){
    if(seen.has(tool.id))return;seen.add(tool.id);
    addNode(tool);
    for(const child of nested.get(tool.toolCallId)??[])emitTool(child);
  }
  for(const item of items){
    if(item.kind==="assistant"){
      const target=ensure(item.id);
      const requestId=item.historyId??item.id;
      const meta:AssistantMeta={model:item.model,provider:item.provider,usage:item.usage,stopReason:item.stopReason,errorMessage:item.errorMessage};
      const segment:RequestSegment={id:`request:${item.id}`,requestId,detailAnchorId:`${requestId}:detail`,
        hasBody:false,complete:!item.isStreaming,timestamp:item.timestamp,meta,nodes:[]};
      target.segments.push(segment);
      activeSegment=segment;
      if(!item.isStreaming && !item.parts.some(part=>part.type==="toolCall" || part.text.trim()) && item.stopReason!=="toolUse")empty={item,segment};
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
          addNode({kind:part.type==="thinking"?"thinking":"body",id:`${item.id}:${partKey}`,text:part.text,streaming:item.isStreaming,enter:item.enter,timestamp:item.timestamp,meta,memory:`${item.timestamp??item.id}:${partKey}`},segment);
        }
      }
      if(item.bodyDeferred && item.historyId){
        const prior=segment.nodes.find(node=>node.kind==="bodyDeferred");
        if(prior)removeNode(prior);
        addNode({kind:"bodyDeferred",id:`${item.id}:body`,historyId:item.historyId,bytes:item.deferredBytes,enter:prior?.enter??item.enter},segment);
      }
      if(item.stopReason==="error"||item.stopReason==="aborted"){
        errors=[...errors,item.errorMessage??item.stopReason];
        // 错误是重建成同一个 id 的节点：保留已有标记，后续历史条目才不会抹掉首次的入场标记
        const prior=target.nodes.find(node=>node.kind==="errors");
        if(prior)removeNode(prior);
        addNode({kind:"errors",id:`${target.id}:errors`,errors,enter:prior?.enter??item.enter},segment);
        // 自动重试不会追加用户消息。失败后收到新的用户输入，必须另起一轮。
        continueTurn=false;
      }else if(item.stopReason==="length"){
        if(!target.nodes.length)addNode({kind:"body",id:`${item.id}:empty`,text:"(空回复)",streaming:false,enter:item.enter,memory:""},segment);
        addNode({kind:"system",id:`${item.id}:error`,tone:"warn",text:item.errorMessage??"回复因长度上限结束",enter:item.enter},segment);continueTurn=false;
      }else continueTurn=item.isStreaming||item.stopReason==="toolUse";
    }else if(item.kind==="tool"){
      if(mentioned.has(item.toolCallId)||item.parentToolCallId&&tools.has(toolId(item.parentToolCallId)))continue;
      emitTool(item);
    }else if(item.kind==="user"){
      if(turn&&continueTurn)addNode(item);
      else{settle();turnOwner=item.id;output.push({kind:"level",id:item.id,node:item});}
    }else if(item.kind==="compaction"||item.kind==="branch"){
      settle();turnOwner=undefined;output.push({kind:"level",id:item.id,node:item});
    }else if(turn)addNode(item);
    else output.push({kind:"level",id:item.id,node:item});
  }
  const active=turn;
  if(!streaming)settle();
  for(const flow of output){
    if(flow.kind!=="turn")continue;
    // 每个已完成的 assistant 请求各自收一个详情锚点：带正文的段沿用正文上的现有操作条，
    // 没有正文的段在段末补一个只带详情的静音行（不带复制/重试）。
    for(const segment of flow.segments){
      if(!segment.complete)continue;
      if(segment.hasBody){
        const body=[...segment.nodes].reverse().find(node=>node.kind==="body");
        if(body)body.detailAnchorId=segment.detailAnchorId;
        continue;
      }
      if(segment.nodes.some(node=>node.kind==="requestDetail"))continue;
      const last=segment.nodes.at(-1);
      const detail:FlowNode={kind:"requestDetail",id:`${segment.id}:detail`,requestId:segment.requestId,detailAnchorId:segment.detailAnchorId,timestamp:segment.timestamp,meta:segment.meta};
      const index=last?flow.nodes.lastIndexOf(last):-1;
      if(index>=0)flow.nodes.splice(index+1,0,detail);else flow.nodes.push(detail);
      segment.nodes.push(detail);
    }
    flow.settled=flow!==active||!streaming;
  }
  return output;
}
