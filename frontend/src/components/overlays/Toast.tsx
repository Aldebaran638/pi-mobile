// 全局轻提示条：只读、不吃事件，超长文本自己换行。
import type {ReactNode} from "react";

export function Toast({className, children}:{className?: string; children: ReactNode}){
  return <div className={`toast${className?` ${className}`:""}`} role="status">{children}</div>;
}
