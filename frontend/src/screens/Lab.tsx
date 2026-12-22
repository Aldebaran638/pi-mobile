import {useState} from "react";
import {ListRow,Switch} from "../components/common/Atoms";
import {Disclosure} from "../components/common/Disclosure";
import {labSamples} from "../domain/labSamples";
import "./screens.css";

export default function Lab(){
  const [chosen,setChosen]=useState<string[]>([labSamples[0].id]);
  return <section className="screen">
    <header className="screen-head"><h1>AI 实验室</h1><p className="muted">千问 · 前端独立交付 · 已选 {chosen.length} 题</p></header>
    {labSamples.map(sample=>{
      const selected=chosen.includes(sample.id);
      return <article key={sample.id}>
        <ListRow active={selected} title={sample.title} subtitle={`${sample.category} · 预估 L${sample.level}`}
          right={<Switch label={`选择${sample.title}`} checked={selected} onChange={enabled=>setChosen(current=>enabled?[...current,sample.id]:current.filter(id=>id!==sample.id))}/>}/>
        <Disclosure className="lab-sample" defaultOpen={sample.level===1} summary="题面与验收">
          <p>{sample.prompt}</p>
          <p>初始数据：{sample.data}</p>
          <p>仅改动：<code>{sample.scope}</code></p>
          <p>验收：{sample.check}</p>
          <p className="muted">体验：{sample.review}</p>
        </Disclosure>
      </article>;
    })}
  </section>;
}
