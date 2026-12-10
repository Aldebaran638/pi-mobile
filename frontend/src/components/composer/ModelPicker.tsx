import {useMemo} from "react";
import type {Model} from "../../domain/protocol";
import {send} from "../../store/runtime";
import {useChatStore} from "../../store/stores";
import {useTheme} from "../../theme/themeEngine";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import {Glyph,Icon} from "../common/Icon";
const aliases:Record<string,string>={google:"gemini",zai:"zhipu",glm:"zhipu",kimi:"moonshot",qwen:"qwen",alibaba:"qwen",tencent:"hunyuan",claude:"anthropic",codex:"openai"};
const art=["anthropic","deepseek","gemini","hunyuan","meta","minimax","moonshot","openai","qwen","zhipu"];
function vendor(model:Model){
  const id=`${model.provider} ${model.id}`.toLowerCase();
  return art.find(x=>id.includes(x))??Object.keys(aliases).find(x=>id.includes(x));
}
export function ModelMark({model}:{model?:Model|null}){
  const icons=useTheme(s=>s.active.icons?.models);
  const known=model&&vendor(model);
  if(!known)return <Icon slot="model"/>;
  const key=({gemini:"google",zhipu:"glm",moonshot:"kimi"} as Record<string,string>)[known]??known;
  const icon=icons?.[key], fallback=Object.entries(DEFAULT_THEME.icons.models).find(([name])=>name===key)?.[1];
  if(icon&&icon!==fallback)return <Glyph markup={icon}/>;
  const file=aliases[known]??known;
  return art.includes(file)?<span className="vendor-mark" aria-hidden="true" style={{maskImage:`url(/icons/providers/${file}-96.png)`}}/>:<Icon slot="model"/>;
}
export function ModelPicker(){
  const models=useChatStore(s=>s.models),active=useChatStore(s=>s.session?.model);
  const groups=useMemo(()=>{
    const list=new Map<string,Model[]>();for(const model of models){const group=list.get(model.provider)??[];group.push(model);list.set(model.provider,group);}return [...list];
  },[models]);
  return <div className="ct-pop ct-pop-model" id="model-pop" aria-label="模型目录">
    <p className="pop-title">模型</p>{!groups.length&&<p className="muted">没有可用模型</p>}
    {groups.map(([provider,group])=><details className="model-group" key={provider} open={provider===active?.provider||groups.length===1?true:undefined}>
      <summary><ModelMark model={group[0]}/><span>{provider}</span><small>{group.length}</small></summary>
      {group.map(model=><button className="model-row" key={model.id} type="button" aria-pressed={model.id===active?.id&&model.provider===active?.provider} onClick={()=>send({type:"model",provider:model.provider,id:model.id})}><ModelMark model={model}/><span>{model.name}</span>{model.id===active?.id&&model.provider===active?.provider&&<Icon slot="ui.toolOk" size={16}/>}</button>)}
    </details>)}
  </div>;
}
