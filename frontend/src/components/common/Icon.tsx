import {createElement, type ReactNode, type CSSProperties} from "react";
import {useTheme} from "../../theme/themeEngine";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import type {ThemePlugin} from "../../theme/themeTypes";


type IconTree<T> = T extends string
  ? ""
  : T extends readonly unknown[]
    ? never
    : T extends object
      ? { [K in Extract<keyof T, string>]: T[K] extends string ? K : `${K}.${IconTree<T[K]>}` }[Extract<keyof T, string>]
      : never;
/** Every registered icon slot from the default theme (literal union; unknown slots fail compile). */
export type IconSlot = Exclude<IconTree<typeof DEFAULT_THEME.icons>, "">;

const tagNames=new Set(["svg","g","path","rect","circle","ellipse","line","polyline","polygon","defs","linearGradient","radialGradient","stop","mask","clipPath","span"]);
const camel:Record<string,string>={class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","stroke-dasharray":"strokeDasharray","stroke-dashoffset":"strokeDashoffset","fill-rule":"fillRule","clip-rule":"clipRule","stroke-opacity":"strokeOpacity","fill-opacity":"fillOpacity","stop-color":"stopColor","stop-opacity":"stopOpacity","clip-path":"clipPath"};
const attrs=new Set(["class","id","d","x","y","x1","x2","y1","y2","cx","cy","rx","ry","r","points","fill","stroke","opacity","transform","viewBox","width","height","offset","gradientUnits","gradientTransform","mask",...Object.keys(camel)]);
function iconNode(element:Element,key:number):ReactNode {
  if(!tagNames.has(element.tagName))return null;
  const props:Record<string,string|number|CSSProperties>={key};
  for(const a of element.attributes)if(attrs.has(a.name))props[camel[a.name]??a.name]=a.value;
  const rawStyle=element.getAttribute("style");
  if(rawStyle){
    const style:Record<string,string>={};
    for(const decl of rawStyle.split(";")){
      const [k,v]=decl.split(":").map(s=>s.trim());
      if(k&&v&&attrs.has(k))style[camel[k]??k]=v;
    }
    props.style=style;
  }
  return createElement(element.tagName,props,Array.from(element.children,iconNode));
}
const cache=new Map<string,ReactNode[]>();
function children(markup:string){
  let found=cache.get(markup);
  if(!found){
    const svg=new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,"image/svg+xml").documentElement;
    found=Array.from(svg.children,iconNode);if(cache.size>300)cache.clear();cache.set(markup,found);
  }
  return found;
}
export function Glyph({markup,size=20,view=24,className="ic",pi=false,stroke=1.8}:{markup:string;size?:number;view?:number;className?:string;pi?:boolean;stroke?:number}){
  if(markup.startsWith("<svg")||markup.startsWith("<span"))return <>{children(markup)}</>;
  const parts=markup.trim().startsWith("<")?children(markup):<path d={markup}/>;
  return <svg className={className} width={size} height={size} viewBox={`0 0 ${view} ${view}`} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {pi?<><g>{parts}</g><circle className="pi-spark" cx="24" cy="7.5" r="0" opacity="0" fill="var(--pi-spark)" stroke="none"/></>:parts}
  </svg>;
}
// 图标表由调用方传入（默认取当前主题插件的图标表）；底座只负责按统一尺寸与描边绘制 SVG。
export function Icon({slot,icons,...props}:{slot:IconSlot;icons?:ThemePlugin["icons"];size?:number;view?:number;className?:string;pi?:boolean;stroke?:number}){
  const active=useTheme(s=>s.active.icons);
  const source=(icons??active) as Record<string,unknown>;
  const value=slot.split(".").reduce<unknown>((node,key)=>node&&typeof node==="object"?(node as Record<string,unknown>)[key]:undefined,source);
  return typeof value==="string"?<Glyph markup={value} {...props}/>:null;
}
