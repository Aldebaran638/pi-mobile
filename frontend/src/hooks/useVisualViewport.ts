import {useEffect,useState} from "react";
export function useVisualViewport(){
  const [height,setHeight]=useState<number>();
  useEffect(()=>{
    const viewport=window.visualViewport;if(!viewport)return;
    const update=()=>setHeight(viewport.scale===1&&innerHeight-viewport.height>80?viewport.height:undefined);
    viewport.addEventListener("resize",update);update();return()=>viewport.removeEventListener("resize",update);
  },[]);
  return height;
}
