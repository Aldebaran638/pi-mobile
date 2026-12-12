import {create} from "zustand";
import {bundledThemes} from "./themeCatalog";
import {DEFAULT_THEME} from "./defaultTheme";
import {object} from "../domain/chatModel";
import type {ThemePlugin,Tone,Preset} from "./themeTypes";

const keys = {mode:"pi-theme",active:"pi-theme-plugin",hidden:"pi-theme-hidden"};
export const presets:Preset[]=["slider","chip","vernier","bars","arc","hex"];
const schema={version:"2.1",tokens:{
  accent:["--accent","--accent-strong","--pi-spark","--accent-bg","--accent-ink","--accent-soft","--caret"],
  surface:["--surface-0","--surface-1","--surface-2","--surface-3","--border","--border-hover","--text","--muted","--user-bg","--code-bg"],
  semantic:["--green","--red","--yellow","--green-bg","--red-bg","--yellow-bg","--red-ink","--green-soft","--yellow-soft"],
  common:["--radius-sm","--radius","--radius-md","--radius-lg","--radius-pill"],
  scrollbar:["--scrollbar-size","--scrollbar-gap","--scrollbar-radius","--scrollbar-thumb","--scrollbar-thumb-hover","--scrollbar-track"]},
  iconGroups:Object.keys(DEFAULT_THEME.icons),uiIconSlots:Object.keys(DEFAULT_THEME.icons.ui),
  animationSlots:["fabIdle","fabWaiting","fabThinking","fabGenerating","fabTool","toolIconRunning","toolIconDone","toolPulse","thinkingIcon","thinkingLabel","thinkingToggle","processIconRunning","effortTransition","permTransition","compactBusy","sendReady","fabClick"],
  piMotion:{damp:"number",states:["space","thinking","tool","loading"],onClick:"(cur,state) => impulse"},
  widgetSlots:["thinkSelector"],thinkSelectorPresets:presets,
};
const hidden=new Map<string,ThemePlugin>();
const registry=new Map<string,ThemePlugin>([[DEFAULT_THEME.id,DEFAULT_THEME]]);
function saved(key:string){try{return localStorage.getItem(key);}catch{return null;}}
function remember(key:string,value:string){try{localStorage.setItem(key,value);}catch{/* Optional. */}}
function hiddenIds():string[]{try{const data:unknown=JSON.parse(saved(keys.hidden)||"[]");return Array.isArray(data)?data.filter((item):item is string=>typeof item==="string"):[];}catch{return [];}}
export const useTheme=create<{active:ThemePlugin;mode:Tone;list:ThemePlugin[];canRestore:boolean}>()(()=>({active:DEFAULT_THEME,
  mode:document.documentElement.dataset.theme==="light"?"light":"dark",list:[DEFAULT_THEME],canRestore:false}));
