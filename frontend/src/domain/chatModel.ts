import type { HistoryItem, Image, WirePart } from "./protocol";

export type Part = WirePart;
// enter:"live" 只由实时路径（WS event / bash / notice）标记；snapshot、older、hydrate 造出的项不带，
// 组件据此只让真正新到的内容播入场动画，刷新与切会话不会满屏重播。
interface Item {id:string; timestamp?:number; historyId?:string; enter?:"live"; bodyDeferred?:boolean; deferredBytes?:number}
export type ChatItem = Item & (
  | {kind:"user";text:string;images:Image[];skills?:SkillUse[];raw?:string}
  | {kind:"assistant";parts:Part[];isStreaming:boolean;stopReason?:string;errorMessage?:string;model?:string;provider?:string;usage?:unknown}
  | {kind:"tool";toolCallId:string;name:string;args:unknown;parentToolCallId?:string;output:string;details?:unknown;status:"running"|"ok"|"error";animate:boolean}
  | {kind:"bash";command:string;output:string;exitCode?:number|null;excluded:boolean;status:"running"|"ok"|"error";cancelled?:boolean;truncated?:boolean}
  | {kind:"compaction"|"branch";summary:string;tokensBefore?:number}
  | {kind:"custom";customType:string;text:string}
  | {kind:"system";tone:string;text:string}
);
export type Tool = Extract<ChatItem,{kind:"tool"}>;
// 排队消息：服务端尽量给结构化条目（带附件），旧服务端只给纯字符串，两种都要吃。
export type QueueAttachment = {name:string; mime?:string; isImage?:boolean; path?:string; size?:number};
export type QueueItem = {id:string; text:string; files:QueueAttachment[]};
export type Queue = {steering:QueueItem[]; followUp:QueueItem[]};
export type Chat = {
  items:ChatItem[]; serial:number; activeAssistant?:string; streaming:boolean; pendingUser?:string;
  queue:Queue; retry?:{attempt:number;maxAttempts:number};
};
export const emptyChat = ():Chat => ({items:[],serial:0,streaming:false,queue:{steering:[],followUp:[]}});
export const toolId = (id:string) => `tool:${id}`;
export const object = (value:unknown):Record<string,unknown>|undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
export const text = (value:unknown):string => typeof value === "string" ? value : "";
export const strings = (value:unknown):string[] => Array.isArray(value) ? value.filter((part):part is string=>typeof part==="string") : [];
function queueAttachment(value:unknown):QueueAttachment|undefined {
  const raw=object(value);
  const name=text(raw?.name);
  if(!raw||!name)return undefined;
  return {
    name,
    ...(typeof raw.mime==="string"?{mime:raw.mime}:{}),
    ...(raw.isImage===true?{isImage:true}:{}),
    ...(typeof raw.path==="string"?{path:raw.path}:{}),
    ...(typeof raw.size==="number"?{size:raw.size}:{}),
  };
}
// 纯字符串是老格式；结构化条目带 text/files/id。
export function queueItems(value:unknown):QueueItem[] {
  if(!Array.isArray(value))return [];
  return value.flatMap((entry,index)=>{
    if(typeof entry==="string")return [{id:`legacy:${index}`,text:entry,files:[]}];
    const raw=object(entry);
    if(!raw)return [];
    const itemText=text(raw.text);
    const files=Array.isArray(raw.files)?raw.files.flatMap(file=>{const parsed=queueAttachment(file);return parsed?[parsed]:[];}):[];
    return [{id:typeof raw.id==="string"&&raw.id?raw.id:`legacy:${index}`,text:itemText,files}];
  });
}
// 队列快照：优先结构化条目（steeringItems/followUpItems），没有就退回字符串数组。
export function queueFrom(value:unknown):Queue {
  const raw=object(value)??{};
  return {
    steering:queueItems(raw.steeringItems??raw.steering),
    followUp:queueItems(raw.followUpItems??raw.followUp),
  };
}
export const number = (value:unknown):number|undefined => typeof value==="number" && Number.isFinite(value) ? value : undefined;
export function contentText(value:unknown) {
  if (typeof value==="string") return value;
  return Array.isArray(value) ? value.map(object).filter(part=>part?.type==="text").map(part=>text(part?.text)).join("\n") : "";
}
export function splitUploadNotes(value:string) {
  const pattern=/[\r\n]*📎?\s*用户上传了文件\s+uploads\/(.+?),\s*请读取处理。/g;
  const files=[...value.matchAll(pattern)].flatMap(match=>match[1] ? [match[1]] : []);
  const result=value.replace(pattern,"");
  return {files,text:files.length ? result.trim() : result};
}
export interface SkillUse {
  name: string;
  location: string;
  /** The Skill body Pi inlined; the transcript keeps it for the chip's overlay, never for the bubble. */
  body: string;
}

