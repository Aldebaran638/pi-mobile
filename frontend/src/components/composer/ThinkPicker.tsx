import {useEffect,useRef,useState,type CSSProperties} from "react";
import type {Model} from "../../domain/protocol";
import {send} from "../../store/runtime";
import {useTheme} from "../../theme/themeEngine";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import {Glyph} from "../common/Icon";
const levels=["off","minimal","low","medium","high","xhigh","max"];
const labels=["关闭","极低","低","中","高","极高","最大"];
const widths=[1.6,1.8,2,2.4,2.8,3.2,3.6];
const tier=(level:string)=>Math.max(0,levels.indexOf(level));
export const thinkLabel=(level:string)=>labels[tier(level)]??"关闭";
export function Effort({level}:{level:string}){
  const icons=useTheme(s=>s.active.icons);
  return <span className="effort">{levels.map((value,index)=><Glyph key={value} markup={icons?.effort?.[index]??DEFAULT_THEME.icons.effort[index]??""} stroke={icons?.effortWidths?.[index]??widths[index]} className={tier(level)===index?"ic on":"ic"}/>)}</span>;
}
export function ThinkPicker({level,model,close}:{level:string;model?:Model|null;close:()=>void}){
  const theme=useTheme(s=>s.active);
  const widget=theme.widgets?.thinkSelector??"slider";
  const permitted=levels.filter(value=>value==="off"||model?.reasoning!==false&&model?.thinkingLevelMap?.[value]!==null);
  const [preview,setPreview]=useState<string>();
  const ref=useRef<HTMLDivElement>(null);
  const commit=(index:number)=>{const next=permitted[index];if(next){send({type:"thinking",level:next});setPreview(undefined);}};
  const customRef=useRef({permitted,level,close,commit});customRef.current={permitted,level,close,commit};
  const provider=model?.provider,modelId=model?.id;
  useEffect(()=>{
    const element=ref.current;
    if(typeof widget!=="object"||!element)return;
    const latest=customRef.current;
    const cleanup=widget.render({container:element,levels:latest.permitted,initialIndex:Math.max(0,latest.permitted.indexOf(latest.level)),
      colors:latest.permitted.map(value=>theme.icons?.effortColors?.[tier(value)]??getComputedStyle(document.documentElement).getPropertyValue(`--effort-${tier(value)}`).trim()),
      icons:latest.permitted.map(value=>theme.icons?.effort?.[tier(value)]??DEFAULT_THEME.icons.effort[tier(value)]??""),
      onPreview:index=>setPreview(customRef.current.permitted[index]),onCommit:index=>customRef.current.commit(index),onCancel:()=>customRef.current.close()});
    return()=>{cleanup?.();element.replaceChildren();};
  },[widget,theme,provider,modelId]);
  const current=preview??level;
  const actualIndex=Math.max(0,permitted.indexOf(current));
  return <div className="ct-pop ct-pop-think" id="think-pop"><p className="pop-title">思考强度 · <span className="tsl-cur">{thinkLabel(current)}</span></p>
    {typeof widget==="object"?<div ref={ref}/>:<div className={`think-widget think-${widget}`}>
      {widget==="slider"&&permitted.length>1&&<input aria-label="思考强度" className="tsl-track" type="range" min={0} max={permitted.length-1} value={actualIndex}
        onChange={event=>{const index=Number(event.target.value);if(event.nativeEvent instanceof KeyboardEvent)commit(index);else setPreview(permitted[index]);}}
        onPointerUp={event=>commit(Number(event.currentTarget.value))} onPointerCancel={()=>setPreview(undefined)}
        onKeyUp={event=>{if(["ArrowLeft","ArrowDown","ArrowRight","ArrowUp","Home","End"].includes(event.key))commit(Number(event.currentTarget.value));}}/>}
      <div className="think-stops">{permitted.map((value,index)=><button type="button" className="tsl-stop" key={value} style={{"--level-color":theme.icons?.effortColors?.[tier(value)]??`var(--effort-${tier(value)})`,"--level-height":`${8+index*3}px`} as CSSProperties}
        onClick={()=>commit(index)} aria-pressed={value===current} aria-label={thinkLabel(value)}><i/><span>{thinkLabel(value)}</span></button>)}</div>
    </div>}
  </div>;
}
