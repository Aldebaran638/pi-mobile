// Only an open ideas panel subscribes to private replies. The pool belongs to the directory: the cwd is
// the key, so two sessions in one project share it, and the sessionFile only routes the reply back.
import {useEffect,useRef,useState} from "react";
import {openIdeas,storeIdeas,syncIdeas,useIdeas} from "../../store/ideas";
import {useAuthStore} from "../../store/stores";
import {deliver,useDelivery} from "../../store/delivery";
import {api,send} from "../../store/runtime";
import {notify} from "../../store/stores";
import {TextArea} from "../common/TextArea";
import {Icon} from "../common/Icon";
import {Disclosure} from "../common/Disclosure";
import {IconButton} from "../../components/common/IconButton";

export function IdeasPanel({cwd,sessionFile,close}:{cwd:string;sessionFile:string;close:()=>void}){
  const connection=useAuthStore(s=>s.connection);
  const state=useIdeas();
  const pending=useDelivery(s=>s[sessionFile]);
  // New ideas come from the top field; edits happen in the row they belong to.
  const [text,setText]=useState("");
  const [editing,setEditing]=useState<{id:string;original:string;draft:string}>();
  // Selection is a set of ids: a save must never drop what the user ticked.
  const [selected,setSelected]=useState<string[]>([]);
  const [deleting,setDeleting]=useState<string>();
  // A confirmed delete collapses first and leaves the DOM only when the collapse finishes.
  const [collapsing,setCollapsing]=useState<string>();
  // 一条灵感一行：正文收进展开区，列表保持可扫读。
  const [opened,setOpened]=useState<string[]>([]);
  const committed=useRef(false);
  // Attachments for the idea being written; they travel with it into the pool.
  const [pendingFiles,setPendingFiles]=useState<{name:string;path:string;size:number;mime:string}[]>([]);
  const [uploading,setUploading]=useState(false);
  useEffect(()=>{
    openIdeas(cwd,sessionFile,send);
    // 卸载时只清会话绑定，保留目录与数据：清空 cwd 会让正好到达的回执被当成别人的。
    return ()=>useIdeas.setState(state=>({...state,sessionFile:"",dirty:false}),true);
  },[cwd,sessionFile,connection]);
  const {data,remote,request,dirty,error}=state;
  // cwd 为空时不再停在「正在读取」：说清缺什么，并给一个可点的重试。
  if(!cwd||state.cwd!==cwd||!data)return <p className="muted idea-loading">{!cwd?"这个会话还没有目录信息，无法读取灵感。":error??"正在读取灵感…"}
    {!!error&&<button className="ui-btn" onClick={()=>openIdeas(cwd,sessionFile,send)}>重新读取</button>}</p>;
  const {items}=data;
  const toggleOpen=(id:string)=>setOpened(list=>list.includes(id)?list.filter(item=>item!==id):[...list,id]);
  // Archived ideas leave the working list but stay reachable below it.
  const active=items.filter(item=>!item.archived);
  const archived=items.filter(item=>item.archived);
  const chosen=items.filter(item=>selected.includes(item.id));
  const stale=editing&&items.find(row=>row.id===editing.id)?.text!==editing.original;
  function save(next:typeof items){
    if(!data||!storeIdeas({...data,items:next},true))return;
    setDeleting(undefined);
    syncIdeas(send);
  }
  async function upload(file:File){
    setUploading(true);
    try{
      const data64=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(",")[1]??"");
        reader.onerror=()=>reject(new Error("读取文件失败"));
        reader.readAsDataURL(file);
      });
      const saved=await api.uploadIdeaFile({sessionFile,cwd,name:file.name,mime:file.type||"application/octet-stream",data:data64});
      setPendingFiles(list=>[...list,saved]);
    }catch(cause){notify(cause instanceof Error?cause.message:"附件上传失败");}
    finally{setUploading(false);}
  }
  function add(){
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
    const next={id,text:text.trim(),...(pendingFiles.length>0?{files:pendingFiles}:{})};
    if(!data||!storeIdeas({...data,items:[next,...items]},true))return;
    setText("");setPendingFiles([]);syncIdeas(send);
  }
  function saveEdit(){
    if(!editing)return;
    save(items.map(row=>row.id===editing.id?{...row,text:editing.draft.trim()}:row));
    setEditing(undefined);
  }
  function removeRow(id:string){
    setCollapsing(id);
    committed.current=false;
    const commit=()=>{
      if(committed.current)return;
      committed.current=true;
      save(items.filter(row=>row.id!==id));
      setSelected(current=>current.filter(selectedId=>selectedId!==id));
      setCollapsing(undefined);
    };
    // Reduced-motion and jsdom never fire transitionend, so the timer is the floor, not a second path.
    window.setTimeout(commit,260);
    return commit;
  }
  async function discuss(){
    const body=chosen.map((item,i)=>{
      const files=(item.files??[]).map(file=>`\n   附件：${file.path}`).join("");
      return `${i+1}. ${item.text}${files}`;
    }).join("\n\n");
    if(await deliver(sessionFile,send,"followUp",`仅讨论以下灵感，不代表立项或授权执行：\n\n${body}`))close();
  }
  const toggle=(id:string,on:boolean)=>setSelected(on?[...selected,id]:selected.filter(item=>item!==id));
  return <div className="idea-panel">
    <small>保存不发给 AI。只讨论你选中的内容，忙时排在当前工作之后。</small>
    <TextArea aria-label="灵感内容" value={text} rows={3} maxLength={4096} placeholder="随手记下一个想法" onChange={event=>setText(event.target.value)}/>
    <div className="task-filter">
      <label className="ui-btn" aria-disabled={uploading}>
        {uploading?"上传中…":"加图片或文件"}
        <input type="file" hidden multiple aria-label="灵感附件" disabled={uploading}
          onChange={event=>{void Promise.all([...event.target.files??[]].map(file=>upload(file)));event.target.value="";}}/>
      </label>
    </div>
    {!!pendingFiles.length&&<div className="idea-files">
      {pendingFiles.map(file=><span className="idea-file" key={file.path}>
        {file.mime.startsWith("image/")?<img src={api.fileUrl(file.path,sessionFile)} alt={file.name}/>:<span className="idea-file-name">{file.name}</span>}
        <IconButton aria-label={`移除 ${file.name}`} onClick={()=>setPendingFiles(list=>list.filter(row=>row.path!==file.path))}>×</IconButton>
      </span>)}
    </div>}
    <div className="task-filter"><small role="status">{error??(request?"同步中…":dirty?"已暂存本机":"已同步")}</small><span className="spacer"/>
      {error&&!remote&&<button className="ui-btn" onClick={()=>syncIdeas(send)}>重试同步</button>}
      <button className="ui-btn primary" disabled={!text.trim()||!!request||!!remote} onClick={add}>记下灵感</button>
    </div>
    {remote&&<Disclosure className="sync-conflict" summary={<><Icon slot="ui.loop" size={14}/><span>同步冲突 · 查看服务器版本</span></>}>
      <div className="sync-conflict-body">{remote.items.map(item=><p key={item.id}>{item.text}</p>)}
        <button className="ui-btn danger" onClick={()=>storeIdeas(remote,false)}>放弃本机改动，使用服务器版本</button>
      </div>
    </Disclosure>}
    {!!chosen.length&&<button className="ui-btn primary" disabled={!!pending||!!remote||!!request||!!error||dirty||connection!=="online"} onClick={discuss}>{pending?"请先核对待发消息":`交给 AI 讨论 · ${chosen.length} 条`}</button>}
    {/* 输入区固定在顶部，只有下面的条目滚：滚到第 18 条时也还能直接记新的 */}
    <div className="idea-list">
    {!active.length&&!archived.length&&<p className="muted">这里还没有灵感。保存后可以再编辑、勾选和讨论。</p>}
    {active.map(item=>{
      const isOpen=opened.includes(item.id);
      if(editing?.id===item.id)return <div className="task-row" key={item.id}>
        <div className="task-line idea-edit">
          <span className={`idea-dot ${item.done?"on":"off"}`} aria-hidden/>
          <input className="ui-input" aria-label="修改灵感" value={editing.draft} maxLength={4096}
            onChange={event=>setEditing({...editing,draft:event.target.value})}/>
        </div>
        {stale&&<small className="muted">原文已在别处改变，保存会覆盖它。</small>}
        <div className="task-nav">
          <button className="ui-btn primary" disabled={!editing.draft.trim()||!!request} onClick={saveEdit}>保存</button>
          <button className="ui-btn" onClick={()=>setEditing(undefined)}>取消</button>
        </div>
      </div>;
      return <div className={`idea-collapse${collapsing===item.id?" is-collapsing":""}`} key={item.id}
        onTransitionEnd={()=>{ if(collapsing===item.id)removeRow(item.id)(); }}>
        <div className="idea-collapse-inner"><div className={`task-row${isOpen?" open":""}`}>
          <div className="task-line">
            <input type="checkbox" checked={selected.includes(item.id)} aria-label="选择这条灵感" onChange={event=>toggle(item.id,event.target.checked)}/>
            {/* 状态画在点上：点一下就是完成/未完成，不再另占一个按钮 */}
            <button type="button" className={`idea-dot ${item.done?"on":"off"}`} aria-pressed={item.done}
              aria-label={item.done?"标记未完成":"标记完成"} disabled={!!remote||!!request}
              onClick={()=>save(items.map(row=>row.id===item.id?{...row,done:!row.done}:row))}>{item.done&&<Icon slot="ui.toolOk" size={11}/>}</button>
            <span className="task-detail idea-text" data-open={isOpen} onClick={()=>toggleOpen(item.id)}>
              <span className={`task-description${item.done?" is-done":""}`}>{item.text}</span>
            </span>
            {!!item.files?.length&&<span className="muted idea-file-count">{item.files.length}</span>}
            <IconButton type="button"  aria-expanded={isOpen} aria-label={`展开 ${item.id.slice(0,6)}`} onClick={()=>toggleOpen(item.id)}><Icon slot="ui.arrowDown" size={16}/></IconButton>
          </div>
          <div className={`task-collapse${isOpen?" open":""}`} aria-hidden={!isOpen}><div className="task-collapse-inner"><div className="task-controls">
            <p>{item.text}</p>
            {!!item.files?.length&&<div className="idea-files">{item.files.map(file=><span className="idea-file" key={file.path}>
              {file.mime.startsWith("image/")?<img src={api.fileUrl(file.path,sessionFile)} alt={file.name}/>:null}
              <span className="idea-file-name">{file.name}</span></span>)}</div>}
            <fieldset disabled={!!remote||!!request} className="task-nav">
              <button onClick={()=>setEditing({id:item.id,original:item.text,draft:item.text})}>编辑</button>
              <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,archived:"accepted"}:row))}>采纳</button>
              <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,archived:"discarded"}:row))}>作废</button>
              {deleting===item.id?<><button onClick={()=>setDeleting(undefined)}>取消</button><button onClick={()=>removeRow(item.id)}>确认删除</button></>:<button onClick={()=>setDeleting(item.id)}>删除</button>}
            </fieldset>
          </div></div></div>
        </div></div>
      </div>;
    })}
    {!!archived.length&&<Disclosure className="idea-archive" summary={<span>归档 · {archived.length} 条</span>}>
      {archived.map(item=><div className="task-row is-archived" key={item.id}>
        <span className={`idea-dot ${item.archived==="accepted"?"on":"off"}`} aria-hidden/>
        <span className={`task-description${item.done?" is-done":""}`}>{item.archived==="accepted"?"已采纳":"已作废"} · {item.text}</span>
        <fieldset disabled={!!remote||!!request} className="task-nav">
          <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,archived:undefined}:row))}>还原</button>
          <button onClick={()=>save(items.filter(row=>row!==item))}>删除</button>
        </fieldset>
      </div>)}
    </Disclosure>}
    </div>
  </div>;
}