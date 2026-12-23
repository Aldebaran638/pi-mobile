// Read-only view of the pre-send requests captured for the current session.
// Reuses the same onPayload wiring and boundary semantics as the request-wiring module; it never
// mutates state and never proves the provider received the payload.
import {useCallback,useMemo,useState} from "react";
import type {RequestSnapshot,SessionRequestsView,SessionTraceView,TimelineStep} from "../domain/apps";
import {api,navigate} from "../store/runtime";
import {useChatStore} from "../store/stores";
import {useRequest} from "../hooks/useRequest";
import {Disclosure} from "../components/common/Disclosure";
import "./screens.css";
import "./requestTrace.css";
import {Button} from "../components/common/Controls";
import {FormField} from "../components/common/FormField";
import {StatusDot} from "../components/common/Status";

const KIND_LABEL:Record<RequestSnapshot["kind"],string>={"preview":"预览","pre-send":"发送前","sent":"已发出"};
// A part is either a whole payload slice (messages/tools/params) or a system-prompt source (system:<name>).
// The name comes straight from Pi's section tags, so an unknown tag still gets a readable label.
function partLabel(part:string):string{
  if(part.startsWith("system:")){
    const name=part.slice(7);
    if(name.startsWith("project:"))return `项目文件 · ${name.slice(8)}`;
    const names:Record<string,string>={preamble:"前导",tools:"工具",rules:"规则",docs:"文档",addendum:"附注",skills:"技能目录",cwd:"工作目录",task_board:"任务表"};
    return `系统提示词 · ${names[name]??name}`;
  }
  return {messages:"消息",tools:"工具声明",params:"请求参数"}[part]??part;
}
const SOURCE_LABEL:Record<RequestSnapshot["source"],string>={chat:"模型对话",compaction:"压缩摘要边界"};
// The unified timeline reads a turn top to bottom: a send carries its parts and the change from the
// previous send, then the model return, tool execution and task changes that the trace really recorded.
const BOUNDARY_LABEL:Record<string,string>={input:"用户输入",send:"发送尝试",response:"模型返回",tool:"工具执行",task:"任务表变更",context:"上下文压缩",end:"本轮结束"};
const DIFF_LABEL:Record<string,string>={changed:"变更",added:"新增",removed:"移除"};
type Attempt={attempt:number;kind:RequestSnapshot["kind"];firstAt:string;parts:RequestSnapshot[]};
type Group={requestId:string;firstAt:string;replyId?:string;attempts:Attempt[]};
// Newest-first flat list from the server, regrouped into requests and attempts, then ordered
// oldest-first so the conversation reads top to bottom.
function groupSnapshots(rows:RequestSnapshot[]):Group[] {
  const groups=new Map<string,Group>();
  for(const row of [...rows].reverse()) {
    let group=groups.get(row.requestId);
    if(!group){group={requestId:row.requestId,firstAt:row.at,attempts:[]};groups.set(row.requestId,group);}
    let attempt=group.attempts.find(entry=>entry.attempt===row.attempt);
    if(!attempt){attempt={attempt:row.attempt,kind:row.kind,firstAt:row.at,parts:[]};group.attempts.push(attempt);}
    attempt.parts.push(row);
    if(row.replyId)group.replyId=row.replyId;
  }
  for(const group of groups.values()) {
    group.attempts.sort((left,right)=>left.attempt-right.attempt);
    // Parts keep the server's emission order, which is the real order of the prompt.
  }
  return [...groups.values()].sort((left,right)=>left.firstAt.localeCompare(right.firstAt));
}

// Ordered multiset line diff: lines present in base but not target (and vice versa), keeping order.
function lineDiff(base: string, target: string): {removed: string[]; added: string[]} {
  const bLines = base.split("\n");
  const tLines = target.split("\n");
  const tCount = new Map<string, number>();
  for (const line of tLines) tCount.set(line, (tCount.get(line) ?? 0) + 1);
  const removed: string[] = [];
  for (const line of bLines) {
    const c = tCount.get(line) ?? 0;
    if (c > 0) tCount.set(line, c - 1);
    else removed.push(line);
  }
  const bCount = new Map<string, number>();
  for (const line of bLines) bCount.set(line, (bCount.get(line) ?? 0) + 1);
  const added: string[] = [];
  for (const line of tLines) {
    const c = bCount.get(line) ?? 0;
    if (c > 0) bCount.set(line, c - 1);
    else added.push(line);
  }
  return {removed, added};
}
// First attempt of a request carries the representative parts for comparison.
function partsOf(group: Group): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of group.attempts[0]?.parts ?? []) map[part.part] = part.text;
  return map;
}
type CompareRow = {part: string; status: "added" | "removed" | "changed"; removed: string[]; added: string[]};
function compareParts(base: Group, target: Group): CompareRow[] {
  const b = partsOf(base);
  const t = partsOf(target);
  const rows: CompareRow[] = [];
  for (const part of new Set([...Object.keys(b), ...Object.keys(t)])) {
    const bt = b[part];
    const tt = t[part];
    if (bt === tt) continue;
    if (bt === undefined) rows.push({part, status: "added", removed: [], added: tt!.split("\n")});
    else if (tt === undefined) rows.push({part, status: "removed", removed: bt.split("\n"), added: []});
    else {
      const diff = lineDiff(bt, tt);
      if (diff.removed.length || diff.added.length) rows.push({part, status: "changed", ...diff});
    }
  }
  return rows;
}

