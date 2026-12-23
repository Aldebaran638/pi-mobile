// 下拉浮层底座：不压暗背景，负责关闭规矩（点外部、Esc、放过触发按钮）与进退场。
// 传入 anchorRef 时贴着触发按钮定位；open 变 false 先挂 .closing 播退场，到点再卸载。
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject} from "react";
import {createPortal} from "react-dom";

const CLOSE_MS = 200;

export function Popover({open, onClose, className, label, id, role = "dialog", anchorRef, children}:{
  open: boolean;
  onClose: () => void;
  className?: string;
  label?: string;
  id?: string;
  role?: "dialog" | "menu";
  anchorRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}){
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const [show, setShow] = useState(open);
  const [placed, setPlaced] = useState<{top: number; left: number; maxHeight?: number}>();
  useEffect(() => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    if (open) { setShow(true); return; }
    if (!show) return;
    timer.current = window.setTimeout(() => { timer.current = null; setShow(false); }, CLOSE_MS);
    return () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } };
  }, [open, show]);
  const place = useCallback(() => {
    const anchor = anchorRef?.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = panel.current?.offsetWidth ?? 188;
    const margin = 8, gap = 6;
    const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin));
    const belowSpace = window.innerHeight - rect.bottom - gap - margin;
    const aboveSpace = rect.top - gap - margin;
    const cap = Math.min(420, window.innerHeight * 0.56);
    const measured = panel.current?.offsetHeight ?? 0;
    const preferAbove = belowSpace < Math.min(measured || cap, cap) && aboveSpace > belowSpace;
    const maxHeight = Math.max(120, Math.min(preferAbove ? aboveSpace : belowSpace, cap));
    const top = preferAbove ? Math.max(margin, rect.top - gap - maxHeight) : rect.bottom + gap;
    setPlaced({top, left, maxHeight});
  }, [anchorRef]);
  useLayoutEffect(() => {
    if (!open || !anchorRef) return;
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, anchorRef, place]);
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
      event.preventDefault();
      onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, onClose]);
  if(!open && !show) return null;
  const closing = !open;
  const anchored = !!anchorRef;
  const content = <div ref={panel} id={id} role={role} aria-label={label}
    className={`menu-pop${closing ? " closing" : ""}${anchored ? " menu-pop-anchored" : ""}${className ? ` ${className}` : ""}`}
    style={anchored ? {top: placed?.top, left: placed?.left, right: "auto", maxHeight: placed?.maxHeight, visibility: placed ? undefined : "hidden"} : undefined}>{children}</div>;
  // 锚定菜单挂到 body：任务面板等容器带 transform/overflow 时 fixed 会相对容器或被裁剪。
  return anchored ? createPortal(content, document.body) : content;
}
