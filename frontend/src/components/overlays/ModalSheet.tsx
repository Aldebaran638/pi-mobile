// 居中对话框 / 手机端底部面板：同一套结构两种形态。
// 带暗遮罩，点遮罩或按 Esc 关闭，退场由 closing 触发（卸载时机留给调用方）。
import {useEffect, type CSSProperties, type KeyboardEventHandler, type ReactNode, type Ref} from "react";

export function ModalSheet({open, closing, onClose, className, overlayClassName, label, id, style, panelRef, tabIndex, onKeyDown, children}:{
  open: boolean;
  closing?: boolean;
  onClose: () => void;
  className?: string;
  overlayClassName?: string;
  label?: string;
  id?: string;
  style?: CSSProperties;
  panelRef?: Ref<HTMLElement>;
  tabIndex?: number;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
  children: ReactNode;
}){
  useEffect(() => {
    if(!open) return;
    // 捕获阶段且立即停止传播：弹窗开着时 Esc 只关弹窗，不穿透到底层聊天页（会触发“停止生成”）。
    const onKey = (event: KeyboardEvent) => {
      if(event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  if(!open) return null;
  return <div id={id} style={style} className={`overlay${closing?" closing":""}${overlayClassName?` ${overlayClassName}`:""}`} onClick={event => { if(event.target === event.currentTarget) onClose(); }}>
    <section ref={panelRef} tabIndex={tabIndex} onKeyDown={onKeyDown} className={`term-panel${closing?" closing":""}${className?` ${className}`:""}`} role="dialog" aria-label={label}>{children}</section>
  </div>;
}