// 零抖动高度容器：展开用 0fr→1fr，移除用 1fr→0fr，都不用 display 或高度硬切。
// 外层严格零边距，间距放在内层，否则收起末端会跳一下。
import {useEffect, useState, type ReactNode} from "react";
import "./atoms.css";

export function CollapsePanel({open, className, children, lazy}:{
  open: boolean;
  className?: string;
  children: ReactNode;
  /** 收起时不渲染内容：任务面板一屏上百行，每个收起行都挂详情就是 20 万字符。 */
  lazy?: boolean;
}){
  // 首次展开后才挂内容，之后常驻（收起动画照旧，不会因为卸载内容而跳）。
  const [mounted, setMounted] = useState(!lazy);
  useEffect(() => { if (open && !mounted) setMounted(true); }, [open, mounted]);
  return <div className={`collapse-wrap${open ? " open" : ""}${className ? ` ${className}` : ""}`} aria-hidden={!open}>
    <div className="collapse-inner">{mounted ? children : null}</div>
  </div>;
}

// 移除中的行：先收 1fr→0fr 并淡出（pointer-events 立即关掉），收完再由父层从状态里删。
export function SmoothRemoveRow({removing, className, children}:{removing: boolean; className?: string; children: ReactNode}){
  return <div className={`removable-row${removing ? " removing" : ""}${className ? ` ${className}` : ""}`}>
    <div className="removable-inner">{children}</div>
  </div>;
}