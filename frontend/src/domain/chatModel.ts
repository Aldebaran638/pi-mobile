import type { HistoryItem, Image, WirePart } from "./protocol";

export type Part = WirePart;
// enter:"live" 只由实时路径（WS event / bash / notice）标记；snapshot、older、hydrate 造出的项不带，
// 组件据此只让真正新到的内容播入场动画，刷新与切会话不会满屏重播。
interface Item {id:string; timestamp?:number; historyId?:string; enter?:"live"}
export type ChatItem = Item & (
  | {kind:"user";text:string;images:Image[]}
  | {kind:"assistant";parts:Part[];isStreaming:boolean;stopReason?:string;errorMessage?:string}
  | {kind:"tool";toolCallId:string;name:string;args:unknown;parentToolCallId?:string;output:string;details?:unknown;status:"running"|"ok"|"error";animate:boolean}
  | {kind:"bash";command:string;output:string;exitCode?:number|null;excluded:boolean;status:"running"|"ok"|"error";cancelled?:boolean;truncated?:boolean}
  | {kind:"compaction"|"branch";summary:string;tokensBefore?:number}
  | {kind:"custom";customType:string;text:string}
  | {kind:"system";tone:string;text:string}
  | {kind:"deferred";wire:Extract<HistoryItem,{kind:"deferred"}>}
);
export type Tool = Extract<ChatItem,{kind:"tool"}>;
export type Chat = {
  items:ChatItem[]; serial:number; activeAssistant?:string; streaming:boolean;
  queue:{steering:string[]; followUp:string[]}; retry?:{attempt:number;maxAttempts:number};
};
export const emptyChat = ():Chat => ({items:[],serial:0,streaming:false,queue:{steering:[],followUp:[]}});
export const toolId = (id:string) => `tool:${id}`;
export const object = (value:unknown):Record<string,unknown>|undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
export const text = (value:unknown):string => typeof value === "string" ? value : "";
export const strings = (value:unknown):string[] => Array.isArray(value) ? value.filter((part):part is string=>typeof part==="string") : [];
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
export function unwrapSkill(value:string) {
  return value.match(/^<skill name="[^"]+" location="[^"]+">\n[\s\S]*?\n<\/skill>\n\n([\s\S]+)$/)?.[1]?.trim() || value;
}
export function historyToItems(item:HistoryItem):ChatItem[] {
  const {historyId,timestamp}=item;
  const stamp=item.kind==="assistant"?(item.messageTimestamp??Date.parse(timestamp)):Date.parse(timestamp);
  const base={id:`history:${historyId}`,historyId,timestamp:Number.isFinite(stamp)?stamp:undefined};
  switch(item.kind){
    case "deferred":return [{...base,kind:"deferred",wire:item}];
    case "assistant":return [{...base,kind:"assistant",parts:item.parts.map((part, i)=>({...part,contentIndex:part.contentIndex ?? i})),isStreaming:false,stopReason:item.stopReason,errorMessage:item.errorMessage}];
    case "toolResult":return [{...base,id:toolId(item.toolCallId),kind:"tool",name:item.toolName,args:undefined,toolCallId:item.toolCallId,output:item.text,details:item.details,status:item.isError?"error":"ok",animate:false}];
    case "user":return [{...base,kind:"user",text:unwrapSkill(item.text),images:item.images??[]}];
    case "bash":return [{...base,kind:"bash",command:item.command,output:item.output,exitCode:item.exitCode,excluded:!!item.excluded,status:item.cancelled || typeof item.exitCode==="number"&&item.exitCode!==0?"error":"ok",cancelled:item.cancelled,truncated:item.truncated}];
    default:return [{...item,...base}];
  }
}
