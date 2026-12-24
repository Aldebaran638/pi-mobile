// 应用外壳：桌面可折叠侧栏 + 手机滑出抽屉。状态全部由调用方传入，底座不读任何 store。
import type {CSSProperties, KeyboardEvent, PointerEvent, ReactNode} from "react";
import {PageBackdrop} from "./PageBackdrop";
import "./layout.css";

export interface SidebarResize {
  width: number;
  min: number;
  max: number;
  resizing: boolean;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

export function AppShell({children, sidebar, open = false, collapsed = false, height, footer, onScrimClose, sidebarResize}:{
  children: ReactNode;
  sidebar?: ReactNode;
  open?: boolean;
  collapsed?: boolean;
  height?: number;
  footer?: ReactNode;
  onScrimClose?: () => void;
  sidebarResize?: SidebarResize;
}){
  const style: CSSProperties & {"--sidebar-width"?: string} = {};
  if(height) style.height = height;
  if(sidebarResize) style["--sidebar-width"] = `${sidebarResize.width}px`;
  return <div className={`app-shell${open ? " drawer-open" : ""}${collapsed ? " sidebar-collapsed" : ""}${sidebar ? "" : " no-sidebar"}${sidebarResize?.resizing ? " resizing" : ""}`} style={Object.keys(style).length ? style : undefined}>
    {sidebar && <>
      <button type="button" className="drawer-scrim" aria-label="关闭导航" onClick={onScrimClose}/>
      <aside className="app-sidebar" aria-label="会话导航"><div className="sidebar-inner">{sidebar}</div></aside>
      {sidebarResize && <div className="sidebar-resizer" role="separator" aria-label="调整侧栏宽度" title="拖动调整侧栏宽度" aria-orientation="vertical" aria-valuemin={sidebarResize.min} aria-valuemax={sidebarResize.max} aria-valuenow={sidebarResize.width} aria-valuetext={`${sidebarResize.width} 像素`} tabIndex={0}
        onPointerDown={sidebarResize.onPointerDown} onPointerMove={sidebarResize.onPointerMove} onPointerUp={sidebarResize.onPointerUp} onPointerCancel={sidebarResize.onPointerCancel} onKeyDown={sidebarResize.onKeyDown}/>}
    </>}
    <div className="app-main"><PageBackdrop>{children}</PageBackdrop></div>
    {footer}
  </div>;
}
