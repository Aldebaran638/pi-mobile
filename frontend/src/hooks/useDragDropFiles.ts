import {useEffect,useRef,useState} from "react";
import type {Attachment} from "../domain/protocol";
import {notify} from "../store/stores";

function read(file:File):Promise<Attachment> {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onerror=()=>reject(reader.error);
    const isImage=/^image\/(png|jpeg|gif|webp|bm[p]|avif)$/i.test(file.type);
    reader.onload=()=>resolve({name:file.name||"attachment",data:String(reader.result).split(",")[1]??"",mime:file.type||"application/octet-stream",isImage});
    reader.readAsDataURL(file);
  });
}
export async function encodeAttachments(files:File[]){
  const output:Attachment[]=[];
  for(const file of files){
    if(file.size>12*1024*1024){notify(`文件过大：${file.name}`);continue;}
    try{output.push(await read(file));}catch{notify(`读取失败：${file.name}`);}
  }
  return output;
}
export function useDragDropFiles(add:(files:File[])=>void){
  const [dragging,setDragging]=useState(false),depth=useRef(0);
  useEffect(()=>{
    const files=(event:DragEvent)=>event.dataTransfer?.types.includes("Files");
    const enter=(event:DragEvent)=>{if(files(event)){event.preventDefault();depth.current++;setDragging(true);}};
    const over=(event:DragEvent)=>{if(files(event))event.preventDefault();};
    const leave=(event:DragEvent)=>{if(files(event)){depth.current=Math.max(0,depth.current-1);if(!depth.current)setDragging(false);}};
    const drop=(event:DragEvent)=>{if(!files(event))return;event.preventDefault();depth.current=0;setDragging(false);add([...event.dataTransfer?.files??[]]);};
    window.addEventListener("dragenter",enter);window.addEventListener("dragover",over);window.addEventListener("dragleave",leave);window.addEventListener("drop",drop);
    return()=>{window.removeEventListener("dragenter",enter);window.removeEventListener("dragover",over);window.removeEventListener("dragleave",leave);window.removeEventListener("drop",drop);};
  },[add]);
  return dragging;
}
