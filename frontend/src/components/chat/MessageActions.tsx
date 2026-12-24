// 单条消息的操作条：复制 / 重试 / 详情（时间、模型、停止原因、用量）。
// 纯前端能力：复制走剪贴板，重试把这一轮的原始输入再发一次，详情就地展开，不动服务端。
import {useState} from "react";
import {send} from "../../store/runtime";
import {notify,useAuthStore,useChatStore} from "../../store/stores";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";

export type MessageMeta = {model?:string;provider?:string;stopReason?:string;usage?:unknown;errorMessage?:string};

type Props = {
  text?:string;
  timestamp?:number;
  meta?:MessageMeta;
  attachments?:number;
  // 重试需要这一轮的用户原始输入；有条目存在才显示重试按钮
  retryFrom?:string;
  // 中间请求没有正文：只保留详情入口，不显示复制与重试
  detailOnly?:boolean;
  id?:string;
};

function when(timestamp?:number){
  if(!timestamp||!Number.isFinite(timestamp))return undefined;
  const date=new Date(timestamp);
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}`;
}

// usage 的字段来自不同 provider，能认出多少显示多少。
function usageLine(usage:unknown):string|undefined {
  if(!usage||typeof usage!=="object")return undefined;
  const raw=usage as Record<string,unknown>;
  const pick=(key:string)=>typeof raw[key]==="number"?(raw[key] as number):undefined;
  const input=pick("input")??pick("inputTokens")??pick("promptTokens");
  const output=pick("output")??pick("outputTokens")??pick("completionTokens");
  if(input===undefined&&output===undefined)return undefined;
  const parts:string[]=[];
  if(input!==undefined)parts.push(`输入 ${input}`);
  if(output!==undefined)parts.push(`输出 ${output}`);
  return parts.join(" · ");
}

export function MessageActions({text,timestamp,meta,attachments,retryFrom,detailOnly,id}:Props){
  const [open,setOpen]=useState(false);
  const online=useAuthStore(s=>s.connection)!=="offline";
  const busy=useChatStore(s=>s.chat.streaming||!!s.session?.streaming||!!s.session?.compacting||s.bashRunning);
  const sessionModel=useChatStore(s=>s.session?.model);
  const value=text??"";
  const copy=()=>{
    if(!value.trim()){notify("没有可复制的内容");return;}
    void navigator.clipboard?.writeText(value).then(()=>notify("已复制"),()=>notify("无法访问剪贴板"));
  };
  const retry=()=>{
    if(!retryFrom?.trim())return;
    if(send({type:"prompt",text:retryFrom}))notify("已重新发送这一轮的输入");
  };
  const rows:{label:string;value:string}[]=(()=>{
    const time=when(timestamp);
    const model=meta?.model
      ? (meta.provider?`${meta.model} · ${meta.provider}`:meta.model)
      : sessionModel?`${sessionModel.name} · ${sessionModel.provider}`:undefined;
    const tokens=usageLine(meta?.usage);
    return [
      ...(time?[{label:"时间",value:time}]:[]),
      ...(model?[{label:"模型",value:model}]:[]),
      ...(meta?.stopReason?[{label:"停止原因",value:meta.stopReason}]:[]),
      ...(tokens?[{label:"用量",value:tokens}]:[]),
      ...(meta?.errorMessage?[{label:"错误",value:meta.errorMessage}]:[]),
      ...(attachments?[{label:"附件",value:`${attachments} 个`}]:[]),
    ];
  })();
  return <div className={`msg-tools${detailOnly?" detail-only":""}`} id={id}>
    {!detailOnly&&<IconButton type="button" className="msg-tool" aria-label="复制这条消息" title="复制" onClick={copy}><Icon slot="ui.copy" size={18}/></IconButton>}
    {!detailOnly&&retryFrom?.trim()&&<IconButton type="button" className="msg-tool" aria-label="重试这一轮" title={busy?"等这一轮结束再重试":"把这轮的输入再发一次"} disabled={!online||busy} onClick={retry}><Icon slot="refresh" size={18}/></IconButton>}
    <IconButton type="button" className="msg-tool" aria-expanded={open} aria-label="消息详情" title="详情" onClick={()=>setOpen(!open)}><Icon slot="ui.info" size={18}/></IconButton>
    <div className="msg-detail" data-open={open?"":undefined} aria-hidden={!open}>
      <div className="msg-detail-inner">
        {rows.length?rows.map(row=><div className="msg-detail-row" key={row.label}><span>{row.label}</span><b>{row.value}</b></div>):<p className="muted">这条消息没有更多信息。</p>}
      </div>
    </div>
  </div>;
}