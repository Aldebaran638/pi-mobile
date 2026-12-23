// 居中对话框 / 手机端底部面板：同一套结构两种形态。
// 带暗遮罩，点遮罩或按 Esc 关闭，退场由 closing 触发（卸载时机留给调用方）。
import {useEffect, useRef, type CSSProperties, type KeyboardEventHandler, type ReactNode, type Ref} from "react";

// 打开中的弹窗层：Esc 只关最里面那层——面板里再开一个浮层（如依赖选择）时，
// 按 Esc 不该把背后的面板一起关掉，也不该穿透到底层聊天页的「停止生成」。
const layers: {panel: HTMLElement | null; close: () => void}[] = [];
function topLayer(){
  let top: {panel: HTMLElement | null; close: () => void} | undefined;
  let depth = -1;
  for(const layer of layers){
    if(!layer.panel) continue;
    let own = 0;
    for(let node: HTMLElement | null = layer.panel; node; node = node.parentElement) own++;
    if(own >= depth){ depth = own; top = layer; }
  }
  return top;
}

export function ModalSheet({open, closing, onClose, onEscape, className, overlayClassName, label, id, style, panelRef, tabIndex, onKeyDown, children}:{
  open: boolean;
  closing?: boolean;
  onClose: () => void;
  onEscape?: () => void;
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
  const close = useRef(onClose);
  close.current = onClose;
  const escape = useRef(onEscape ?? onClose);
  escape.current = onEscape ?? onClose;
  const layer = useRef<{panel: HTMLElement | null; close: () => void}>({panel: null, close: () => escape.current()});
  const setPanel = (node: HTMLElement | null) => {
    layer.current.panel = node;
    if(typeof panelRef === "function") panelRef(node);
    else if(panelRef) (panelRef as {current: HTMLElement | null}).current = node;
  };
  useEffect(() => {
    if(!open) return;
    const entry = layer.current;
    layers.push(entry);
    // 捕获阶段且立即停止传播：Esc 只关最上层的弹窗。
    const onKey = (event: KeyboardEvent) => {
      if(event.key !== "Escape") return;
      if(!layers.length) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      topLayer()?.close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const index = layers.indexOf(entry);
      if(index >= 0) layers.splice(index, 1);
    };
  }, [open]);
  if(!open) return null;
  return <div id={id} style={style} className={`overlay${closing?" closing":""}${overlayClassName?` ${overlayClassName}`:""}`} onClick={event => { if(event.target === event.currentTarget) onClose(); }}>
    <section ref={setPanel} tabIndex={tabIndex} onKeyDown={onKeyDown} className={`term-panel${closing?" closing":""}${className?` ${className}`:""}`} role="dialog" aria-label={label}>{children}</section>
  </div>;
}
