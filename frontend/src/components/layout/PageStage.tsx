// 非聊天页的阅读舞台：内容统一收敛在居中阅读列里，宽屏不摊大饼。
// 只负责列宽与节奏，不关心页面内容。
import type {ReactNode} from "react";

export function PageStage({className, children}:{className?: string; children: ReactNode}){
  return <div className={`page-stage${className ? ` ${className}` : ""}`}>
    <div className="page-stage-inner">{children}</div>
  </div>;
}