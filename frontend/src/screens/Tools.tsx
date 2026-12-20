// Tools and hooks of the running session: what is registered, where it came from, and on/off per tool.
import {useCallback,useState} from "react";
import type {SessionToolsView} from "../domain/apps";
import {api} from "../store/runtime";
import {notify,useChatStore} from "../store/stores";
import {useRequest} from "../hooks/useRequest";
import "./screens.css";

const EFFECT_LABEL:Record<string,string>={observe:"观察",rewrite:"改写",reject:"拒绝",error:"异常"};
const BOUNDARY_LABEL:Record<string,string>={input:"输入","session-start":"会话启动",context:"上下文",send:"发送",response:"响应",tool:"工具",end:"结束"};
const ORIGIN_LABEL:Record<string,string>={builtin:"内置",package:"扩展包",project:"项目扩展"};
const SOURCE_LABEL:Record<string,string>={user:"个人",project:"项目",temporary:"临时"};

export default function Tools({embedded=false}:{embedded?:boolean}={}){
  const sessionFile=useChatStore(s=>s.session?.sessionFile);
  const [revision,setRevision]=useState(0);
  const load=useCallback((signal:AbortSignal)=>api.sessionTools(sessionFile,signal),[sessionFile]);
  const {data,error,loading}=useRequest<SessionToolsView>(load,revision);
  const [busy,setBusy]=useState(false);
  const [editing,setEditing]=useState<{scope:"user"|"project";name:string;body:string}|undefined>();
  const toggle=async(name:string,active:boolean)=>{
    if(!sessionFile)return;
    setBusy(true);
    try{
      const result=await api.toolSelection({sessionFile,...(active?{disable:[name]}:{enable:[name]})});
      setRevision(value=>value+1);
      const first=result.selection?.rejected?.[0];
      notify(first?`${first.name}：${first.reason}`:active?`已关闭 ${name}，下一轮生效`:`已开启 ${name}，下一轮生效`);
    }catch(cause){notify(cause instanceof Error?cause.message:"改工具失败");}
    finally{setBusy(false);}
  };

  // Disabling is a session record; editing writes the shared file, which is why both refresh the view.
  const toggleSkill=async(name:string,disabled:boolean)=>{
    if(!sessionFile||!data?.skills)return;
    const next=disabled?[...data.skills.disabled,name]:data.skills.disabled.filter(item=>item!==name);
    setBusy(true);
    try{
      await api.sessionSkillDisabled({sessionFile,disabled:next});
      setRevision(value=>value+1);
      notify(disabled?`已在本会话停用 ${name}`:`已在本会话启用 ${name}`);
    }catch(cause){notify(cause instanceof Error?cause.message:"改 Skill 失败");}
    finally{setBusy(false);}
  };
  const openEditor=async(name:string)=>{
    if(!sessionFile)return;
    setBusy(true);
    try{const body=await api.sessionSkillRead({sessionFile,name});setEditing({scope:body.scope,name,body:body.body});}
    catch(cause){notify(cause instanceof Error?cause.message:"读正文失败");}
    finally{setBusy(false);}
  };
  const saveEditor=async()=>{
    if(!sessionFile||!editing)return;
    setBusy(true);
    try{
      await api.sessionSkillBody({sessionFile,name:editing.name,body:editing.body});
      setEditing(undefined);
      setRevision(value=>value+1);
      notify(`已写回 ${editing.name} 的正文，所有会话共用`);
    }catch(cause){notify(cause instanceof Error?cause.message:"写正文失败");}
    finally{setBusy(false);}
  };

  if(!sessionFile){
    const empty=<p className="muted">先打开一个会话：这里列的是那个会话实际注册的工具。</p>;
    if(embedded)return <div className="tools-body">{empty}</div>;
    return <section className="screen tools"><header className="screen-head"><h1>工具与 Hook</h1></header>{empty}</section>;
  }

  // Same body either way: the sources screen embeds it as one tab, the app route renders it alone.
  const body = <>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p className="muted">正在读取…</p>}
    {data&&<>
      <h2>Skill</h2>
      <p className="muted">停用只影响这个会话的下一次请求；改正文写回原文件，所有会话共用。</p>
      <ul className="prompt-list">
        {data.skills&&data.skills.skills.length===0&&<li className="muted">这个会话还没有发现 Skill。</li>}
        {data.skills?.skills.map(skill=><li key={`${skill.scope}-${skill.filePath}`}>
          <div className="prompt-row">
            <span className={`prompt-dot ${skill.disabled?"off":"on"}`} aria-hidden/>
            <span className="prompt-label">{skill.name}</span>
            <small className="muted">{SOURCE_LABEL[skill.scope]??skill.scope}{skill.hidden?" · 模型不可自行调用":""}</small>
            <button type="button" className="ui-btn" disabled={busy} onClick={()=>void toggleSkill(skill.name,!skill.disabled)}>
              {skill.disabled?"启用":"停用"}
            </button>
            <button type="button" className="ui-btn" disabled={busy} onClick={()=>void openEditor(skill.name)}>改正文</button>
          </div>
          <p className="muted prompt-path">{skill.description}</p>
          {skill.conflict&&<p className="muted prompt-path">{skill.conflict}</p>}
          {skill.attachments.map(group=><p key={group.folder} className="muted prompt-path">
            {group.folder}：{group.files.join("、")}
          </p>)}
          {editing?.name===skill.name&&<div className="skill-editor">
            <p className="muted">所有会话共用这个文件；保存后其他会话也读到新正文。</p>
            <textarea className="skill-editor-body" rows={10} aria-label="Skill 正文" value={editing.body}
              onChange={event=>setEditing({...editing,body:event.target.value})}/>
            <div className="prompt-row">
              <button type="button" className="ui-btn" disabled={busy} onClick={()=>void saveEditor()}>保存</button>
              <button type="button" className="ui-btn" onClick={()=>setEditing(undefined)}>取消</button>
            </div>
          </div>}
        </li>)}
      </ul>
      {data.skills&&data.skills.disabled.length>0&&<p className="muted">本会话停用：{data.skills.disabled.join("、")}</p>}
      <h2>工具</h2>
      <ul className="prompt-list">
        {data.tools.map(tool=><li key={tool.name}>
          <div className="prompt-row">
            <span className={`prompt-dot ${tool.active?"on":"off"}`} aria-hidden/>
            <span className="prompt-label">{tool.name}</span>
            <small className="muted">{tool.builtin?"内置":ORIGIN_LABEL[tool.origin]??tool.origin} · {SOURCE_LABEL[tool.scope]??tool.scope}</small>
            <button type="button" className="ui-btn" disabled={busy} onClick={()=>void toggle(tool.name,tool.active)}>
              {tool.active?"关闭":"开启"}
            </button>
          </div>
          <p className="muted prompt-path">{tool.sourcePath}</p>
        </li>)}
      </ul>
      <h2>扩展</h2>
      <ul className="prompt-list">
        {data.extensions.length===0&&<li className="muted">这个会话没有加载扩展。</li>}
        {data.extensions.map(extension=><li key={extension.path}>
          <div className="prompt-row">
            <span className="prompt-label">{extension.path.split("/").pop()}</span>
            <small className="muted">{SOURCE_LABEL[extension.scope]??extension.scope}</small>
          </div>
          <p className="muted prompt-path">
            事件：{extension.events.length?extension.events.join("、"):"未注册任何处理器"}
            {extension.tools.length?` · 工具：${extension.tools.join("、")}`:""}
            {extension.commands.length?` · 命令：${extension.commands.join("、")}`:""}
          </p>
        </li>)}
      </ul>
      {data.errors.length>0&&<><h2>加载失败</h2>
        <ul className="prompt-list">{data.errors.map(item=><li key={item.path}><p className="error">{item.path}：{item.error}</p></li>)}</ul></>}
      <h2>最近事件</h2>
      <p className="muted">会话实际记录的边界事件，最新的在前。没有可订阅来源的边界不会出现在这里。</p>
      <ul className="prompt-list">
        {data.events.length===0&&<li className="muted">还没有记录到事件。</li>}
        {data.events.map((event,index)=><li key={`${event.at}-${index}`}>
          <div className="prompt-row">
            <span className="prompt-label">{BOUNDARY_LABEL[event.boundary]??event.boundary}</span>
            <small className="muted">{EFFECT_LABEL[event.effect]??event.effect} · {event.actor}</small>
          </div>
          <p className="muted prompt-path">{new Date(event.at).toLocaleTimeString()} · {event.summary}</p>
        </li>)}
      </ul>
      <h2>Mobile 自己的处理</h2>
      <p className="muted">这些不是扩展，也不能在这里关掉；写着它们什么时候触发。</p>
      <ul className="prompt-list">
        {data.handlers.map(handler=><li key={handler.id}>
          <div className="prompt-row">
            <span className="prompt-label">{handler.label}</span>
            <small className="muted">{handler.timing}</small>
          </div>
          <p className="muted prompt-path">{handler.source}</p>
        </li>)}
      </ul>
    </>}
  </>;
  if(embedded)return <div className="tools-body">{body}</div>;
  return <section className="screen tools">
    <header className="screen-head">
      <h1>工具与 Hook</h1>
      <p>这里是从运行中的会话读到的实际注册情况，不是配置清单。启停只影响这个会话的下一次请求。</p>
    </header>
    {body}
  </section>;
}