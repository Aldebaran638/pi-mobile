// 非聊天页的阅读舞台：内容统一收敛在居中阅读列里，宽屏不摊大饼。
// 只负责列宽与节奏，不关心页面内容；id 保留给路由与测试定位。
import type {ReactNode} from "react";

export function PageStage({id, className, children}:{id?: string; className?: string; children: ReactNode}){
  return <main id={id} className={`page-stage${className ? ` ${className}` : ""}`}>
    <div className="page-stage-inner">{children}</div>
  </main>;
}
