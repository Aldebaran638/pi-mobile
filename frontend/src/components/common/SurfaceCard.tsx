// 统一表面容器：细描边 + 圆角 + 面板底色。
// 基线只在显式 surface 时启用——既有卡片各自有表面样式，默认透传 className 才能保证长相不变。
import type {HTMLAttributes} from "react";
import "./surface.css";

export function SurfaceCard({className, surface, children, ...rest}: HTMLAttributes<HTMLDivElement> & {surface?: boolean}){
  const classes = [surface ? "surface" : "", "surface-card", className].filter(Boolean).join(" ");
  return <div className={classes} {...rest}>{children}</div>;
}