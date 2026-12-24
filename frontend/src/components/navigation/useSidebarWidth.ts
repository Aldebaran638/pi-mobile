// 侧栏宽度偏好：拖动或键盘调节，桌面与移动抽屉共用，保存到本地。
import {useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent} from "react";

export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 560;
export const SIDEBAR_WIDTH_DEFAULT = 280;
const STORAGE_KEY = "pi-sidebar-width";
const KEYBOARD_STEP = 16;

function viewportWidth(){
  return typeof window === "undefined" ? 1440 : window.innerWidth;
}

function maxWidth(viewport: number){
  return Math.max(SIDEBAR_WIDTH_MIN, Math.min(SIDEBAR_WIDTH_MAX, Math.floor(viewport * 0.86)));
}

function clampWidth(value: number, max: number){
  return Math.min(max, Math.max(SIDEBAR_WIDTH_MIN, Math.round(value)));
}

function readWidth(){
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= SIDEBAR_WIDTH_MIN && saved <= SIDEBAR_WIDTH_MAX) return Math.round(saved);
  } catch { /* 存储不可用时使用默认值。 */ }
  return SIDEBAR_WIDTH_DEFAULT;
}

function saveWidth(value: number){
  try { localStorage.setItem(STORAGE_KEY, String(value)); } catch { /* 只影响下次打开。 */ }
}

type Drag = {pointerId: number; startX: number; startWidth: number; lastWidth: number};
type PointerHandler = (event: PointerEvent<HTMLDivElement>) => void;
type KeyHandler = (event: KeyboardEvent<HTMLDivElement>) => void;
export interface SidebarWidthState {
  width: number;
  min: number;
  max: number;
  resizing: boolean;
  onPointerDown: PointerHandler;
  onPointerMove: PointerHandler;
  onPointerUp: PointerHandler;
  onPointerCancel: PointerHandler;
  onKeyDown: KeyHandler;
}

export function useSidebarWidth(): SidebarWidthState {
  const [stored, setStored] = useState(readWidth);
  const [viewport, setViewport] = useState(viewportWidth);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<Drag | undefined>(undefined);
  const max = maxWidth(viewport);
  const width = Math.min(stored, max);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    const onResize = () => setViewport(viewportWidth());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const commit = useCallback((next: number) => {
    const value = clampWidth(next, maxWidth(viewportWidth()));
    setStored(value);
    saveWidth(value);
  }, []);

  const onPointerDown = useCallback<PointerHandler>(event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const startWidth = widthRef.current;
    drag.current = {pointerId: event.pointerId, startX: event.clientX, startWidth, lastWidth: startWidth};
    setResizing(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, []);

  const onPointerMove = useCallback<PointerHandler>(event => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    const next = clampWidth(current.startWidth + event.clientX - current.startX, maxWidth(viewportWidth()));
    current.lastWidth = next;
    setStored(next);
  }, []);

  const finish = useCallback<PointerHandler>(event => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = undefined;
    setResizing(false);
    saveWidth(current.lastWidth);
    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch { /* 指针已经结束。 */ }
  }, []);

  const onKeyDown = useCallback<KeyHandler>(event => {
    const maxNow = maxWidth(viewportWidth());
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      commit(widthRef.current + (event.key === "ArrowLeft" ? -KEYBOARD_STEP : KEYBOARD_STEP));
    } else if (event.key === "Home") {
      event.preventDefault();
      commit(SIDEBAR_WIDTH_MIN);
    } else if (event.key === "End") {
      event.preventDefault();
      commit(maxNow);
    }
  }, [commit]);

  return {width, min: SIDEBAR_WIDTH_MIN, max, resizing, onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish, onKeyDown};
}
