// 顶栏锚点下拉面板：玻璃材质、不压暗背景。
// 关闭规矩三条都在这里：点外部空白关、按 Esc 关、点在触发按钮上放过（由按钮自己 toggle，避免关掉又重开）。
import {useEffect, useRef, type ReactNode} from "react";

export function Popover({open, onClose, className, label, id, children}:{
  open: boolean;
  onClose: () => void;
  className?: string;
  label?: string;
  id?: string;
  children: ReactNode;
}){
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if(!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target;
      if(!(target instanceof Node)) return;
      if(panel.current?.contains(target)) return;
      // 触发按钮自己会 toggle：这里再关一次就成了「关掉又开一遍」，菜单动画会重放。
      if(target instanceof Element && target.closest("[data-menu-anchor]")) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      // 子层（如菜单里的主题页）先处理 Esc 并标记，这里不再多退一层。
      if(event.key !== "Escape" || event.defaultPrevented) return;
      onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, onClose]);
  if(!open) return null;
  return <div ref={panel} id={id} className={`menu-pop${className?` ${className}`:""}`} role="dialog" aria-label={label}>{children}</div>;
}