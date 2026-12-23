import {useEffect,useState} from "react";
import {ListRow,Switch} from "../components/common/Atoms";
import {Button,Input} from "../components/common/Controls";
import {FormField} from "../components/common/FormField";
import {TextArea} from "../components/common/TextArea";
import {Disclosure} from "../components/common/Disclosure";
import {labSamples,labConfig,limits,type LabConfig} from "../domain/labSamples";
import {api} from "../store/runtime";
import "./screens.css";
import "./lab.css";
import LabBatches from "./LabBatches";
import LabTrial from "./LabTrial";

const fields={repeat:"每题次数",minutes:"分钟",requests:"请求数",tokens:"Token"};
const keys=Object.keys(fields) as (keyof typeof fields)[];

export default function Lab(){
  const [config,setConfig]=useState<LabConfig>();
  const [message,setMessage]=useState("正在读取配置…");
  const [retry,setRetry]=useState(0);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    api.labRead(controller.signal).then(data=>{
      if(!controller.signal.aborted){setConfig(data);setMessage("");}
    }).catch(()=>{if(!controller.signal.aborted)setMessage("读取失败");});
    return ()=>controller.abort();
  },[retry]);
  if(!config)return <p role="status">{message}{message==="读取失败"&&<Button onClick={()=>setRetry(retry+1)}>重试</Button>}</p>;
  const {questions}=config;
  const count=questions.filter(q=>q.selected).length;
  const total=count*config.repeat;
  const change=(patch:Partial<LabConfig>)=>{setConfig({...config,...patch});setMessage("未保存");};
  const update=(index:number,patch:Partial<LabConfig["questions"][number]>)=>change({questions:questions.map((q,i)=>i===index?{...q,...patch}:q)});
  const submit=async(action:"save"|"check")=>{
    const result=labConfig.safeParse(config);
    if(!result.success){setMessage(result.error.issues[0]?.message??"配置无效");return;}
    setBusy(true);
    try{
      const next=await api.labWrite(action,result.data);
      if(action==="save")setConfig(next);
      setMessage(action==="save"?"已保存":"参数有效，未启动实验");
    }catch(error){setMessage(error instanceof Error?error.message:"操作失败");}
    finally{setBusy(false);}
  };
  const valid=keys.every(k=>Number.isInteger(config[k])&&config[k]>=1&&config[k]<=limits[k]);
  return <section className="screen lab-editor">
    <header className="screen-head"><h1>AI 实验室</h1><p className="muted">千问 · qwen-lan · 已选 {count} 题</p></header>
    <p>预设约束：minimalist-frontend-ui · 项目前端规范</p>
    <fieldset disabled={busy}>
      <legend>串行 · 每次独立限额</legend>
      <div className="lab-budget">{keys.map(k=><FormField key={k} label={`${fields[k]}（1–${limits[k]}）`} className="lab-field">
        <Input aria-label={fields[k]} type="number" inputMode="numeric" min={1} max={limits[k]} value={config[k]||""} onChange={e=>change({[k]:Number(e.target.value)})}/>
      </FormField>)}</div>
      <p>{valid?`共 ${total} 次 · 最多 ${total*config.requests} 请求 · ${total*config.minutes} 分钟 · ${total*config.tokens} Token`:"请输入范围内的整数"}</p>
      <Button disabled={!valid} onClick={()=>submit("check")}>检查参数</Button>
      <Button disabled={!valid} variant="primary" onClick={()=>submit("save")}>保存配置</Button>
      <p role="status">{message}</p>
      {questions.map((q,i)=>{
        const s=labSamples.find(row=>row.id===q.sample)!;
        const changed=s.prompt!==q.prompt;
        const title=i<labSamples.length?s.title:`${s.title} · 副本 ${i-labSamples.length+1}`;
        return <article key={i}>
          <ListRow active={q.selected} title={title} subtitle={`${s.category} · 预估 L${s.level}`}
            right={<Switch label={`选择${title}`} checked={q.selected} onChange={selected=>update(i,{selected})}/>}/>
          <Disclosure className="lab-sample" defaultOpen={i===0||i>=labSamples.length} summary="题面与验收">
            <FormField label="题面"><TextArea aria-label={`题面 ${title}`} rows={4} value={q.prompt} maxLength={4000} onChange={e=>update(i,{prompt:e.target.value,generic:false})}/></FormField>
            <Button disabled={questions.length>=12} onClick={()=>change({questions:[...questions,{...q,selected:true}]})}>复制题目</Button>
            <Button onClick={()=>update(i,{prompt:s.prompt,generic:false})}>恢复题面</Button>
            <p>初始数据：{s.data}</p><p>仅改动：<code>{s.scope}</code></p>
            {changed?<ListRow title="仅通用检查和人工判断" subtitle="改题后原专属验收失效，请确认" right={<Switch label={`通用检查 ${title}`} checked={q.generic} onChange={generic=>update(i,{generic})}/>}/>:<><p>验收：{s.check}</p><p className="muted">体验：{s.review}</p></>}
          </Disclosure>
        </article>;
      })}
    </fieldset>
    <LabTrial/>
    <LabBatches/>
  </section>;
}
