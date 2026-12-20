// 输入区托盘：贴着输入区顶边上沿，从底边往上掀开。
// 只做纯竖直展开，不做位移与缩放——托盘和输入区是一体的，浮空飘过来就散了。
import type {ReactNode} from "react";

export function PullUpTray({className, closing, label, id, children}:{
  className?: string;
  closing?: boolean;
  label?: string;
  id?: string;
  children: ReactNode;
}){
  return <div id={id} className={`pull-tray${closing?" closing":""}${className?` ${className}`:""}`} role="dialog" aria-label={label}>
    <div className="tray-body">{children}</div>
  </div>;
}