// One row of the unified timeline: the boundary and what happened, and for a send step the captured
// parts and the per-part change from the previous send. A send step that changed nothing shows only its parts.
function TimelineStepRow({step}:{step:TimelineStep}){
  const isSend=step.boundary==="send";
  return <li className={`trace-step${isSend?" trace-send":""}`}>
    <div className="trace-step-head">
      <span className="prompt-label">{step.rewrite?"参数改写":BOUNDARY_LABEL[step.boundary]??step.boundary}</span>
      <small className="muted">{new Date(step.at).toLocaleTimeString()}</small>
    </div>
    <p className="trace-summary">{step.summary}</p>
    {step.rewrite&&<Disclosure className="req-part" summary={<span className="prompt-row"><span className="prompt-label">{step.actor} · 改写前后</span></span>}>
      <pre className="req-text">改写前：{step.rewrite.before}{"\n"}改写后：{step.rewrite.after}</pre>
    </Disclosure>}
    {step.incomplete&&<p className="muted">记录不完整，无法比较相邻请求。</p>}
    {step.diff&&step.diff.length>0&&<div className="trace-diff">
      {step.diff.map(row=><span key={row.part} className={`trace-diff-row ${row.kind}`}>{partLabel(row.part)} · {DIFF_LABEL[row.kind]}</span>)}
    </div>}
    {isSend&&step.parts&&step.parts.map(part=><Disclosure key={part.part} className="req-part" summary={<>
      <span className="prompt-label">{partLabel(part.part)}</span>
      <small className="muted">{part.irreducible?(part.truncated?"已截断 · 不可还原":"不可还原"):`${part.text.length} 字符`}</small>
    </>}>
      <pre className="req-text">{part.text}</pre>
    </Disclosure>)}
  </li>;
}

