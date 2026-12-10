import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {projectFlow,isProcess,type FlowNode} from "../../domain/projectFlow";
import type {Chat} from "../../domain/chatModel";
import {MarkdownView} from "../common/MarkdownView";
import {Icon} from "../common/Icon";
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
function ProcessBox({children,nodes,id,settled,holdAnchor}:{children:ReactNode[];nodes:FlowNode[];id:string;settled:boolean;holdAnchor:(el:HTMLElement)=>()=>void}){
  const [manual,setManual]=useState<boolean>();
  const open=manual??!settled;
  const anchor=useRef<(()=>void)|undefined>(undefined);
  useLayoutEffect(()=>{anchor.current?.();anchor.current=undefined;},[manual]);
  return <div className={`process-box${open?" expanded":""}${settled?" done":""}`}>
    <button className="process-toggle icon-btn" aria-expanded={open} aria-controls={id} aria-label={`过程 · ${nodes.length} 项`} onClick={event=>{
      anchor.current=holdAnchor(event.currentTarget);setManual(!open);
    }}><Icon slot="ui.process" size={18}/><span>×{nodes.length}</span></button>
    <div className="process-window" id={id}>{children.map((child,i)=>{
      const visible=open&&(manual===true||i>=children.length-3);
      return <div key={nodes[i]?.id} className={`node-slot${visible?"":" evicted"}`} inert={!visible}><div className="node-inner">{child}</div></div>;
    })}</div>
  </div>;
}
export function MessageList({chat,sessionFile,holdAnchor}:{chat:Chat;sessionFile:string;holdAnchor:(el:HTMLElement)=>()=>void}){
  const flow=useMemo(()=>projectFlow(chat.items,chat.streaming),[chat.items,chat.streaming]);
  const render=(item:FlowNode)=><Node key={item.id} item={item} sessionFile={sessionFile} retry={chat.retry}/>;
  return <>{flow.map(row=>{
    if(row.kind==="level")return <div key={row.id} data-flow>{render(row.node)}</div>;
    const blocks:{id:string;process:boolean;items:FlowNode[]}[]=[];
    for(const item of row.nodes){
      const prior=blocks.at(-1), process=isProcess(item);
      if(prior&&process&&prior.process)prior.items.push(item);else blocks.push({id:item.id,process,items:[item]});
    }
    return <section className="turn" data-flow key={row.id}>{blocks.map((block,i)=>{
      if(!block.process)return block.items.map(render);
      return <ProcessBox key={block.id} id={`process:${block.id}`} nodes={block.items} settled={row.settled||i<blocks.length-1} holdAnchor={holdAnchor}>{block.items.map(render)}</ProcessBox>;
    })}</section>;
  })}</>;
}