/**
 * Pull every `<skill name location>…</skill>` block out of a message. What is left is what the user
 * actually typed, so the bubble can show a chip plus their words instead of the whole injected body.
 */
// Pi 把图片缩放/转码的备注拼进用户消息正文给模型看（用来换算坐标）。那是给模型的，不是用户写的，
// 聊天气泡只留用户自己的话；[Image omitted…] 是失败反馈，仍然露出。
const IMAGE_NOTE=/^\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by [\d.]+ to map to original image\.\]$/gm;
const IMAGE_CONVERTED_NOTE=/^\[Image converted from [^\]]+\.\]$/gm;
export function parseSkills(value:string):{text:string;skills:SkillUse[]} {
  const skills:SkillUse[]=[];
  const text=value
    .replace(IMAGE_NOTE,"")
    .replace(IMAGE_CONVERTED_NOTE,"")
    .replace(/<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>/g,(_all,name,location,body)=>{
      skills.push({name,location,body});
      return "";
    })
    .replace(/\n{3,}/g,"\n\n")
    .trim();
  return {text,skills};
}
function legacyDeferredItems(item:Extract<HistoryItem,{kind:"deferred"}>,base:Item):ChatItem[] {
  const kind=item.itemKind;
  if(kind==="compaction"||kind==="branch")return [{...base,kind,summary:item.summary??"",tokensBefore:item.tokensBefore}];
  if(kind==="user")return [{...base,kind:"user",text:item.text??"",images:[]}];
  if(kind==="system")return [{...base,kind:"system",tone:item.tone??"info",text:item.text??""}];
  const common={...base,bodyDeferred:true,deferredBytes:item.bytes};
  if(kind==="assistant")return [{...common,kind:"assistant",parts:item.parts??[],isStreaming:false,model:item.model,provider:item.provider}];
  if(kind==="toolResult")return [{...common,kind:"tool",name:item.toolName??"工具",toolCallId:"",args:undefined,output:"",status:"ok",animate:false}];
  if(kind==="bash")return [{...common,kind:"bash",command:item.command??"",output:"",exitCode:item.exitCode,excluded:false,status:typeof item.exitCode==="number"&&item.exitCode!==0?"error":"ok"}];
  if(kind==="custom")return [{...common,kind:"custom",customType:item.customType??"custom",text:""}];
  return [{...common,kind:"system",tone:"info",text:item.text??"历史条目"}];
}
export function historyToItems(item:HistoryItem):ChatItem[] {
  const {historyId,timestamp}=item;
  const stamp=item.kind==="assistant"?(item.messageTimestamp??Date.parse(timestamp)):Date.parse(timestamp);
  const base:Item={id:`history:${historyId}`,historyId,timestamp:Number.isFinite(stamp)?stamp:undefined,
    ...(item.bodyDeferred===true?{bodyDeferred:true}:{}),...(item.deferredBytes!==undefined?{deferredBytes:item.deferredBytes}:{})};
  switch(item.kind){
    case "deferred":return legacyDeferredItems(item,base);
    case "assistant":return [{...base,kind:"assistant",parts:item.parts.map((part,i)=>({...part,contentIndex:part.contentIndex ?? i})),isStreaming:false,stopReason:item.stopReason,errorMessage:item.errorMessage,model:item.model,provider:item.provider,...(item.usage!==undefined&&item.usage!==null?{usage:item.usage}:{})}];
    case "toolResult":return [{...base,id:toolId(item.toolCallId),kind:"tool",name:item.toolName,args:undefined,toolCallId:item.toolCallId,output:item.text??"",details:item.details,status:item.isError?"error":"ok",animate:false}];
    case "user":{
      const textValue=item.text??"";
      const parsed=parseSkills(textValue);
      return [{...base,kind:"user",text:parsed.text,images:item.images??[],
        ...(parsed.skills.length>0?{skills:parsed.skills}:{}),raw:textValue}];
    }
    case "bash":return [{...base,kind:"bash",command:item.command,output:item.output??"",exitCode:item.exitCode,excluded:!!item.excluded,status:item.cancelled || typeof item.exitCode==="number"&&item.exitCode!==0?"error":"ok",cancelled:item.cancelled,truncated:item.truncated}];
    case "compaction":return [{...base,kind:"compaction",summary:item.summary??"",tokensBefore:item.tokensBefore}];
    case "branch":return [{...base,kind:"branch",summary:item.summary??"",tokensBefore:item.tokensBefore}];
    case "custom":return [{...base,kind:"custom",customType:item.customType,text:item.text??""}];
    case "system":return [{...base,kind:"system",tone:item.tone,text:item.text??""}];
  }
}
