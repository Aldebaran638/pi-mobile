// 全站背景幕布：常驻在内容区最底层，5 个槽位交给主题插件填充。
// 基础态 display:none，没有启用它的主题零渲染零开销；内容区在它之上，所以永远不吃事件。
import {createContext, useContext, useRef, type ReactNode, type RefObject} from "react";

const BackdropRef = createContext<RefObject<HTMLDivElement | null> | null>(null);

/** 取当前页面的背景层引用，供视差等动效写入自定义属性；没有幕布时返回 null。 */
export function usePageBackdrop(){
  return useContext(BackdropRef);
}

export function PageBackdrop({children}:{children:ReactNode}){
  const ref = useRef<HTMLDivElement>(null);
  return <BackdropRef.Provider value={ref}>
    <div className="theme-backdrop" aria-hidden="true" ref={ref}>
      <span className="theme-bg-base"/><span className="theme-bg-far"/><span className="theme-bg-near"/><span className="theme-bg-grain"/><span className="theme-bg-vignette"/>
    </div>
    {children}
  </BackdropRef.Provider>;
}