// 全屏覆盖层：没有打开/关闭语义的那种（拖拽提示、沙箱页面壳）。
// 需要遮罩关闭、退场动画的对话框请用 ModalSheet，别在这里加参数把它变成第二个 ModalSheet。
import type {ReactNode} from "react";

export function ScreenLayer({className, role, children}:{className: string; role?: string; children: ReactNode}){
  return <div className={`screen-layer ${className}`} role={role}>{children}</div>;
}