export default function RequestInspect(){
  const sessionFile=useChatStore(s=>s.session?.sessionFile);
  const [revision,setRevision]=useState(0);
  const load=useCallback((signal:AbortSignal)=>api.sessionRequests(sessionFile,signal),[sessionFile]);
  const {data,error,loading}=useRequest<SessionRequestsView>(load,revision);
  const groups=useMemo(()=>data?groupSnapshots(data.snapshots):[],[data]);
  const loadTrace=useCallback((signal:AbortSignal)=>api.sessionTrace(sessionFile,signal),[sessionFile]);
  const traceData=useRequest<SessionTraceView>(loadTrace,revision);
  const [baseId,setBaseId]=useState<string|null>(null);
  const [targetId,setTargetId]=useState<string|null>(null);
  // Defaults fall back to the two newest requests so the compare view is always populated.
  const target=groups.find(g=>g.requestId===targetId)??groups[groups.length-1];
  const base=groups.find(g=>g.requestId===baseId)??groups[groups.length-2];
  const compareRows=base&&target?compareParts(base,target):[];
  if(!sessionFile)return <section className="screen tools"><header className="screen-head"><h1>请求检查</h1></header>
    <div className="empty-action">
      <p className="muted">先打开一个会话：这里列的是那个会话真正发出的请求。</p>
      <Button type="button"  onClick={()=>navigate({screen:"sessions"})}>去最近会话</Button>
    </div></section>;
  return <section className="screen tools">
    <header className="screen-head">
      <h1>请求检查</h1>
      <p>这里是从当前会话读到的发送前请求，只读，不会改动任何东西。</p>
      <div className="req-boundary" role="note">
        <span>边界：<strong>发送前观察</strong></span>
        <span>服务商是否收到：<strong>未知</strong></span>
        <span>历史：<strong>仅本次运行捕获</strong></span>
        <span>隐藏传输重试：<strong>未知</strong></span>
        <span>未发送字段：<strong>服务端补充不可见</strong></span>
      </div>
    </header>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p className="muted">正在读取…</p>}
    {data&&<>
      <p className="muted req-hint">只有本进程运行期间捕获到的请求会出现在这里；更早的历史不会用当前配置重建。</p>
      <ul className="prompt-list">
        {groups.length===0&&<li className="muted">这个会话还没有捕获到请求。发一条消息后再来看。</li>}
        {groups.map((group,index)=>{
          const attempts=group.attempts;
          return <li key={group.requestId}>
            <Disclosure className="req-group" defaultOpen={index===groups.length-1} summary={<>
              <StatusDot tone="active"/>
              <span className="prompt-label">请求 {groups.length-index}</span>
              <small className="muted">{attempts.length>1?`${attempts.length} 次尝试`:"1 次尝试"} · {SOURCE_LABEL[attempts[0]?.parts[0]?.source ?? "chat"]} · {KIND_LABEL[attempts[0]?.kind ?? "pre-send"]}</small>
            </>}>
              <div className="req-meta">
                <span>{new Date(group.firstAt).toLocaleTimeString()}</span>
                {group.replyId&&<span>已关联回复</span>}
              </div>
              {attempts.map(attempt=>
                <div key={attempt.attempt} className="req-attempt">
                  <div className="req-attempt-head">
                    <span>尝试 {attempt.attempt}</span>
                    <small className="muted">{KIND_LABEL[attempt.kind]} · {new Date(attempt.firstAt).toLocaleTimeString()}</small>
                  </div>
                  {attempt.parts.map(part=><Disclosure key={part.part} className="req-part" summary={<>
                    <span className="prompt-label">{partLabel(part.part)}</span>
                    <small className="muted">{part.irreducible?(part.truncated?"已截断 · 不可还原":"不可还原"):`${part.text.length} 字符`}</small>
                  </>}>
                    <pre className="req-text">{part.text}</pre>
                  </Disclosure>)}
                </div>)}
            </Disclosure>
          </li>;
        })}
      </ul>
      {data&&data.occupancy.length>0&&<section className="req-occupancy">
        <h2 className="req-title">上下文占用</h2>
        <p className="req-hint">按请求分段估算 Token（{data.occupancy[0]?.method??"估算"}）；逐段只是估算，服务商实际计费以下方“实测”为准，两者不互相充当。</p>
        {data.occupancy.map(o=><div key={o.requestId??"o"} className="occ-card">
          <div className="occ-head">请求 {o.requestId??"?"} · 归属 ≈ {o.attributedTokens} token</div>
          {o.parts.map(p=><div key={p.part} className="occ-part">{partLabel(p.part)} · {p.chars} 字 ≈ {p.tokens} token</div>)}
          {o.real
            ?<div className="occ-real">实测：输入 {o.real.input} · 输出 {o.real.output} · 缓存读 {o.real.cacheRead} · 缓存写 {o.real.cacheWrite}{o.real.reasoning!==undefined?` · 推理 ${o.real.reasoning}`:""} · 合计 {o.real.total}</div>
            :<div className="occ-real occ-none">实测：无（未上报、中断或缺少用量）</div>}
          {o.real&&o.unattributedInput!==undefined&&<div className="occ-unattr">不可归属：{o.unattributedInput} token（服务商结构开销 + 估算误差，不为负）</div>}
        </div>)}
      </section>}
      {traceData.error&&<p role="alert">轨迹读取失败：{traceData.error}</p>}
      {traceData.data&&<section className="req-trace">
        <h2 className="req-title">运行轨迹</h2>
        <p className="req-hint">这一轮实际发生了什么：发送尝试带着发送前的内容，相邻两次发送只列出变化的来源，然后是模型返回、工具执行和任务表变更。</p>
        <ol className="trace-list">
          {traceData.data.steps.length===0&&<li className="muted">这个会话还没有记录到轨迹。发一条消息后再来看。</li>}
          {traceData.data.steps.map((step,index)=><TimelineStepRow key={index} step={step}/>)}
        </ol>
      </section>}
      {groups.length>=2&&<section className="req-compare">
        <h2 className="req-title">比较差异</h2>
        <p className="req-hint">选两个请求，按来源列出内容变化；完全相同的来源不显示。</p>
        <div className="req-compare-selects">
          <FormField label="基准"><select value={base?.requestId??""} onChange={e=>setBaseId(e.target.value)}>
            {groups.map((g,i)=><option key={g.requestId} value={g.requestId}>请求 {groups.length-i}</option>)}</select></FormField>
          <FormField label="对比"><select value={target?.requestId??""} onChange={e=>setTargetId(e.target.value)}>
            {groups.map((g,i)=><option key={g.requestId} value={g.requestId}>请求 {groups.length-i}</option>)}</select></FormField>
        </div>
        <div className="req-compare-result">
          {compareRows.length===0&&<p className="muted">这两个请求的内容完全一致，没有差异。</p>}
          {compareRows.map(row=><div key={row.part} className="req-diff-block">
            <div className="req-diff-head">{partLabel(row.part)} · <em className={row.status}>{row.status==="added"?"新增":row.status==="removed"?"移除":"变更"}</em></div>
            {row.removed.map((line,i)=><div key={"r"+i} className="req-diff-removed">- {line}</div>)}
            {row.added.map((line,i)=><div key={"a"+i} className="req-diff-added">+ {line}</div>)}
          </div>)}
        </div>
      </section>}
      <Button type="button"  onClick={()=>setRevision(value=>value+1)}>刷新</Button>
    </>}
  </section>;
}
