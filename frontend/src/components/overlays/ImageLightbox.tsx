import {useEffect,useRef,useState,type PointerEvent} from "react";
import {useOverlayStore} from "../../store/stores";
import {Icon} from "../common/Icon";

function Viewer({image}:{image:{src:string;alt:string;gallery?:{src:string;alt:string}[]}}){
  const gallery=image.gallery??[];
  const index=gallery.findIndex(item=>item.src===image.src);
  const start=useRef<number|undefined>(undefined);
  function step(delta:number){
    const next=gallery[index+delta];
    if(index>=0&&next)useOverlayStore.setState({image:{...next,gallery}});
  }
  const [view,setView]=useState({scale:1,x:0,y:0});
  const points=useRef(new Map<number,{x:number;y:number}>());
  const dragged=useRef(false);
  const close=()=>useOverlayStore.setState({image:undefined});
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape")close();};document.addEventListener("keydown",key);return()=>document.removeEventListener("keydown",key);
  },[]);
  const move=(event:PointerEvent<HTMLDivElement>)=>{
    const prior=points.current.get(event.pointerId);if(!prior)return;
    const pointer={x:event.clientX,y:event.clientY},other=[...points.current.entries()].find(([id])=>id!==event.pointerId)?.[1];
    points.current.set(event.pointerId,pointer);
    if(other||view.scale>1){
      if(Math.abs(pointer.x-prior.x)+Math.abs(pointer.y-prior.y)>2)dragged.current=true;
      if(dragged.current&&!event.currentTarget.hasPointerCapture(event.pointerId)){try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* Ended. */}}
    }
    if(other){const from=Math.hypot(prior.x-other.x,prior.y-other.y),to=Math.hypot(pointer.x-other.x,pointer.y-other.y);if(from>3)setView(v=>({...v,scale:Math.max(1,Math.min(6,v.scale*to/from))}));}
    else if(view.scale>1)setView(v=>({...v,x:v.x+pointer.x-prior.x,y:v.y+pointer.y-prior.y}));
  };
  return <div className="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="图片预览" onClick={event=>{if(event.target===event.currentTarget&&!dragged.current)close();dragged.current=false;}}
    onPointerDown={event=>{start.current=points.current.size?undefined:event.clientX;if(event.target instanceof HTMLImageElement){dragged.current=false;points.current.set(event.pointerId,{x:event.clientX,y:event.clientY});}}}
    onPointerMove={move} onPointerUp={event=>{
      points.current.delete(event.pointerId);
      if(start.current!==undefined&&view.scale===1&&Math.abs(event.clientX-start.current)>55)step(event.clientX<start.current?1:-1);
      start.current=undefined;
    }} onPointerCancel={event=>{start.current=undefined;points.current.delete(event.pointerId);}}
    onWheel={event=>{const scale=Math.min(6,Math.max(1,view.scale-event.deltaY*.006));setView(scale===1?{scale,x:0,y:0}:{...view,scale});}}>
    <img src={image.src} alt={image.alt} draggable={false} style={{transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}} onDoubleClick={()=>setView(view.scale>1?{scale:1,x:0,y:0}:{scale:2.4,x:0,y:0})}/>
    {index>=0&&gallery.length>1&&<div className="gallery-controls">
      <button className="ui-btn" aria-label="上一张" disabled={!index} onClick={()=>step(-1)}><Icon slot="ui.arrowLeft"/></button>
      {index+1} / {gallery.length}
      <button className="ui-btn" aria-label="下一张" disabled={index===gallery.length-1} onClick={()=>step(1)}><Icon slot="ui.arrowRight"/></button>
    </div>}
    <div className="lightbox-actions">
      <a className="icon-btn" aria-label="保存图片" href={image.src} download onClick={event=>event.stopPropagation()}><Icon slot="ui.download"/></a>
      <button className="icon-btn" aria-label="关闭图片" onClick={close}><Icon slot="ui.x"/></button>
    </div>
  </div>;
}
export function ImageLightbox(){const image=useOverlayStore(s=>s.image);return image?<Viewer image={image} key={image.src}/>:null;}
