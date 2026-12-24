// Network rules for the phone: what is allowed, what was refused and why, and per-container edits only.
import {useCallback,useMemo,useState} from "react";
import type {NetworkRule} from "../domain/apps";
import {useRequest} from "../hooks/useRequest";
import {SegmentedControl} from "../components/common/Atoms";
import {api} from "../store/runtime";
import {notify} from "../store/stores";
import "./screens.css";
import {Button,Input} from "../components/common/Controls";
import {FormField} from "../components/common/FormField";
import {StatusBadge} from "../components/common/Status";
import {PageInfo} from "../components/common/PageInfo";

const SOURCE_LABEL:Record<string,string>={
  "global-deny":"全局禁止","container-deny":"容器禁止","global-allow":"全局允许","container-allow":"容器允许","no-match":"未命中，默认拒绝",
};

function ruleText(rule:NetworkRule){return rule.port?`${rule.host}:${rule.port}`:rule.host;}

export default function NetworkRules(){
  // revision re-runs the read after a write: calling the loader by hand would not update the screen.
  const [revision,setRevision]=useState(0);
  const load=useCallback((signal:AbortSignal)=>api.network(signal),[]);
  const {data,error,loading}=useRequest(load,revision);
  const [container,setContainer]=useState("pi-mobile-dev");
  const [target,setTarget]=useState("");
  const [busy,setBusy]=useState(false);
  // 三段分开展示：容器自己的规则、只读的全局规则、最近被拒的记录。
  // 首屏先给「全局」：那是实际生效的那一层；本项目容器多半还没有规则，落在空列表上没信息量。
  const [tab,setTab]=useState<"own"|"global"|"denied">("global");
  const state=useMemo(()=>data,[data]);

  const change=async(action:"allow"|"revoke",value:string)=>{
    const needle=value.trim();
    if(!needle){notify("先填目标，比如 registry.npmjs.org 或 10.0.0.5:8080");return;}
    setBusy(true);
    try{
      await api.networkChange(action,container.trim(),needle);
      setRevision(value=>value+1);
      notify(action==="allow"?`已为 ${container} 放行 ${needle}`:`已撤销 ${needle}`);
    }catch(cause){
      notify(cause instanceof Error?cause.message:"改规则失败");
    }finally{setBusy(false);}
  };

  const own=state?.rules.containers[container.trim()]??[];
  const conflicts=state?.conflicts.filter(item=>item.container===container.trim())??[];

  return <section className="screen network-rules">
    <header className="screen-head screen-head-row">
      <h1>网络规则</h1>
      <PageInfo label="网络规则说明" title="网络规则">
        <p>全局层只能查看；这里只能改指定容器的放行项。</p>
        <p>被全局禁止覆盖时会被标出来。</p>
      </PageInfo>
    </header>
    <FormField label="容器">
      <Input aria-label="容器名" value={container} onChange={event=>setContainer(event.target.value)}/>
    </FormField>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p className="muted">正在读取…</p>}
    {state&&<>
      {conflicts.length>0&&<ul className="net-conflicts" role="alert">
        {conflicts.map(item=><li key={item.target}>{item.target} 已被全局禁止规则覆盖，这条放行不会生效。</li>)}
      </ul>}
      <SegmentedControl label="规则分类" value={tab} onChange={setTab} options={[
        {value:"own",text:"本容器",count:own.length},
        {value:"global",text:"全局",count:state.rules.global.length},
        {value:"denied",text:"已拦截",count:state.rejections.length},
      ]}/>
      {tab==="own"&&<><h2 className="sheet-title">这个容器的放行</h2>
      <ul className="net-list">
        {own.length===0&&<li className="muted">还没有只属于这个容器的规则。</li>}
        {own.map(rule=><li key={ruleText(rule)}>
          <StatusBadge tone={rule.allow?"ok":"err"}>{rule.allow?"放行":"禁止"}</StatusBadge>
          <code>{ruleText(rule)}</code>
          <Button type="button"  disabled={busy} onClick={()=>void change("revoke",ruleText(rule))}>撤销</Button>
        </li>)}
      </ul>
      <div className="net-add">
        <FormField label="目标"><Input className="rule-input" aria-label="要放行的目标" placeholder="主机或 IP[:端口]" value={target} onChange={event=>setTarget(event.target.value)}/></FormField>
        <Button type="button" variant="primary" disabled={busy} onClick={()=>void change("allow",target)}>仅为这个容器放行</Button>
      </div>
      </>}
      {tab==="global"&&<><h2 className="sheet-title">全局规则 · 只读</h2>
      <ul className="net-list readonly">
        {state.rules.global.map(rule=><li key={`g-${ruleText(rule)}`}>
          <StatusBadge tone={rule.allow?"ok":"err"}>{rule.allow?"放行":"禁止"}</StatusBadge>
          <code>{ruleText(rule)}</code>
        </li>)}
      </ul>
      </>}
      {tab==="denied"&&<><h2 className="sheet-title">最近被拒</h2>
      <ul className="net-list">
        {state.rejections.length===0&&<li className="muted">没有拒绝记录。</li>}
        {state.rejections.map((item,index)=><li key={`${item.at}-${item.target}-${index}`}>
          <code>{item.target}</code>
          <small className="muted">{new Date(item.at).toLocaleString()} · {SOURCE_LABEL[item.source]??item.source}</small>
          <small className="muted">{item.reason}</small>
          <Button type="button"  disabled={busy} onClick={()=>void change("allow",item.target)}>仅为这个容器放行</Button>
        </li>)}
      </ul></>}
    </>}
  </section>;
}