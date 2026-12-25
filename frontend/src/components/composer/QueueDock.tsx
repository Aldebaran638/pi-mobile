// 输入区的排队面板：纯图标语言 + 单条展开完整正文与附件。
// 结构对齐 ProcessBox：外层 0fr→1fr 长出，条目各自可展开，左侧一条引导线。
import {useEffect,useRef,useState,type ReactNode} from "react";
import type {Queue,QueueAttachment,QueueItem} from "../../domain/chatModel";
import {api,send} from "../../store/runtime";
import {useOverlayStore} from "../../store/stores";
import {motionTokens} from "../../theme/motionTokens";
import {Icon} from "../common/Icon";
import {IconButton} from "../common/IconButton";
import {Button} from "../common/Controls";
import {TextArea} from "../common/TextArea";
import {ConfirmSheet} from "../overlays/ConfirmSheet";

type Kind="steering"|"followUp";
type Row={kind:Kind; item:QueueItem};

function rowsOf(queue:Queue):Row[] {
  return [
    ...queue.steering.map(item=>({kind:"steering" as const,item})),
    ...queue.followUp.map(item=>({kind:"followUp" as const,item})),
  ];
}

// 新条目走入场、被消费的条目先挂着播退场，--dur-exit 后再从 DOM 移除。
function useSlots(rows:Row[]){
  const [slots,setSlots]=useState<{row:Row;leaving?:boolean}[]>(()=>rows.map(row=>({row})));
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
  const key=rows.map(row=>row.item.id).join("|");
  useEffect(()=>{
    const next=new Set(rows.map(row=>row.item.id));
    setSlots(current=>{
      const merged:{row:Row;leaving?:boolean}[]=rows.map(row=>({row}));
      for(const slot of current)if(!next.has(slot.row.item.id))merged.push({row:slot.row,leaving:true});
      return merged;
    });
    clearTimeout(timer.current);
    timer.current=setTimeout(()=>setSlots(current=>current.filter(slot=>!slot.leaving)),motionTokens().exit);
    return()=>clearTimeout(timer.current);
  },[key]);
  return slots;
}

function size(bytes?:number){
  if(!bytes||bytes<0)return "";
  if(bytes<1024)return `${bytes} B`;
  if(bytes<1024*1024)return `${(bytes/1024).toFixed(bytes<10240?1:0)} KB`;
  return `${(bytes/1024/1024).toFixed(1)} MB`;
}

function Attachment({file,sessionFile}:{file:QueueAttachment;sessionFile:string}){
  const src=file.path?api.fileUrl(file.path,sessionFile):undefined;
  if(file.isImage&&src)return <button type="button" className="q-thumb" onClick={()=>useOverlayStore.setState({image:{src,alt:file.name}})} aria-label={`查看图片 ${file.name}`}>
    <img loading="lazy" src={src} alt={file.name}/>
  </button>;
  return <span className="q-file"><Icon slot={`file.${/\.(png|jpe?g|gif|webp|avif)$/i.test(file.name)?"image":"generic"}`} size={16}/><span>{file.name}</span>{size(file.size)&&<small>{size(file.size)}</small>}</span>;
}

function Row({kind,item,sessionFile,action,canEdit}:{kind:Kind;item:QueueItem;sessionFile:string;action?:ReactNode;canEdit:boolean}){
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState(item.text);
  const [confirm,setConfirm]=useState(false);
  useEffect(()=>{if(!editing)setDraft(item.text);},[item.text,editing]);
  const images=item.files.filter(file=>file.isImage);
  const docs=item.files.filter(file=>!file.isImage);
  const line=item.text.replace(/\s+/g," ").trim()||(images.length?"（图片）":"（空消息）");
  const startEdit=()=>{setDraft(item.text);setEditing(true);setOpen(true);};
  const saveEdit=()=>{if(!draft.trim())return;send({type:"queue-edit",sessionFile,id:item.id,text:draft.trim()});setEditing(false);};
  return <div className={`q-slot${open?" open":""}${editing?" editing":""}`} data-id={item.id}>
    <div className="q-row">
      <button type="button" className="q-item-head" aria-expanded={open} onClick={()=>setOpen(!open)}>
        <span className={`q-mark ${kind==="steering"?"s":"f"}`}><Icon slot={kind==="steering"?"steer":"queue"} size={13}/></span>
        <span className="q-text">{line}</span>
        {images.length>0&&<span className="q-att"><Icon slot="ui.image" size={13}/><i>{images.length}</i></span>}
        {docs.length>0&&<span className="q-att"><Icon slot="ui.doc" size={13}/><i>{docs.length}</i></span>}
        <Icon slot="ui.arrowDown" size={14} className="q-caret"/>
      </button>
      <div className="q-actions">
        {action}
        <IconButton className="q-act" aria-label={`编辑排队消息 ${line}`} title={canEdit?"编辑这条排队消息":"AI 正在运行，等这一轮结束再编辑"}
          disabled={!canEdit} onClick={startEdit}><Icon slot="ui.themeEdit" size={14}/></IconButton>
        <IconButton className="q-act" aria-label={`删除排队消息 ${line}`} title={canEdit?"删除这条排队消息":"AI 正在运行，等这一轮结束再删除"}
          disabled={!canEdit} onClick={()=>setConfirm(true)}><Icon slot="ui.themeDelete" size={14}/></IconButton>
      </div>
    </div>
    <div className="q-item-body"><div className="q-item-inner">
      {editing?<div className="q-edit">
        <TextArea aria-label="编辑排队消息" rows={3} value={draft} onChange={event=>setDraft(event.target.value)}/>
        <div className="q-edit-actions">
          <Button onClick={()=>setEditing(false)}>取消</Button>
          <Button disabled={!draft.trim()} onClick={saveEdit}>保存</Button>
        </div>
      </div>:<>
        <p className="q-full">{item.text||line}</p>
        {item.files.length>0&&<div className="q-files">{item.files.map((file,index)=><Attachment key={`${file.name}-${index}`} file={file} sessionFile={sessionFile}/>)}</div>}
      </>}
    </div></div>
    <ConfirmSheet open={confirm} title="删除排队消息" summary={[{label:"消息",value:line}]} confirmLabel="删除"
      onClose={()=>setConfirm(false)} onConfirm={()=>{setConfirm(false);send({type:"queue-delete",sessionFile,id:item.id});}}/>
  </div>;
}

