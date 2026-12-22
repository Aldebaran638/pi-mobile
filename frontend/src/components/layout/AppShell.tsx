// 应用外壳：桌面可折叠侧栏 + 手机滑出抽屉。状态全部由调用方传入，底座不读任何 store。
import type {ReactNode} from "react";
import {PageBackdrop} from "./PageBackdrop";
import "./layout.css";

export function AppShell({children, sidebar, open = false, collapsed = false, height, footer, onScrimClose}:{
  children: ReactNode;
  sidebar?: ReactNode;
  open?: boolean;
  collapsed?: boolean;
  height?: number;
  footer?: ReactNode;
  onScrimClose?: () => void;
}){
  return <div className={`app-shell${open ? " drawer-open" : ""}${collapsed ? " sidebar-collapsed" : ""}${sidebar ? "" : " no-sidebar"}`} style={height ? {height} : undefined}>
    {sidebar && <>
      <button type="button" className="drawer-scrim" aria-label="关闭导航" onClick={onScrimClose}/>
      <aside className="app-sidebar" aria-label="会话导航"><div className="sidebar-inner">{sidebar}</div></aside>
    </>}
    <div className="app-main"><PageBackdrop>{children}</PageBackdrop></div>
    {footer}
  </div>;
}
