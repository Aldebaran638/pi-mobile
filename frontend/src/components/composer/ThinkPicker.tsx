import {useEffect,useRef,useState,type CSSProperties} from "react";
import type {Model} from "../../domain/protocol";
import {send} from "../../store/runtime";
import {useChatStore} from "../../store/stores";
import {PullUpTray} from "../overlays/PullUpTray";
import {useTheme} from "../../theme/themeEngine";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import {Glyph} from "../common/Icon";
const levels=["off","minimal","low","medium","high","xhigh","max"];
const labels=["关闭","极低","低","中","高","极高","最大"];
const widths=[1.6,1.8,2,2.4,2.8,3.2,3.6];
const tier=(level:string)=>Math.max(0,levels.indexOf(level));
export const thinkLabel=(level:string)=>labels[tier(level)]??"关闭";
// 只有明确写了 reasoning:false 才砍到只剩"关闭"。本地/自定义 provider 的模型经常
// 根本没有 reasoning 字段，缺字段不等于不能思考（按 pi 的型号元数据推导会误判）。
// thinkingLevelMap 里为 null 的档位不支持；xhigh/max 必须显式映射才出现。
function supportedLevels(model?:Model|null){
  if(model?.reasoning===false)return ["off"];
  return levels.filter(value=>{
    const mapped=model?.thinkingLevelMap?.[value];
    if(mapped===null)return false;
    if(value==="xhigh"||value==="max")return mapped!==undefined;
    return true;
  });
}
// 同一请求值只展示一次，优先同名档；供应商自定义值保留第一个可发送的 Pi 档位。
function representatives(supported:string[],model?:Model|null){
  const byEffort=new Map<unknown,string>();
  for(const level of supported){
    const effort=model?.thinkingLevelMap?.[level]??level;
    if(!byEffort.has(effort)||effort===level)byEffort.set(effort,level);
  }
  return byEffort;
}
export function permittedLevels(model?:Model|null){
  const supported=supportedLevels(model);
  const selected=new Set(representatives(supported,model).values());
  return supported.filter(level=>selected.has(level));
}
// 先按 Pi 的顺序在原始档位中夹取，再按实际请求值还原显示档位。
export function clampLevel(level:string,model?:Model|null){
  const supported=supportedLevels(model);
  const index=levels.indexOf(level);
  const chosen=supported.find(value=>levels.indexOf(value)>=index)??supported.at(-1);
  if(!chosen)return "off";
  return representatives(supported,model).get(model?.thinkingLevelMap?.[chosen]??chosen)??chosen;
}
export function Effort({level}:{level:string}){
  const icons=useTheme(s=>s.active.icons);
  return <span className="effort">{levels.map((value,index)=><Glyph key={value} markup={icons?.effort?.[index]??DEFAULT_THEME.icons.effort[index]??""} stroke={icons?.effortWidths?.[index]??widths[index]} className={tier(level)===index?"ic on":"ic"}/>)}</span>;
}
export function ThinkPicker({level,model,close,closing}:{level:string;model?:Model|null;close:()=>void;closing?:boolean}){
  const theme=useTheme(s=>s.active);
  const widget=theme.widgets?.thinkSelector??"slider";
  const permitted=permittedLevels(model);
  const [preview,setPreview]=useState<string>();
  const ref=useRef<HTMLDivElement>(null);
  // 乐观：先改本地，让点击立刻有反馈；发不出去就退回原值（服务端的 state 广播随后会覆盖成真值）
  const commit=(index:number)=>{
    const next=permitted[index];if(!next)return;
    setPreview(undefined);
    const before=useChatStore.getState().session;
    if(before&&before.thinkingLevel!==next)useChatStore.setState({session:{...before,thinkingLevel:next}});
    if(!send({type:"thinking",level:next})&&before)useChatStore.setState({session:before});
  };
  const customRef=useRef({permitted,level,close,commit});customRef.current={permitted,level,close,commit};
  const provider=model?.provider,modelId=model?.id;
  const handle=useRef<{update?(index:number):void;destroy?():void}|undefined>(undefined);
  // 小组件只在"换了实现/主题/模型"时重建。档位变化一律走 update() 平滑对齐：
  // 重建会清空容器、重置 canvas，连带把上方那一行推一下，就是切档时 #btn-refresh 闪跳的根因。
  useEffect(()=>{
    const element=ref.current;
    if(typeof widget!=="object"||!element)return;
    const latest=customRef.current;
    const result=widget.render({container:element,levels:latest.permitted,initialIndex:Math.max(0,latest.permitted.indexOf(latest.level)),
      colors:latest.permitted.map(value=>theme.icons?.effortColors?.[tier(value)]??getComputedStyle(document.documentElement).getPropertyValue(`--effort-${tier(value)}`).trim()),
      icons:latest.permitted.map(value=>theme.icons?.effort?.[tier(value)]??DEFAULT_THEME.icons.effort[tier(value)]??""),
      onPreview:index=>setPreview(customRef.current.permitted[index]),onCommit:index=>customRef.current.commit(index),onCancel:()=>customRef.current.close()});
    // 老插件只返回 cleanup 函数，新插件返回 {update, destroy}
    handle.current=typeof result==="function"?{destroy:result}:(result??undefined);
    return()=>{handle.current?.destroy?.();handle.current=undefined;element.replaceChildren();};
  },[widget,theme,provider,modelId]);
  // 服务端广播把档位改掉（或 pi 把 off 夹到 low）时只同步目标，不重建
  const levelIndex=permitted.indexOf(level);
  useEffect(()=>{if(levelIndex>=0)handle.current?.update?.(levelIndex);},[levelIndex,permitted.length]);
  const current=[preview,level].find(value=>value&&permitted.includes(value))??permitted[0]??"off";
  const actualIndex=Math.max(0,permitted.indexOf(current));
  return <PullUpTray className="ct-pop-think" id="think-pop" closing={closing} label="思考强度面板"><p className="pop-title">思考强度 · <span className="tsl-cur">{thinkLabel(current)}</span></p>
    <div className="pop-body">{typeof widget==="object"?<div ref={ref}/>:<div className={`think-widget think-${widget}`}>
      {widget==="slider"&&permitted.length>1&&<input aria-label="思考强度" className="tsl-track" type="range" min={0} max={permitted.length-1} value={actualIndex}
        onChange={event=>{const index=Number(event.target.value);if(event.nativeEvent instanceof KeyboardEvent)commit(index);else setPreview(permitted[index]);}}
        onPointerUp={event=>commit(Number(event.currentTarget.value))} onPointerCancel={()=>setPreview(undefined)}
        onKeyUp={event=>{if(["ArrowLeft","ArrowDown","ArrowRight","ArrowUp","Home","End"].includes(event.key))commit(Number(event.currentTarget.value));}}/>}
      <div className="think-stops">{permitted.map((value,index)=><button type="button" className="tsl-stop" key={value} style={{"--level-color":theme.icons?.effortColors?.[tier(value)]??`var(--effort-${tier(value)})`,"--level-height":`${8+index*3}px`} as CSSProperties}
        onClick={()=>commit(index)} aria-pressed={value===current} aria-label={thinkLabel(value)}><i/><span>{thinkLabel(value)}</span></button>)}</div>
    </div>}</div>
  </PullUpTray>;
}
