import {useState} from "react";
import type {ChatItem} from "../../domain/chatModel";
import {splitUploadNotes} from "../../domain/chatModel";
import {api} from "../../store/runtime";
import {updateChat} from "../../store/receive";
import {useChatStore} from "../../store/stores";
import {FileLink, ImageButton, MarkdownView} from "../common/MarkdownView";
import {Icon} from "../common/Icon";
import {Disclosure} from "../common/Disclosure";
import {MessageActions} from "./MessageActions";

export function UserMessage({item,sessionFile,retryFrom}:{item:Extract<ChatItem,{kind:"user"}>;sessionFile:string;retryFrom?:string}){
  const data=splitUploadNotes(item.text);
  return <article className="msg-user" aria-label="用户消息">
    {data.text&&<div className="user-text">{data.text}</div>}
    {item.images.map((image,i)=><ImageButton key={i} src={`data:${/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(image.mimeType)?image.mimeType:"image/png"};base64,${image.data}`} alt={`附件图片 ${i+1}`}/>)}
    {data.files.map((file,i)=><FileLink key={i} path={`uploads/${file}`} sessionFile={sessionFile}>{file}</FileLink>)}
    <MessageActions text={data.text||item.text} timestamp={item.timestamp} attachments={item.images.length+data.files.length} retryFrom={retryFrom}/>
  </article>;
}
export function ThinkingBlock({text,streaming,memory,sessionFile}:{text:string;streaming:boolean;memory:string;sessionFile:string}){
  const key=`pi-mobile:thinking:${sessionFile}:${memory}`;
  const remembered=()=>{try{return localStorage.getItem(key)==="1";}catch{return false;}};
  return <Disclosure className={`thinking${streaming?" streaming":""}`} defaultOpen={remembered()} onOpenChange={open=>{
    try{if(open)localStorage.setItem(key,"1");else localStorage.removeItem(key);}catch{/* Optional persistence. */}
  }} summary={<><Icon slot="thinking" view={20} size={18} className="tri"/><span className="tlabel">{streaming?"思考中…":"思考"}</span></>}>
    <div className="thinking-body">{text}</div>
  </Disclosure>;
}
export function SummaryCard({branch,summary,tokens,sessionFile}:{branch:boolean;summary:string;tokens?:number;sessionFile:string}){
  return <Disclosure className="compaction-card" summary={<><Icon slot="compact" size={16}/><span className="cc-label">{branch?"分支摘要":"上下文压缩"}</span>{tokens?<span className="cc-meta">{tokens>=1000?`${(tokens/1000).toFixed(1)}k`:tokens} tokens</span>:null}</>}>
    <div className="cc-body"><MarkdownView source={summary} sessionFile={sessionFile} summary/></div>
  </Disclosure>;
}
export function CustomCard({item,sessionFile}:{item:Extract<ChatItem,{kind:"custom"}>;sessionFile:string}){
  if(item.customType==="approved-plan")return <div className="sys"><Icon slot="ui.toolOk" size={15}/>已批准执行</div>;
  if(item.customType==="proposed-plan"||item.customType==="collaboration-question")return <Disclosure className="plan-card" defaultOpen summary={<><Icon slot="ui.planOff" size={16}/>{item.customType==="proposed-plan"?"提出的计划":"协作问答"}</>}>
    <MarkdownView source={item.text} sessionFile={sessionFile}/>
  </Disclosure>;
  return <article className="custom-msg"><MarkdownView source={item.text} sessionFile={sessionFile}/></article>;
}
export function DeferredCard({item,sessionFile}:{item:Extract<ChatItem,{kind:"deferred"}>;sessionFile:string}){
  const [phase,setPhase]=useState<"idle"|"loading"|"error">("idle");
  const load=async()=>{
    if(phase==="loading"||!item.historyId)return;
    setPhase("loading");
    try{const data=await api.historyItem(sessionFile,item.historyId);if(useChatStore.getState().session?.sessionFile===sessionFile)updateChat({type:"hydrate",item:data.item});}
    catch{setPhase("error");}
  };
  const wire=item.wire;
  const label=({compaction:"上下文压缩",branch:"分支摘要",user:"用户消息",assistant:"助手回复",toolResult:"工具输出",bash:"指令输出",custom:"扩展消息",system:"状态"} as Record<string,string>)[wire.itemKind]??"历史条目";
  return <Disclosure className="deferred-card" onOpenChange={open=>{if(open&&phase==="idle")void load();}} summary={<>{label} · {(wire.bytes/1024).toFixed(1)} KB{wire.toolName?` · ${wire.toolName}`:""}</>}>
    <div role="status">{phase==="loading"?<><span className="load-dot"/> 正在加载…</>:phase==="error"?<button className="expand-btn" onClick={()=>void load()}>加载失败，重试</button>:"等待加载"}</div>
  </Disclosure>;
}
export function RetryCard({errors,attempt,maxAttempts}:{errors:string[];attempt?:number;maxAttempts?:number}){
  const groups:{text:string;count:number}[]=[];
  for(const error of errors){const prev=groups.at(-1);if(prev?.text===error)prev.count++;else groups.push({text:error,count:1});}
  // 单一子节点：外层 .flow-node 是 grid，Fragment 会让明细与红色错误各占一行，
  // 第二行高度不受 0fr→1fr 控制，入场时会硬蹦出来。
  return <div className="retry-card">
    <Disclosure className="retry-wrap" defaultOpen summary={attempt?`自动重试 ${attempt}/${maxAttempts}`:`重试 ${errors.length} 次`}>
      <ol>{groups.map((g,i)=><li key={i}>{g.text}{g.count>1?` ×${g.count}`:""}</li>)}</ol>
    </Disclosure>
    <div className="msg-error" role="status">{errors.at(-1)}</div>
  </div>;
}
