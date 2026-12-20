import {useMemo} from "react";
import {Disclosure} from "../common/Disclosure";
import {PullUpTray} from "../overlays/PullUpTray";
import type {Model} from "../../domain/protocol";
import {resolveModelVendor,resolveVendor,vendorNames,type Vendor} from "../../domain/modelVendor";
import {send} from "../../store/runtime";
import {useChatStore} from "../../store/stores";
import {useTheme} from "../../theme/themeEngine";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import {Glyph,Icon} from "../common/Icon";

// 放宽成字符串索引：vendor 列表比内置图标表长（主题也可能只覆盖一部分）。
const builtinIcons: Record<string, string | undefined> = DEFAULT_THEME.icons.models;

// 两档来源：主题给的图标 → 基座内联 SVG。全部厂商都有内联线稿，不再走 PNG 遮罩。
// Glyph 默认是"线稿图标"的画法（fill:none + stroke:currentColor），而厂家 logo 是实心填充
// 路径，所以厂家图标一律带 .vendor-svg 把画法翻回来；GLM 这类线稿厂商自带行内 style，优先级更高。
// variant="provider" 给供应商分组标题用（只看 provider），默认按模型自己判厂家：
// 百炼代理下的 DeepSeek/GLM 要显示各自的图标，不能显示代理方 Qwen 的。
export function ModelMark({model,variant="model",size=20}:{model?:Model|null;variant?:"model"|"provider";size?:number}){
  const icons=useTheme(s=>s.active.icons?.models);
  const vendor=model?(variant==="provider"?resolveVendor(model.provider,model.name,model.id):resolveModelVendor(model)):undefined;
  if(!vendor)return <Icon slot="model" size={size} className="ic model-mark"/>;
  const themed=icons?.[vendor];
  if(themed&&themed!==builtinIcons[vendor])return <Glyph markup={themed} size={size} className="ic model-mark vendor-svg"/>;
  const builtin=builtinIcons[vendor];
  if(builtin)return <Glyph markup={builtin} size={size} className="ic model-mark vendor-svg"/>;
  return <Icon slot="model" size={size} className="ic model-mark"/>;
}

// 供应商标题：认识的就给厂家名，再补上原始 id（provier id 往往很长，缩略显示）。
function providerLabel(provider:string){
  const vendor:Vendor|undefined=resolveVendor(provider);
  return {vendor:vendor?vendorNames[vendor]:undefined,raw:provider};
}

// 同一个供应商下按厂家聚拢：目录顺序是编译进 pi 的，后加进来的模型（例如刚上线的
// GLM-5.4）只能排在末尾，落在别的厂家中间。这里按厂家名稳定排序，同厂家内部保留原序，
// 于是 DeepSeek / GLM / Qwen 各自成块，新模型自然落到自己那一族旁边。
function groupByVendor(group:Model[]){
  return group
    .map((model,index)=>({model,index,vendor:resolveModelVendor(model)??"zz"}))
    .sort((a,b)=>a.vendor===b.vendor?a.index-b.index:a.vendor<b.vendor?-1:1)
    .map(entry=>entry.model);
}

export function ModelPicker({closing}:{closing?:boolean}={}){
  const models=useChatStore(s=>s.models),active=useChatStore(s=>s.session?.model);
  const groups=useMemo(()=>{
    const list=new Map<string,Model[]>();for(const model of models){const group=list.get(model.provider)??[];group.push(model);list.set(model.provider,group);}
    return [...list].map(([provider,group]):[string,Model[]]=>[provider,groupByVendor(group)]);
  },[models]);
  return <PullUpTray className="ct-pop-model" id="model-pop" closing={closing} label="模型目录">
    <div className="pop-body">{!groups.length&&<p className="muted">没有可用模型</p>}
    {groups.map(([provider,group])=>{
      const label=providerLabel(provider);
      const isActive=provider===active?.provider;
      return <Disclosure key={provider} className="model-group" defaultOpen={isActive||groups.length===1} summary={<>
        <ModelMark model={group[0]} variant="provider"/><span className="provider-name">{label.vendor??label.raw}</span>{label.vendor&&<span className="provider-id">{label.raw}</span>}<small>{group.length}</small>
      </>}>
        {group.map(model=>{
          const current=model.id===active?.id&&model.provider===active?.provider;
          return <button className="model-row" key={model.id} type="button" aria-pressed={current} title={model.id} onClick={()=>send({type:"model",provider:model.provider,id:model.id})}><ModelMark model={model} size={16}/><span>{model.name}</span>{current&&<Icon slot="ui.toolOk" size={16}/>}</button>;
        })}
      </Disclosure>;
    })}</div>
  </PullUpTray>;
}