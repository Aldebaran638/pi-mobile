import {useMemo} from "react";
import {projectFlow,isProcess,type FlowNode} from "../../domain/projectFlow";
import type {Chat} from "../../domain/chatModel";
import {MarkdownView} from "./MarkdownView";
import {ProcessBox} from "./ProcessBox";
import {BashCard,ToolCard} from "./ToolCard";
import {CustomCard,RetryCard,SummaryCard,ThinkingBlock,UserMessage} from "./ChatCards";
import {LoadBodyButton} from "./DeferredBody";
import {MessageActions} from "./MessageActions";
import {useChatStore} from "../../store/stores";

function Node({item,sessionFile,retry,retryFrom,pendingUser,deliveries}:{item:FlowNode;sessionFile:string;retry:Chat["retry"];retryFrom?:string;pendingUser?:string;deliveries:Record<string,string>}){
  const deliveryFor=(path:string)=>{const id="historyId" in item?item.historyId:undefined;return deliveries[`${id??item.id}|${path}`];};
  const inlineMeta=item.detailMeta??("meta" in item?item.meta:undefined);
  const inlineTimestamp=item.detailTimestamp??("timestamp" in item?item.timestamp:undefined);
  const withInlineDetail=(node:React.ReactNode)=>item.detailAnchorId
    ?<div className="process-detail-host">{node}<MessageActions inline detailOnly id={item.detailAnchorId} timestamp={inlineTimestamp} meta={inlineMeta}/></div>
    :node;
  switch(item.kind){
    case "body":return <article className={`assistant-bubble${item.streaming?" streaming":""}`}>
      <MarkdownView source={item.text} sessionFile={sessionFile} deliveryFor={deliveryFor}/>
      {!item.streaming&&item.detailAnchorId&&<MessageActions id={item.detailAnchorId} text={item.text} timestamp={item.timestamp} meta={item.meta} retryFrom={retryFrom}/>}
    </article>;
    case "user":return <UserMessage item={item} sessionFile={sessionFile} pending={!!pendingUser&&item.historyId===pendingUser}/>;
    case "thinking":return withInlineDetail(<ThinkingBlock {...item} sessionFile={sessionFile}/>);
    case "tool":return withInlineDetail(<ToolCard tool={item} sessionFile={sessionFile}/>);
    case "bash":return withInlineDetail(<BashCard item={item} sessionFile={sessionFile}/>);
    case "compaction":case "branch":return <SummaryCard branch={item.kind==="branch"} summary={item.summary} tokens={item.tokensBefore} sessionFile={sessionFile} historyId={item.historyId} bodyDeferred={item.bodyDeferred} deferredBytes={item.deferredBytes}/>;
    case "custom":return <CustomCard item={item} sessionFile={sessionFile}/>;
    case "bodyDeferred":return withInlineDetail(<LoadBodyButton historyId={item.historyId} sessionFile={sessionFile} bytes={item.bytes} label="回复正文"/>);
    case "errors":return withInlineDetail(<RetryCard errors={item.errors} {...retry}/>);
    case "system":return <div className={`sys ${item.tone}`} data-tone={item.tone==="warn"?"warn":item.tone==="error"?"err":"neutral"} role="status">
      {item.bodyDeferred?<LoadBodyButton historyId={item.historyId} sessionFile={sessionFile} bytes={item.deferredBytes} label="系统内容"/>:item.tone==="terminal"?<pre>{item.text}</pre>:item.text}
    </div>;
  }
}
// 一轮里用户真正输入的文字；用户消息本身可能是 level 行，所以要跨行记住上一条。
function userText(node:FlowNode|undefined):string|undefined {
  if(!node||!("text" in node)||node.kind!=="user")return undefined;
  // Retry resends what the user typed, including any skill command the chip stands for.
  const text=node.raw??node.text;
  return text.trim()?text:undefined;
}
export function MessageList({chat,sessionFile,holdAnchor}:{chat:Chat;sessionFile:string;holdAnchor:(el:HTMLElement)=>()=>void}){
  const flow=useMemo(()=>projectFlow(chat.items,chat.streaming),[chat.items,chat.streaming]);
  // 每一行「重试」要重发的内容：该行的用户输入，没有就沿用上一条用户消息
  const retryByRow=useMemo(()=>{
    let last:string|undefined;
    return flow.map(row=>{
      const own=row.kind==="level"?userText(row.node):row.nodes.map(userText).find(Boolean);
      if(own)last=own;
      return last;
    });
  },[flow]);
  // retryFrom：同一轮里用户真正输入的文字（重试就是把这段再发一次）
  const latest=flow.at(-1);
  const retryId=chat.retry&&latest?.kind==="turn"?latest.nodes.find(node=>node.kind==="errors")?.id:undefined;
  const deliveries=useChatStore(s=>s.deliveries);
  const render=(item:FlowNode,retryFrom?:string)=><Node key={item.id} item={item} sessionFile={sessionFile} retry={item.id===retryId?chat.retry:undefined} retryFrom={retryFrom} pendingUser={chat.streaming?undefined:chat.pendingUser} deliveries={deliveries}/>;
  // data-enter 只落在实时新增的条目上，历史快照与切换会话渲染时没有这个标记，因此不会重播入场动画。
  const slot=(item:FlowNode,retryFrom?:string)=><div className="flow-node" key={item.id} data-enter={item.enter}>{render(item,retryFrom)}</div>;
  return <>{flow.map((row,index)=>{
    const retryFrom=retryByRow[index];
    if(row.kind==="level")return <div className="flow-node" key={row.id} data-flow data-enter={row.node.enter}>{render(row.node,retryFrom)}</div>;
    const blocks:{id:string;process:boolean;items:FlowNode[]}[]=[];
    for(const item of row.nodes){
      const prior=blocks.at(-1), process=isProcess(item);
      if(prior&&process&&prior.process)prior.items.push(item);else blocks.push({id:item.id,process,items:[item]});
    }
    return <section className="turn" data-flow key={row.id}>{blocks.map((block,i)=>{
      if(!block.process)return block.items.map(item=>slot(item,retryFrom));
      // 过程块整体也走同一个缓入壳：否则第一帧 .process-toggle 的 34px 会瞬间撑开，块突然跳一下。
      return <div className="flow-node" key={block.id} data-enter={block.items[0]?.enter}>
        <ProcessBox id={`process:${block.id}`} nodes={block.items} settled={row.settled||i<blocks.length-1} holdAnchor={holdAnchor}>{block.items.map(item=>render(item,retryFrom))}</ProcessBox>
      </div>;
    })}</section>;
  })}</>;
}
