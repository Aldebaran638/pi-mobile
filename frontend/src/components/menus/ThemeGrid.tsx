import {useEffect,useRef,useState,type CSSProperties,type PointerEvent} from "react";
import {api} from "../../store/runtime";
import {notify} from "../../store/stores";
import {hideTheme,restoreThemes,snapshotTheme,themeEngine,useTheme} from "../../theme/themeEngine";
import type {ThemePlugin} from "../../theme/themeTypes";
import {DEFAULT_THEME} from "../../theme/defaultTheme";
import {Glyph,Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import "./themes.css";

async function themePack(plugin?:ThemePlugin){
  try{
    const {ticket,name}=await api.themePack(plugin?{mode:"edit",theme:snapshotTheme(plugin)}:{mode:"new"});
    const link=document.createElement("a");link.href=api.themePackUrl(ticket);link.download=name;link.click();
  }catch(error){notify(error instanceof Error?error.message:String(error));}
}
function Tile({plugin,open,onOpen}:{plugin:ThemePlugin;open:boolean;onOpen:(open:boolean)=>void}){
  const mode=useTheme(s=>s.mode), active=useTheme(s=>s.active.id===plugin.id);
  const edit=useRef<HTMLButtonElement>(null), remove=useRef<HTMLButtonElement>(null);
  const drag=useRef<{id:number;x:number;y:number;axis?:"x"|"y";offset:number}|undefined>(undefined);
  const dragged=useRef(false), [offset,setOffset]=useState<number>(), [confirm,setConfirm]=useState(false);
  const deletable=plugin.id!==DEFAULT_THEME.id, reveal=deletable?96:46;
  useEffect(()=>{if(!confirm)return;const timer=setTimeout(()=>{setConfirm(false);onOpen(false);},4000);return()=>clearTimeout(timer);},[confirm,onOpen]);
  const finish=(event:PointerEvent<HTMLButtonElement>)=>{
    const current=drag.current;if(!current||current.id!==event.pointerId)return;
    drag.current=undefined;setOffset(undefined);
    if(current.axis==="x"&&event.type!=="pointercancel"){onOpen(current.offset>=reveal*.45);setConfirm(false);}
    if(current.axis)dragged.current=true;
  };
  return <div className={`theme-tile${active?" active":""}`} style={{"--theme-rail":`${reveal}px`} as CSSProperties} onKeyDown={event=>{
      if(event.key==="Escape"&&open){event.stopPropagation();onOpen(false);setConfirm(false);}
      if(event.key==="Delete"||event.key==="Backspace"){event.preventDefault();onOpen(true);requestAnimationFrame(()=>(remove.current??edit.current)?.focus());}
    }}>
    <div className="theme-actions" aria-hidden={!open} data-open={open || (offset??0)>0}>
      <IconButton ref={edit}  tabIndex={open?0:-1} aria-label={`编辑${plugin.name}`} onClick={()=>{void themePack(plugin);onOpen(false);}}><Icon slot="ui.themeEdit"/></IconButton>
      {deletable&&<IconButton ref={remove}  tabIndex={open?0:-1} aria-label={confirm?"确定删除":`删除${plugin.name}`} onClick={()=>confirm?hideTheme(plugin.id):setConfirm(true)}>{confirm?"确定？":<Icon slot="ui.themeDelete"/>}</IconButton>}
    </div>
    <button type="button" className="theme-choice theme-face" aria-pressed={active} title={plugin.name}
      style={{transform:`translateX(${offset??(open?reveal:0)}px)`,transition:offset===undefined?undefined:"none"}}
      onPointerDown={event=>{if(event.button!==0)return;dragged.current=false;drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,offset:open?reveal:0};}}
      onPointerMove={event=>{
        const current=drag.current;if(!current||current.id!==event.pointerId)return;
        if(event.pointerType==="mouse"&&event.buttons===0){drag.current=undefined;return;}
        const dx=event.clientX-current.x,dy=event.clientY-current.y;
        if(!current.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8){
          current.axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
          if(current.axis==="x")try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* Pointer ended. */}
        }
        if(current.axis!=="x")return;
        current.offset=(open?reveal:0)+dx;setOffset(current.offset>reveal?reveal+Math.min(18,(current.offset-reveal)*.18):Math.max(-18,current.offset<0?current.offset*.18:current.offset));
      }} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onClick={event=>{if(event.detail>0&&dragged.current){dragged.current=false;return;}if(open){onOpen(false);setConfirm(false);}else themeEngine.use(plugin.id);}}>
      <span style={{color:plugin.tokens?.[mode]?.["--accent"]??plugin.tokens?.common?.["--accent"]??"var(--accent)"}}><Glyph markup={plugin.icons?.pi??DEFAULT_THEME.icons.pi} view={48} size={24} stroke={3.8}/></span>
      <span className="theme-choice-name">{plugin.name}</span>
    </button>
  </div>;
}
export function ThemeGrid(){
  const {list,canRestore}=useTheme();
  const [open,setOpen]=useState<string>();
  return <section aria-label="主题插件"><h3>主题插件</h3><div id="menu-themes" className="theme-grid">
    {list.map(plugin=><Tile key={plugin.id} plugin={plugin} open={open===plugin.id} onOpen={visible=>setOpen(visible?plugin.id:undefined)}/>)}
    <button className="theme-choice" onClick={()=>void themePack()}><Icon slot="ui.themeAdd"/>新建主题</button>
    {canRestore&&<button className="theme-choice" onClick={restoreThemes}>恢复已删除的主题</button>}
  </div></section>;
}
