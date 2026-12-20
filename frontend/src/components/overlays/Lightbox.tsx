// 全屏媒体预览层：只提供外壳、关闭约定与右上角操作插槽，手势与缩放留给内容自己。
import {useEffect, type ReactNode, type PointerEvent as ReactPointerEvent, type WheelEvent} from "react";

export function Lightbox({label, actions, children, onClose, className, id, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onWheel, onClick}:{
  label: string;
  id?: string;
  actions?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onWheel?: (event: WheelEvent<HTMLDivElement>) => void;
  onClick?: (event: ReactPointerEvent<HTMLDivElement>) => void;
}){
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if(event.key === "Escape" && !event.defaultPrevented) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div id={id} className={`lightbox${className?` ${className}`:""}`} role="dialog" aria-modal="true" aria-label={label}
    onClick={onClick} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onWheel={onWheel}>
    {children}
    {actions && <div className="lightbox-actions">{actions}</div>}
  </div>;
}
