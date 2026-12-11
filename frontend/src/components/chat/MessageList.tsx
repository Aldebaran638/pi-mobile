import {useMemo} from "react";
import {projectFlow,isProcess,type FlowNode} from "../../domain/projectFlow";
import type {Chat} from "../../domain/chatModel";
import {MarkdownView} from "../common/MarkdownView";
import {ProcessBox} from "./ProcessBox";
import {BashCard,ToolCard} from "./ToolCard";
import {CustomCard,DeferredCard,RetryCard,SummaryCard,ThinkingBlock,UserMessage} from "./ChatCards";

function Node({item,sessionFile,retry}:{item:FlowNode;sessionFile:string;retry:Chat["retry"]}){
  switch(item.kind){
    case "body":return <article className={`assistant-bubble${item.streaming?" streaming":""}`}><MarkdownView source={item.text} sessionFile={sessionFile}/></article>;
    case "user":return <UserMessage item={item} sessionFile={sessionFile}/>;
    case "thinking":return <ThinkingBlock {...item} sessionFile={sessionFile}/>;
    case "tool":return <ToolCard tool={item}/>;
    case "bash":return <BashCard item={item}/>;
    case "compaction":case "branch":return <SummaryCard branch={item.kind==="branch"} summary={item.summary} tokens={item.tokensBefore} sessionFile={sessionFile}/>;
    case "custom":return <CustomCard item={item} sessionFile={sessionFile}/>;
    case "deferred":return <DeferredCard item={item} sessionFile={sessionFile}/>;
    case "errors":return <RetryCard errors={item.errors} {...retry}/>;
    case "system":return <div className={`sys ${item.tone}`} role="status">{item.tone==="terminal"?<pre>{item.text}</pre>:item.text}</div>;
  }
}
export function MessageList({chat,sessionFile,holdAnchor}:{chat:Chat;sessionFile:string;holdAnchor:(el:HTMLElement)=>()=>void}){
  const flow=useMemo(()=>projectFlow(chat.items,chat.streaming),[chat.items,chat.streaming]);
  const render=(item:FlowNode)=><Node key={item.id} item={item} sessionFile={sessionFile} retry={chat.retry}/>;
  // data-enter 只落在实时新增的条目上，历史快照与切换会话渲染时没有这个标记，因此不会重播入场动画。
  const slot=(item:FlowNode)=><div className="flow-node" key={item.id} data-enter={item.enter}>{render(item)}</div>;
  return <>{flow.map(row=>{
    if(row.kind==="level")return <div className="flow-node" key={row.id} data-flow data-enter={row.node.enter}>{render(row.node)}</div>;
    const blocks:{id:string;process:boolean;items:FlowNode[]}[]=[];
    for(const item of row.nodes){
      const prior=blocks.at(-1), process=isProcess(item);
      if(prior&&process&&prior.process)prior.items.push(item);else blocks.push({id:item.id,process,items:[item]});
    }
    return <section className="turn" data-flow key={row.id}>{blocks.map((block,i)=>{
      if(!block.process)return block.items.map(slot);
      // 过程块整体也走同一个缓入壳：否则第一帧 .process-toggle 的 34px 会瞬间撑开，块突然跳一下。
      return <div className="flow-node" key={block.id} data-enter={block.items[0]?.enter}>
        <ProcessBox id={`process:${block.id}`} nodes={block.items} settled={row.settled||i<blocks.length-1} holdAnchor={holdAnchor}>{block.items.map(render)}</ProcessBox>
      </div>;
    })}</section>;
  })}</>;
}
