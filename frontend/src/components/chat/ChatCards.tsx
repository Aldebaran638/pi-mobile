import {useEffect,useState} from "react";
import type {ChatItem,SkillUse} from "../../domain/chatModel";
import {splitUploadNotes} from "../../domain/chatModel";
import {requestPanel,useChatStore} from "../../store/stores";
import {FileLink, ImageButton, MarkdownView} from "./MarkdownView";
import {Icon} from "../common/Icon";
import {StatusDot} from "../common/Status";
import {IconButton} from "../../components/common/IconButton";
import {ModalSheet} from "../overlays/ModalSheet";
import "./task-notices.css";
import {Disclosure} from "../common/Disclosure";
import {DeferredBodyStatus, deferredSize, LoadBodyButton, useDeferredBody} from "./DeferredBody";

/** A referenced Skill: the chip carries the name, the overlay carries the body it injected. */
function SkillChip({skill}:{skill:SkillUse}){
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!open)return;
    const close=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false);};
    window.addEventListener("keydown",close);
    return ()=>window.removeEventListener("keydown",close);
  },[open]);
  return <>
    <button type="button" className="skill-chip" title={skill.location} onClick={()=>setOpen(true)}>
      <Icon slot="ui.folder" size={14}/><span>{skill.name}</span>
    </button>
    <ModalSheet open={open} onClose={()=>setOpen(false)} overlayClassName="skill-overlay" className="skill-sheet" label={`${skill.name} 正文`}>
        <header className="skill-sheet-head">
          <strong>{skill.name}</strong>
          <IconButton aria-label="关闭技能正文" onClick={()=>setOpen(false)}><Icon slot="ui.x" size={16}/></IconButton>
        </header>
        <p className="muted skill-sheet-path">{skill.location}</p>
        <pre className="skill-sheet-body">{skill.body}</pre>
    </ModalSheet>
  </>;
}
export function UserMessage({item,sessionFile,pending}:{item:Extract<ChatItem,{kind:"user"}>;sessionFile:string;pending?:boolean}){
  const data=splitUploadNotes(item.text);
  return <article className="msg-user" aria-label="用户消息" data-pending={pending?"true":undefined}>
    {pending&&<small className="pending-badge" role="status">消息已保存 · 尚未处理</small>}
    {!!item.skills?.length&&<div className="skill-chips">
      {item.skills.map(skill=><SkillChip key={skill.location} skill={skill}/>)}
    </div>}
    {item.bodyDeferred
      ?<LoadBodyButton historyId={item.historyId} sessionFile={sessionFile} bytes={item.deferredBytes} label="完整消息"/>
      :data.text&&<div className="user-text">{data.text}</div>}
    {item.images.map((image,i)=><ImageButton key={i} src={`data:${/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(image.mimeType)?image.mimeType:"image/png"};base64,${image.data}`} alt={`附件图片 ${i+1}`}/>)}
    {!item.bodyDeferred&&data.files.map((file,i)=><FileLink key={i} path={`uploads/${file}`} sessionFile={sessionFile}>{file}</FileLink>)}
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
export function SummaryCard({branch,summary,tokens,sessionFile,historyId,bodyDeferred,deferredBytes}:{
  branch:boolean;summary:string;tokens?:number;sessionFile:string;historyId?:string;bodyDeferred?:boolean;deferredBytes?:number;
}){
  const {phase,load}=useDeferredBody(historyId,sessionFile,bodyDeferred);
  return <Disclosure className="compaction-card" onOpenChange={open=>{if(open&&bodyDeferred)void load();}} summary={<>
    <Icon slot="compact" size={16}/><span className="cc-label">{branch?"分支摘要":"上下文压缩"}</span>
    {tokens?<span className="cc-meta">{tokens>=1000?`${(tokens/1000).toFixed(1)}k`:tokens} tokens</span>:null}
    {bodyDeferred&&<span className="cc-meta">{deferredSize(deferredBytes)}</span>}
  </>}>
    <div className="cc-body">{bodyDeferred
      ?<DeferredBodyStatus phase={phase} bytes={deferredBytes} onRetry={()=>void load()}/>
      :<MarkdownView source={summary} sessionFile={sessionFile} summary/>}</div>
  </Disclosure>;
}
// Every custom message must be recognisable: named, folded when long, never a bare wall of text.
const CUSTOM_LABELS:Record<string,string>={
  "mobile-checklist":"任务清单",
  "mobile-task-book":"任务书",
  "mobile-reminder":"自动续跑",
  "terminal-command-finished":"终端命令结果",
  "user-question-answered":"问题答复",
  "mobile-update":"后端更新",
  "mobile-interrupted":"生成中断",
  "mobile-update-context":"接续上下文",
};
const STATUS_MARKS=new Set(["待办","进行中","完成","阻塞"]);
function checklistRows(text:string){
  return text.split("\n").flatMap(line=>{
    const match=/^(\S+) \[(\S+)\] (.+)$/.exec(line);
    const [,id,state,body]=match??[];
    if(!id||!state||!body||!STATUS_MARKS.has(state))return [];
    const detail=/^(.*?) · 结果：(.*)$/.exec(body);
    return [{id,state,text:(detail?.[1]??body).slice(0,140)}];
  });
}
function TaskUpdateCard({item,sessionFile}:{item:Extract<ChatItem,{kind:"custom"}>;sessionFile:string}){
  if(/^任务表已更新，新增 \d+ 项。$/.test(item.text))return <div className="sys"><Icon slot="ui.checklist" size={16}/>{item.text}
    <button type="button" className="reminder-task" onClick={()=>requestPanel("tasks")}>查看任务</button></div>;
  const rows=checklistRows(item.text);
  const done=rows.filter(row=>row.state==="完成").length;
  const active=rows.find(row=>row.state==="进行中")??rows.find(row=>row.state!=="完成");
  const summary=rows.length?`任务清单 · ${done}/${rows.length} 完成${active?` · ${active.id}`:""}`:"任务清单已更新";
  return <Disclosure className="task-update" summary={<><Icon slot="ui.checklist" size={16}/><span>{summary}</span></>}>
    <div className="tu-body"><MarkdownView source={item.text} sessionFile={sessionFile}/></div>
  </Disclosure>;
}
function ReminderCard({item,sessionFile}:{item:Extract<ChatItem,{kind:"custom"}>;sessionFile:string}){
  const target=/· (\S+?)。/.exec(item.text)?.[1];
  const task=target?.match(/^[A-Z]\d+$/)?.[0];
  const title=useChatStore(s=>s.board?.project.find(row=>row.id===task)?.text);
  const brief=title&&title.length>28?`${title.slice(0,28)}…`:title;
  return <Disclosure className="auto-reminder" summary={<><Icon slot="ui.loop" size={16}/><span>{brief?`继续：${brief}`:"自动续跑"}</span>
    {task&&<button type="button" className="reminder-task" aria-label={`查看任务 ${task}`} onClick={(event)=>{event.preventDefault();event.stopPropagation();requestPanel("tasks");}}>查看任务</button>}
    {!brief&&<small>任务模式</small>}</>}>
    <div className="tu-body"><MarkdownView source={item.text} sessionFile={sessionFile}/></div>
  </Disclosure>;
}
const customTone=(customType:string)=>"mobile-update"===customType||"user-question-answered"===customType?"ok":"mobile-interrupted"===customType?"warn":"neutral";
function FoldedCustom({item,sessionFile,label}:{item:Extract<ChatItem,{kind:"custom"}>;sessionFile:string;label:string}){
  const preview=item.text.split("\n").find(line=>line.trim())?.slice(0,80)??"";
  const {phase,load}=useDeferredBody(item.historyId,sessionFile,item.bodyDeferred);
  return <Disclosure className={`custom-fold tone-${customTone(item.customType)}`} onOpenChange={open=>{if(open&&item.bodyDeferred)void load();}} summary={<>
    <Icon slot="ui.toolOk" size={15}/><span>{label}</span>
    {item.bodyDeferred?<span className="deferred-size">{deferredSize(item.deferredBytes)}</span>:<small>{preview}</small>}
  </>}>
    <div className="tu-body">{item.bodyDeferred
      ?<DeferredBodyStatus phase={phase} bytes={item.deferredBytes} onRetry={()=>void load()}/>
      :<MarkdownView source={item.text} sessionFile={sessionFile}/>}</div>
  </Disclosure>;
}
export function CustomCard({item,sessionFile}:{item:Extract<ChatItem,{kind:"custom"}>;sessionFile:string}){
  const label=CUSTOM_LABELS[item.customType]??`扩展消息 · ${item.customType}`;
  if(item.bodyDeferred)return <FoldedCustom item={item} sessionFile={sessionFile} label={label}/>;
  if(item.customType==="approved-plan")return <div className="sys"><Icon slot="ui.toolOk" size={15}/>已批准执行</div>;
  if(item.customType==="proposed-plan"||item.customType==="collaboration-question")return <Disclosure className="plan-card" defaultOpen={item.customType==="collaboration-question"} summary={<><Icon slot="ui.planOff" size={16}/>{item.customType==="proposed-plan"?"提出的计划":"协作问答"}</>}>
    <MarkdownView source={item.text} sessionFile={sessionFile}/>
  </Disclosure>;
  if(item.customType==="mobile-task-book")return <Disclosure className="plan-card" summary={<><Icon slot="ui.doc" size={16}/>{/^## 任务书 (\S+)/.exec(item.text)?.[1]??"任务书"}{item.text.includes("已批准")?" · 已批准":" · 待审阅"}</>}>
    <MarkdownView source={item.text} sessionFile={sessionFile}/>
  </Disclosure>;
  if(item.customType==="mobile-checklist")return <TaskUpdateCard item={item} sessionFile={sessionFile}/>;
  if(item.customType==="mobile-reminder")return <ReminderCard item={item} sessionFile={sessionFile}/>;
  const long=item.text.length>320||item.text.split("\n").length>6;
  if(long)return <FoldedCustom item={item} sessionFile={sessionFile} label={label}/>;
  return <article className="custom-msg" aria-label={label} data-tone={customTone(item.customType)}>
    <div className="custom-msg-label"><StatusDot tone="muted"/><span>{label}</span></div>
    <div className="custom-msg-body"><MarkdownView source={item.text} sessionFile={sessionFile}/></div>
  </article>;
}
export function RetryCard({errors,attempt,maxAttempts}:{errors:string[];attempt?:number;maxAttempts?:number}){
  const groups:{text:string;count:number}[]=[];
  for(const error of errors){const prev=groups.at(-1);if(prev?.text===error)prev.count++;else groups.push({text:error,count:1});}
  // 单一子节点：外层 .flow-node 是 grid，Fragment 会让明细与红色错误各占一行，
  // 第二行高度不受 0fr→1fr 控制，入场时会硬蹦出来。
  return <div className="retry-card" data-tone={attempt?"warn":"err"}>
    <Disclosure className="retry-wrap" defaultOpen summary={<><Icon slot="ui.toolError" size={14}/><span className="rw-title">{attempt?`自动重试 ${attempt}/${maxAttempts}`:`异常记录 ${errors.length} 条`}</span><Icon slot="ui.arrowDown" size={14} className="chev"/></>}>
      <ol>{groups.map((g,i)=><li key={i}>{g.text}{g.count>1?` ×${g.count}`:""}</li>)}</ol>
    </Disclosure>
    <div className="msg-error" role="status">{errors.at(-1)}</div>
  </div>;
}
