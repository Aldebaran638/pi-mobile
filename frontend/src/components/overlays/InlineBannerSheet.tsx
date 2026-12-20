// 底部阻断条：不带遮罩，压在聊天区下方而不遮住它。
// 入场只做位移不做透明渐变——动画卡住时按钮也必须是可见可点的。
import type {ReactNode} from "react";

export function InlineBannerSheet({className, closing, label, children}:{
  className?: string;
  closing?: boolean;
  label?: string;
  children: ReactNode;
}){
  return <section className={`pending-dialog${closing?" closing":""}${className?` ${className}`:""}`} role="dialog" aria-label={label}>{children}</section>;
}
