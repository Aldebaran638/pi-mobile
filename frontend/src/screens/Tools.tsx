// Tools and hooks of the running session: what is registered, where it came from, and on/off per tool.
import {useCallback,useState} from "react";
import type {SessionToolsView} from "../domain/apps";
import {api,navigate} from "../store/runtime";
import {notify,useChatStore} from "../store/stores";
import {useRequest} from "../hooks/useRequest";
import {SegmentedControl,Switch} from "../components/common/Atoms";
import "./screens.css";
import {Button} from "../components/common/Controls";
import {StatusDot} from "../components/common/Status";
import {PageInfo} from "../components/common/PageInfo";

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
  // 工具、Hook、事件分三段看：一屏里五段铺开在手机上滑不到底。
  const [tab,setTab]=useState<"tools"|"hooks"|"events">("tools");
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

  if(!sessionFile){
    const empty=<div className="empty-action"><p className="muted">先打开一个会话：这里列的是那个会话实际注册的工具。</p>
      <Button type="button"  onClick={()=>navigate({screen:"sessions"})}>去最近会话</Button></div>;
    if(embedded)return <div className="tools-body">{empty}</div>;
    return <section className="screen tools"><header className="screen-head"><h1>工具与 Hook</h1></header>{empty}</section>;
  }

  // Same body either way: the sources screen embeds it as one tab, the app route renders it alone.
  const body = <>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p className="muted">正在读取…</p>}
    {data&&<>
      <h2 className="sheet-title sheet-title-row">Skill
        <PageInfo label="Skill 段说明" title="会话声明的 Skill">
          <p>这里只说明这个会话声明了什么。</p>
          <p>停用与改正文在会话菜单的「这个会话的 Skill」里。</p>
        </PageInfo>
      </h2>
      <ul className="prompt-list">
        {data.skills&&data.skills.skills.length===0&&<li className="muted">这个会话还没有发现 Skill。</li>}
        {data.skills?.skills.map(skill=><li key={`${skill.scope}-${skill.filePath}`}>
          <div className="prompt-row">
            <StatusDot tone={skill.disabled?"muted":"ok"}/>
            <span className="prompt-label">{skill.name}</span>
            <small className="muted">
              {SOURCE_LABEL[skill.scope]??skill.scope}
              {skill.hidden?" · 模型不可自行调用":""}
              {skill.disabled?" · 本会话已停用":""}
              {skill.coveredBy?" · 被同名覆盖":""}
              {skill.covers?.length?` · 覆盖 ${skill.covers.length} 个同名`:""}
            </small>
          </div>
          <p className="muted prompt-path">{skill.description}</p>
          {skill.attachments.map(group=><p key={group.folder} className="muted prompt-path">
            {group.folder}：{group.files.join("、")}
          </p>)}
        </li>)}
      </ul>
      <SegmentedControl label="查看分类" value={tab} onChange={setTab} options={[
        {value:"tools",text:"工具",count:data.tools.length},
        {value:"hooks",text:"Hook",count:data.extensions.length+data.handlers.length},
        {value:"events",text:"事件",count:data.events.length},
      ]}/>
      {tab==="tools"&&<><h2>工具</h2>
      <ul className="prompt-list">
        {data.tools.map(tool=><li key={tool.name}>
          <div className="prompt-row">
            <StatusDot tone={tool.active?"ok":"muted"}/>
            <span className="prompt-label">{tool.name}</span>
            <small className="muted">{tool.builtin?"内置":ORIGIN_LABEL[tool.origin]??tool.origin} · {SOURCE_LABEL[tool.scope]??tool.scope}</small>
            <Switch label={`${tool.name} 启用`} checked={tool.active} disabled={busy||tool.builtin&&tool.name==="mobile.restart"} onChange={()=>void toggle(tool.name,tool.active)}/>
          </div>
          <p className="muted prompt-path">{tool.sourcePath}</p>
        </li>)}
      </ul>
      </>}
      {tab==="hooks"&&<><h2>扩展</h2>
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
      <h2 className="sheet-title sheet-title-row">Mobile 自己的处理
        <PageInfo label="处理器说明" title="Mobile 自己的处理"><p>这些不是扩展，也不能在这里关掉；写着它们什么时候触发。</p></PageInfo>
      </h2>
      <ul className="prompt-list">
        {data.handlers.map(handler=><li key={handler.id}>
          <div className="prompt-row">
            <span className="prompt-label">{handler.label}</span>
            <small className="muted">{handler.timing}</small>
          </div>
          <p className="muted prompt-path">{handler.source}</p>
        </li>)}
      </ul>
      {data.errors.length>0&&<><h2>加载失败</h2>
        <ul className="prompt-list">{data.errors.map(item=><li key={item.path}><p className="error">{item.path}：{item.error}</p></li>)}</ul></>}
      </>}
      {tab==="events"&&<><h2 className="sheet-title sheet-title-row">最近事件
        <PageInfo label="事件段说明" title="边界事件"><p>会话实际记录的边界事件，最新的在前。没有可订阅来源的边界不会出现在这里。</p></PageInfo>
      </h2>
      <ul className="prompt-list">
        {data.events.length===0&&<li className="muted">还没有记录到事件。</li>}
        {data.events.map((event,index)=><li key={`${event.at}-${index}`}>
          <div className="prompt-row">
            <span className="prompt-label">{BOUNDARY_LABEL[event.boundary]??event.boundary}</span>
            <small className="muted">{EFFECT_LABEL[event.effect]??event.effect} · {event.actor}</small>
          </div>
          <p className="muted prompt-path">{new Date(event.at).toLocaleTimeString()} · {event.summary}</p>
        </li>)}
      </ul></>}
    </>}
  </>;
  if(embedded)return <div className="tools-body">{body}</div>;
  return <section className="screen tools">
    <header className="screen-head screen-head-row">
      <h1>工具与 Hook</h1>
      <PageInfo label="页面说明" title="工具与 Hook">
        <p>这里是从运行中的会话读到的实际注册情况，不是配置清单。</p>
        <p>启停只影响这个会话的下一次请求。</p>
      </PageInfo>
    </header>
    {body}
  </section>;
}