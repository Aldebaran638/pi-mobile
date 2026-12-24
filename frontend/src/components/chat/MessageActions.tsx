// 单条消息的操作条：复制 / 重试 / 详情（本次请求账单）。
// 纯前端能力：复制走剪贴板，重试把这一轮的原始输入再发一次，详情就地展开，不动服务端。
import {useEffect,useState} from "react";
import {send} from "../../store/runtime";
import {notify,useAuthStore,useChatStore} from "../../store/stores";
import {buildRequestBill} from "../../domain/requestBill";
import {motionTokens} from "../../theme/motionTokens";
import {CollapsePanel} from "../common/Collapse";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {RequestBillBlock} from "./RequestBillBlock";

export type MessageMeta = {model?:string;provider?:string;stopReason?:string;usage?:unknown;errorMessage?:string};

type Props = {
  text?:string;
  timestamp?:number;
  meta?:MessageMeta;
  // 重试需要这一轮的用户原始输入；有条目存在才显示重试按钮
  retryFrom?:string;
  // 中间请求没有正文：只保留详情入口，不显示复制与重试
  detailOnly?:boolean;
  // 挂在过程块（思考/工具）行上：按钮绝对定位到行右侧，账单在块下方展开
  inline?:boolean;
  id?:string;
};

export function MessageActions({text,timestamp,meta,retryFrom,detailOnly,inline,id}:Props){
  const [open,setOpen]=useState(false);
  const [mounted,setMounted]=useState(false);
  useEffect(()=>{
    if(open||!mounted)return;
    if(motionTokens().reduced){setMounted(false);return;}
    const timer=setTimeout(()=>setMounted(false),motionTokens().enter);
    return ()=>clearTimeout(timer);
  },[open,mounted]);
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
  const model=meta?.model
    ? (meta.provider?`${meta.model} · ${meta.provider}`:meta.model)
    : sessionModel?`${sessionModel.name} · ${sessionModel.provider}`:undefined;
  const bill=buildRequestBill(meta?.usage,meta?.stopReason,meta?.errorMessage);
  const detailButton=<IconButton type="button" className="msg-tool" aria-expanded={open} aria-label="消息详情" title="详情" onClick={()=>{if(!open)setMounted(true);setOpen(!open);}}><Icon slot="ui.info" size={18}/></IconButton>;
  return <div className={`msg-tools${detailOnly?" detail-only":""}${inline?" inline-detail":""}`} id={id} data-detail-open={inline&&open?"true":undefined}>
    {!detailOnly&&<IconButton type="button" className="msg-tool" aria-label="复制这条消息" title="复制" onClick={copy}><Icon slot="ui.copy" size={18}/></IconButton>}
    {!detailOnly&&retryFrom?.trim()&&<IconButton type="button" className="msg-tool" aria-label="重试这一轮" title={busy?"等这一轮结束再重试":"把这轮的输入再发一次"} disabled={!online||busy} onClick={retry}><Icon slot="refresh" size={18}/></IconButton>}
    {inline?<div className="inline-detail-trigger">{detailButton}</div>:detailButton}
    <div className={`msg-detail${inline?" inline-detail-panel":""}`} data-open={open?"":undefined} aria-hidden={!open}>
      <CollapsePanel open={open} className="msg-detail-panel">
        {mounted&&<RequestBillBlock bill={bill} timestamp={timestamp} model={model} errorMessage={meta?.errorMessage}/>}
      </CollapsePanel>
    </div>
  </div>;
}
