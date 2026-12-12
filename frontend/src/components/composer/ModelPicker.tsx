import {useMemo} from "react";
import type {Model} from "../../domain/protocol";
import {resolveVendor,vendorArtName,vendorNames,type Vendor} from "../../domain/modelVendor";
import {send} from "../../store/runtime";
import {useChatStore} from "../../store/stores";
import {useTheme} from "../../theme/themeEngine";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import {Glyph,Icon} from "../common/Icon";

// 基座只给部分厂家画了内联 SVG，没画的（混元、Meta）落到 PNG 遮罩。
// 这里放宽成字符串索引：vendor 列表比内置图标表长。
const builtinIcons: Record<string, string | undefined> = DEFAULT_THEME.icons.models;

// 三档来源：主题给的图标 → 基座内联 SVG → 品牌 PNG 遮罩。内联优先，因为 PNG 要走网络，
// 失败时那行就只剩一个空框。
export function ModelMark({model}:{model?:Model|null}){
  const icons=useTheme(s=>s.active.icons?.models);
  const vendor=model?resolveVendor(model.provider,model.name,model.id):undefined;
  if(!vendor)return <Icon slot="model"/>;
  const themed=icons?.[vendor];
  if(themed&&themed!==builtinIcons[vendor])return <Glyph markup={themed}/>;
  const builtin=builtinIcons[vendor];
  if(builtin)return <Glyph markup={builtin}/>;
  return <span className="vendor-mark" aria-hidden="true" style={{maskImage:`url(/icons/providers/${vendorArtName(vendor)}-96.png)`}}/>;
}

// 供应商标题：认识的就给厂家名，再补上原始 id（provier id 往往很长，缩略显示）。
function providerLabel(provider:string){
  const vendor:Vendor|undefined=resolveVendor(provider);
  return {vendor:vendor?vendorNames[vendor]:undefined,raw:provider};
}

export function ModelPicker({closing}:{closing?:boolean}={}){
  const models=useChatStore(s=>s.models),active=useChatStore(s=>s.session?.model);
  const groups=useMemo(()=>{
    const list=new Map<string,Model[]>();for(const model of models){const group=list.get(model.provider)??[];group.push(model);list.set(model.provider,group);}return [...list];
  },[models]);
  return <div className={`ct-pop ct-pop-model${closing?" closing":""}`} id="model-pop" aria-label="模型目录">
    <p className="pop-title">模型</p>{!groups.length&&<p className="muted">没有可用模型</p>}
    {groups.map(([provider,group])=>{
      const label=providerLabel(provider);
      const isActive=provider===active?.provider;
      return <details className="model-group" key={provider} open={isActive||groups.length===1?true:undefined}>
        <summary className={isActive?"active":""} title={provider}><ModelMark model={group[0]}/><span className="provider-name">{label.vendor??label.raw}</span>{label.vendor&&<span className="provider-id">{label.raw}</span>}<small>{group.length}</small></summary>
        {group.map(model=>{
          const current=model.id===active?.id&&model.provider===active?.provider;
          return <button className="model-row" key={model.id} type="button" aria-pressed={current} title={model.id} onClick={()=>send({type:"model",provider:model.provider,id:model.id})}><span>{model.name}</span>{current&&<Icon slot="ui.toolOk" size={16}/>}</button>;
        })}
      </details>;
    })}
  </div>;
}