export function QueueDock({queue,sessionFile,canSend}:{queue:Queue;sessionFile:string;canSend:boolean}){
  const rows=rowsOf(queue);
  const slots=useSlots(rows);
  const [open,setOpen]=useState(false);
  const [present,setPresent]=useState(rows.length>0);
  // 首条发出后服务端会推队列变化；失败时队列不变，过一会儿允许重试。
  const headId=rows[0]?.item.id;
  const [sending,setSending]=useState<string|undefined>(undefined);
  const dock=useRef<HTMLDivElement>(null);
  useEffect(()=>{setSending(undefined);},[headId]);
  useEffect(()=>{
    if(!sending)return;
    const timer=setTimeout(()=>setSending(undefined),6000);
    return()=>clearTimeout(timer);
  },[sending]);
  const sendHead=()=>{
    if(!canSend||!headId||sending===headId)return;
    setSending(headId);
    send({type:"queue-send",sessionFile});
  };
  useEffect(()=>{
    if(rows.length){setPresent(true);return;}
    const timer=setTimeout(()=>setPresent(false),motionTokens().exit);
    return()=>clearTimeout(timer);
  },[rows.length]);
  useEffect(()=>{
    const onDown=(event:PointerEvent)=>{if(event.target instanceof Node&&!dock.current?.contains(event.target))setOpen(false);};
    document.addEventListener("pointerdown",onDown);
    return()=>document.removeEventListener("pointerdown",onDown);
  },[]);
  if(!present)return null;
  const steering=queue.steering.length, followUp=queue.followUp.length;
  const first=rows[0]?.item.text.replace(/\s+/g," ").trim()||"（空消息）";
  const live=slots.filter(slot=>!slot.leaving);
  return <div id="queue-dock" className={`queue-dock${open?" open":""}${live.length?"":" empty"}`} ref={dock}>
    <button type="button" className="q-head" aria-expanded={open} aria-controls="queue-body" aria-label={`排队消息 ${steering+followUp} 条：转向 ${steering}，跟进 ${followUp}`}
      title={`排队消息：转向 ${steering} · 跟进 ${followUp}`} onClick={()=>setOpen(!open)}>
      {steering>0&&<span className="q-badge s" aria-hidden="true"><Icon slot="steer" size={13}/><b>{steering}</b></span>}
      {followUp>0&&<span className="q-badge f" aria-hidden="true"><Icon slot="queue" size={13}/><b>{followUp}</b></span>}
      <span className="q-preview">{first}</span>
      <Icon slot="ui.arrowDown" size={14} className="q-caret"/>
    </button>
    <div id="queue-body" className="q-body" aria-hidden={!open}><div className="q-inner">
      {slots.map(({row,leaving})=><div key={row.item.id} className={`q-wrap${leaving?" leaving":""}`}>
        <Row kind={row.kind} item={row.item} sessionFile={sessionFile} canEdit={canSend} action={row.item.id===headId&&!leaving?
          <IconButton className="q-send" aria-label="发送队列首条"
            title={canSend?"立即发送这条排队消息":"AI 正在运行，等这一轮结束再发"}
            disabled={!canSend||sending===headId} onClick={sendHead}>
            <Icon slot="send" size={15}/>
          </IconButton>:undefined}/>
      </div>)}
    </div></div>
  </div>;
}