export function validate(plugin:unknown){
  const errors:string[]=[],warnings:string[]=[];
  const value=object(plugin);
  if(!value)return {valid:false,errors:["插件必须是对象"],warnings};
  if(typeof value.id!=="string"||!value.id)warnings.push("缺少字符串字段 id，将自动分配临时 ID");
  if(typeof value.name!=="string")warnings.push("缺少显示名称 name");
  for(const tokenMap of Object.values(object(value.tokens)??{})){
    for(const [key,v] of Object.entries(object(tokenMap)??{})){
      if(!key.startsWith("--")||typeof v!=="string")errors.push(`无效令牌 ${key}`);
      else if(!Object.values(schema.tokens).flat().includes(key))warnings.push(`非标准令牌 ${key}`);
    }
  }
  const widgets=object(value.widgets), widget=widgets?.thinkSelector;
  if(value.widgets!==undefined&&!widgets)errors.push("widgets 必须是对象");
  if(widget!==undefined&&!(typeof widget==="string"&&presets.some(p=>p===widget))&&!(object(widget)?.type==="custom"&&typeof object(widget)?.render==="function"))errors.push("无效的 thinkSelector");
  for(const key of Object.keys(object(value.animations)??{}))if(!schema.animationSlots.includes(key))warnings.push(`非标准动效槽 ${key}`);
  return {valid:errors.length===0,errors,warnings};
}
function merge(base:Record<string,unknown>, override:Record<string,unknown>):Record<string,unknown> {
  const out={...base};
  for(const [key,value] of Object.entries(override)){
    if(["__proto__","constructor","prototype"].includes(key))continue;
    const prev=base[key], nested=object(value), original=object(prev);
    if(value===undefined)continue;
    if(Array.isArray(value)&&Array.isArray(prev))out[key]=Array.from({length:Math.max(prev.length,value.length)},(_,i)=>value[i]??prev[i]);
    else out[key]=nested&&original?merge(original,nested):value;
  }
  return out;
}
let activeKeys:string[]=[];
let style:HTMLStyleElement|undefined;
function apply(active:ThemePlugin,mode:Tone){
  const root=document.documentElement;
  for(const key of activeKeys)root.style.removeProperty(key);
  const values={...active.tokens?.[mode],...active.tokens?.common,...registry.get(active.id)?.tokens?.[mode]};
  activeKeys=Object.keys(values);
  for(const [key,value] of Object.entries(values))root.style.setProperty(key,value);
  root.dataset.theme=mode;root.dataset.themePlugin=active.id;
  root.classList.toggle("theme-default-tool-motion",!active.animations?.toolIconRunning);
  root.classList.toggle("theme-default-process-motion",!active.animations?.processIconRunning);
  if(!style){style=document.createElement("style");style.id="pi-theme-runtime";document.head.append(style);}
  style.textContent=[active.css,...Object.values(active.animations??{})].filter(Boolean).join("\n");
}
function publish(){useTheme.setState({list:[...registry.values()],canRestore:hidden.size>0});}
function use(id:string,save=true){
  const entry=registry.get(id)??DEFAULT_THEME;
  const active=merge(DEFAULT_THEME as unknown as Record<string,unknown>,entry as unknown as Record<string,unknown>) as unknown as ThemePlugin;
  apply(active,useTheme.getState().mode);useTheme.setState({active});if(save)remember(keys.active,active.id);
  return active;
}
let override=false;
export const themeEngine={schemaVersion:schema.version,getSchema:()=>structuredClone(schema),validate,
  register(plugin:unknown){
    const result=validate(plugin);const source=object(plugin);if(!source||!result.valid)return false;
    const id=typeof source.id==="string"&&source.id?source.id:`custom-${registry.size}`;
    if(id===DEFAULT_THEME.id)return false;
    const entry={...source,id,name:typeof source.name==="string"?source.name:id} as unknown as ThemePlugin;
    if(hiddenIds().includes(id)){hidden.set(id,entry);publish();return false;}
    registry.set(id,entry);publish();if((!override&&saved(keys.active)===id)||useTheme.getState().active.id===id)use(id,false);return true;
  },
  unregister(id:string){
    if(id===DEFAULT_THEME.id||!registry.delete(id))return false;
    if(useTheme.getState().active.id===id)use(DEFAULT_THEME.id);publish();return true;
  },
  use,list:()=>[...registry.values()].map(({id,name,swatch})=>({id,name,swatch})),getActive:()=>useTheme.getState().active,
  syncMode:()=>setMode(document.documentElement.dataset.theme==="light"?"light":"dark",false),
};
export function setMode(mode:Tone,save=true){apply(useTheme.getState().active,mode);useTheme.setState({mode});if(save)remember(keys.mode,mode);}
export function hideTheme(id:string){
  const entry=registry.get(id);if(!entry||id===DEFAULT_THEME.id)return;
  hidden.set(id,entry);remember(keys.hidden,JSON.stringify([...new Set([...hiddenIds(),id])]));themeEngine.unregister(id);
}
export function restoreThemes(){for(const [id,entry] of hidden)registry.set(id,entry);hidden.clear();remember(keys.hidden,"[]");publish();}
export function snapshotTheme(theme:ThemePlugin):unknown {
  return JSON.parse(JSON.stringify(theme,(_key,value:unknown)=>typeof value==="function"?{source:String(value)}:value)) as unknown;
}
interface ThemeWindow extends Window {PiThemeEngine?:typeof themeEngine;PI_THEME?:unknown;PI_THEME_PLUGINS_QUEUE?:unknown[]}
const host:ThemeWindow=window;
export function bootTheme(){
  host.PiThemeEngine=themeEngine;
  const queue=host.PI_THEME_PLUGINS_QUEUE??[];
  for(const item of queue)themeEngine.register(item);
  queue.push=(...items)=>{for(const item of items)themeEngine.register(item);return Array.prototype.push.apply(queue,items);};
  host.PI_THEME_PLUGINS_QUEUE=queue;
  if(object(host.PI_THEME)){
    override=true;
    const plugin={id:"custom",...object(host.PI_THEME)};
    if(themeEngine.register(plugin))use(typeof plugin.id==="string"?plugin.id:"custom",false);
  }else use(saved(keys.active)??DEFAULT_THEME.id,false);
  for(const url of bundledThemes){
    const script=document.createElement("script");script.src=url;script.async=false;document.head.append(script);
  }
}
