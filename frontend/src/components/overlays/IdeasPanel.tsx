import {useEffect,useState} from "react";
import {openIdeas,storeIdeas,syncIdeas,useIdeas} from "../../store/ideas";
import {useAuthStore} from "../../store/stores";
import {deliver,useDelivery} from "../../store/delivery";
import {send} from "../../store/runtime";

export function IdeasPanel({cwd,sessionFile,close}:{cwd:string;sessionFile:string;close:()=>void}){
  const connection=useAuthStore(s=>s.connection);
  const state=useIdeas();
  const pending=useDelivery(s=>s[sessionFile]);
  const [text,setText]=useState("");
  const [editing,setEditing]=useState<{id:string;original:string}>();
  const [selected,setSelected]=useState<{id:string;text:string}[]>([]);
  const [deleting,setDeleting]=useState<string>();
  useEffect(()=>{
    openIdeas(cwd,sessionFile,send);
    return ()=>useIdeas.setState({cwd:"",sessionFile:"",dirty:false},true);
  },[cwd,sessionFile,connection]);
  const {data,remote,request,dirty,error}=state;
  if(state.cwd!==cwd||!data)return <p className="muted">{error??"正在读取灵感…"} {error&&<button className="ui-btn" onClick={()=>openIdeas(cwd,sessionFile,send)}>重新读取</button>}</p>;
  const {items}=data;
  // Archived ideas leave the working list but stay reachable below it.
  const active=items.filter(item=>!item.archived);
  const archived=items.filter(item=>item.archived);
  const chosen=items.filter(item=>selected.some(row=>row.id===item.id&&row.text===item.text));
  const stale=editing&&items.find(row=>row.id===editing.id)?.text!==editing.original;
  function save(next:typeof items){
    if(!data||!storeIdeas({...data,items:next},true))return;
    setText("");setEditing(undefined);setDeleting(undefined);setSelected([]);syncIdeas(send);
  }
  function submit(){
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
    save(editing?items.map(item=>item.id===editing.id?{...item,text:text.trim()}:item):[{id,text:text.trim()},...items]);
  }
  async function discuss(){
    const body=chosen.map((item,i)=>`${i+1}. ${item.text}`).join("\n\n");
    if(await deliver(sessionFile,send,"followUp",`仅讨论以下灵感，不代表立项或授权执行：\n\n${body}`))close();
  }
  return <div className="task-rows idea-panel">
    <small>保存不发给 AI。只讨论你选中的内容，忙时排在当前工作之后。</small>
    <textarea className="ui-input" aria-label="灵感内容" value={text} rows={3} maxLength={4096} placeholder="随手记下一个想法" onChange={event=>setText(event.target.value)}/>
    <div className="task-filter"><small role="status">{error??(request?"同步中…":dirty?"已暂存本机":"已同步")}</small><span className="spacer"/>
      {error&&!remote&&<button className="ui-btn" onClick={()=>syncIdeas(send)}>重试同步</button>}
      {editing&&<button className="ui-btn" onClick={()=>{setText("");setEditing(undefined);}}>取消</button>}
      <button className="ui-btn primary" disabled={!text.trim()||!!request||!!remote||stale} onClick={submit}>{editing?"保存修改":"记下灵感"}</button>
    </div>
    {stale&&<small>原文已改变，草稿仍在。请核对后重新编辑。</small>}
    {remote&&<details><summary>同步冲突 · 查看服务器版本</summary>{remote.items.map(item=><p key={item.id}>{item.text}</p>)}
      <button className="ui-btn danger" onClick={()=>storeIdeas(remote,false)}>放弃本机改动，使用服务器版本</button></details>}
    {!!chosen.length&&<button className="ui-btn primary" disabled={!!pending||!!remote||!!request||!!error||dirty||connection!=="online"} onClick={discuss}>{pending?"请先核对待发消息":`交给 AI 讨论 · ${chosen.length} 条`}</button>}
    {!active.length&&!archived.length&&<p className="muted">这里还没有灵感。保存后可以再编辑、勾选和讨论。</p>}
    {active.map(item=><div className="task-row" key={item.id}>
      <label className="task-line">
        <input type="checkbox" checked={chosen.includes(item)} onChange={e=>setSelected(e.target.checked?[...chosen,item]:chosen.filter(row=>row!==item))}/>
        <span className={`idea-dot ${item.done?"off":"on"}`} aria-hidden/>
        <span className={`task-description${item.done?" is-done":""}`}>{item.text}</span>
      </label>
      <fieldset disabled={!!editing||!!remote||!!request} className="task-nav">
        <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,done:!row.done}:row))}>{item.done?"标记未完成":"标记完成"}</button>
        <button onClick={()=>{setEditing({id:item.id,original:item.text});setText(item.text);}} disabled={!!text}>编辑</button>
        <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,archived:"accepted"}:row))} disabled={!!text}>采纳</button>
        <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,archived:"discarded"}:row))} disabled={!!text}>作废</button>
        {deleting===item.id?<><button onClick={()=>setDeleting(undefined)}>取消</button><button onClick={()=>save(items.filter(row=>row!==item))}>确认删除</button></>:<button disabled={!!text} onClick={()=>setDeleting(item.id)}>删除</button>}
      </fieldset>
    </div>)}
    {!!archived.length&&<details className="idea-archive">
      <summary>归档 · {archived.length} 条</summary>
      {archived.map(item=><div className="task-row is-archived" key={item.id}>
        <span className={`idea-dot ${item.archived==="accepted"?"on":"off"}`} aria-hidden/>
        <span className={`task-description${item.done?" is-done":""}`}>{item.archived==="accepted"?"已采纳":"已作废"} · {item.text}</span>
        <fieldset disabled={!!remote||!!request} className="task-nav">
          <button onClick={()=>save(items.map(row=>row.id===item.id?{...row,archived:undefined}:row))}>还原</button>
          <button onClick={()=>save(items.filter(row=>row!==item))}>删除</button>
        </fieldset>
      </div>)}
    </details>}
  </div>;
}
