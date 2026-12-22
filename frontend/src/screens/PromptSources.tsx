// Prompt source catalog: read-only view of what shapes a request, with search, scope filter and full text.
import {useCallback,useMemo,useState} from "react";
import type {PromptSource as Source} from "../domain/apps";
import {useRequest} from "../hooks/useRequest";
import {CollapsePanel} from "../components/common/Collapse";
import {Disclosure} from "../components/common/Disclosure";
import {api} from "../store/runtime";
import {notify} from "../store/stores";
import {useChatStore,useNavigationStore} from "../store/stores";
import Tools from "./Tools";
import "./screens.css";

const LAYER_LABEL:Record<Source["layer"],string>={"system":"系统正文",tools:"工具声明",messages:"额外消息"};
const SCOPE_LABEL:Record<string,string>={"pi":"Pi","global":"全局","project":"项目","session":"会话","mode":"模式"};
const KIND_LABEL:Record<string,string>={text:"可编辑",template:"模板",runtime:"运行数据",guard:"程序强制"};
const ACTOR:Record<string,string>={"user":"你","ai":"AI","external":"外部","restore":"恢复"};
const layerOf=(file:string)=>(file.includes("/.pi/prompts.json")?"project":"global") as "global"|"project";

export default function PromptSources(){
  const cwd=useChatStore(s=>s.session?.cwd);
  const [revision,setRevision]=useState(0);
  const load=useCallback((signal:AbortSignal)=>api.promptSources(cwd,signal),[cwd]);
  const {data,error,loading}=useRequest(load,revision);
  const [openSetting,setOpenSetting]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState<{id:string;text:string}>();
  const write=async(payload:Parameters<typeof api.promptWrite>[0])=>{
    setBusy(true);
    try{await api.promptWrite(payload,cwd);setRevision(value=>value+1);notify("已保存");}
    catch(cause){notify(cause instanceof Error?cause.message:"保存失败");}
    finally{setBusy(false);}
  };
  const sources=useMemo(()=>data?.sources??[],[data]);
  const [query,setQuery]=useState("");
  const [layer,setLayer]=useState<"all"|Source["layer"]>("all");
  const [open,setOpen]=useState<string>();
  // Tools and hooks answer the same question as prompt sources ("what shapes this request"), so they
  // live in one screen instead of two parallel entries that had to be reverted together.
  // The route names the tab, so the old /tools link opens the view it used to mean.
  const initial=useNavigationStore(s=>("tab" in s.route?s.route.tab:undefined));
  const [view,setView]=useState<"prompts"|"tools">(initial==="tools"?"tools":"prompts");

  const shown=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    return [...sources]
      .filter(item=>layer==="all"||item.layer===layer)
      .filter(item=>!needle||item.label.toLowerCase().includes(needle)||item.location.toLowerCase().includes(needle))
      .sort((left,right)=>left.order-right.order);
  },[sources,query,layer]);

  return <section className="screen prompt-sources">
    <header className="screen-head">
      <h1>来源总览</h1>
      <p>这里列出影响每次请求的内容，按真实顺序排列。只读，打开不会发起新请求。</p>
    </header>
    <div className="prompt-layers" role="tablist" aria-label="按来源切换">
      {(["prompts","tools"] as const).map(item=><button key={item} type="button" role="tab" aria-selected={view===item}
        className="ui-btn" onClick={()=>setView(item)}>{item==="prompts"?"提示词":"工具与 Hook"}</button>)}
    </div>
    {view==="tools"?<Tools embedded/>:<>
    <div className="prompt-tools">
      <input className="ui-input" aria-label="检索来源" placeholder="按名称或路径检索" value={query} onChange={event=>setQuery(event.target.value)}/>
      <div className="prompt-layers" role="tablist" aria-label="按层级筛选">
        {(["all","system","tools","messages"] as const).map(item=><button key={item} type="button" role="tab" aria-selected={layer===item}
          className="ui-btn" onClick={()=>setLayer(item)}>{item==="all"?"全部":LAYER_LABEL[item]}</button>)}
      </div>
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p className="muted">正在读取…</p>}
    <ul className="prompt-list">
      {shown.map(item=><li key={`${item.id}:${item.location}`}>
        <button type="button" className="prompt-row" aria-expanded={open===item.id+item.location} onClick={()=>setOpen(current=>current===item.id+item.location?undefined:item.id+item.location)}>
          <span className={`prompt-dot ${item.present?"on":"off"}`} aria-hidden/>
          <span className="prompt-label">{item.label}</span>
          {/* 层级已经由上面的筛选表达，这里只留作用域与状态，否则窄屏会把名称挤成两行。 */}
          <small className="muted">{SCOPE_LABEL[item.scope]??item.scope}</small>
          {item.dynamic&&<small className="prompt-tag">动态</small>}
          {item.shadowedBy&&<small className="prompt-tag warn">被取代</small>}
          {item.conflict&&<small className="prompt-tag warn">冲突</small>}
          {!item.present&&<small className="prompt-tag">不存在</small>}
        </button>
        <CollapsePanel open={open===item.id+item.location}><div className="prompt-detail">
          <p className="muted">{item.location}</p>
          {item.shadowedBy&&<p role="note">已被 {item.shadowedBy} 取代，此项不生效。</p>}
          {item.conflict&&<p role="note">{item.conflict}</p>}
          {item.text?<pre className="prompt-text">{item.text}</pre>:<p className="muted">{item.present?"该来源由代码持有，这里只报告位置。":"文件当前不存在。"}</p>}
          {item.editable&&item.present&&<>
            <textarea className="ui-input prompt-editor" aria-label={`编辑 ${item.label} 源文件`} rows={6}
              value={draft?.id===item.id?draft.text:item.text??""}
              onChange={event=>setDraft({id:item.id,text:event.target.value})}/>
            <button type="button" className="ui-btn primary" disabled={busy}
              onClick={()=>void write({layer:"global",id:item.id,action:"edit-source",text:draft?.id===item.id?draft.text:item.text??""})}>
              保存源文件
            </button>
            <p className="muted">保存会改这个文件本身，不写入任何层；代码持有的说明不在这里改。</p>
            {data?.sourceHistory.filter(row=>row.id===item.id).slice(0,3).map(row=><div key={row.at}>
              <p className="muted">{new Date(row.at).toLocaleString()} · {row.actor==="restore"?"恢复":"你"} 改过</p>
              <button type="button" className="ui-btn" disabled={busy}
                onClick={()=>void write({layer:"global",id:item.id,action:"restore-source",at:row.at})}>恢复此版本</button>
            </div>)}
          </>}
        </div></CollapsePanel>
      </li>)}
    </ul>
    {!loading&&!shown.length&&<p className="muted">没有匹配的来源。</p>}
    {!!data?.settings.length&&<>
      {/* 这一块有三十来项，整页 8000 多字符：默认收起，需要时再展开，别把来源目录顶下去 */}
      <Disclosure className="prompt-settings-fold" summary={<span><strong>可编辑文案</strong> · {data.settings.length} 项</span>}>
      <p className="muted">每一项写明当前是默认文本，还是被哪一层改写或停用。程序强制的项没有可编辑文本。</p>
      <ul className="prompt-list setting-list">
        {data.settings.map(item=>{
          const expanded=openSetting===item.id;
          const rows=data.history.filter(row=>row.id===item.id).slice(0,5);
          const layers=Object.keys(item.entries) as ("global"|"project")[];
          return <li key={item.id}>
            <button type="button" className="prompt-row" aria-expanded={expanded}
              onClick={()=>setOpenSetting(expanded?undefined:item.id)}>
              <span className={`prompt-dot ${item.resolved.disabled?"off":"on"}`} aria-hidden/>
              <span className="prompt-label">{item.label}</span>
              <small className="muted">{KIND_LABEL[item.kind]}</small>
              <small className="muted">{item.resolved.summary}</small>
            </button>
            <CollapsePanel open={expanded}><div className="prompt-detail">
              {item.text&&<pre className="prompt-text">{item.text}</pre>}
              {layers.map(layer=><button key={layer} type="button" className="ui-btn" disabled={busy}
                onClick={()=>void write({layer,id:item.id,mode:"revoke",expect:item.entries[layer]})}>
                {layer==="global"?"撤销个人全局":"撤销项目"}（回到默认）
              </button>)}
              <p className="muted">最近改动</p>
              {rows.map(row=><div key={row.at}>
                <p className="muted">{new Date(row.at).toLocaleString()} · {ACTOR[row.actor]??row.actor} · {row.after?row.after.mode:"撤销"}</p>
                {row.diff.removed.slice(0,4).map((line,index)=><p key={`r${index}`} className="prompt-diff del">- {line}</p>)}
                {row.diff.added.slice(0,4).map((line,index)=><p key={`a${index}`} className="prompt-diff add">+ {line}</p>)}
                <button type="button" className="ui-btn" disabled={busy}
                  onClick={()=>void write({layer:layerOf(row.file),id:item.id,action:"restore",at:row.at})}>恢复此版本</button>
              </div>)}
              {!rows.length&&<p className="muted">还没有改动记录。</p>}
            </div></CollapsePanel>
          </li>;
        })}
      </ul>
      </Disclosure>
    </>}
  </>}
  </section>;
}