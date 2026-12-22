// 全站统一的状态零件：StatusDot（列表行左侧色点）与 StatusBadge（行右/卡片角标短标签）。
// 五档语义色全站通用：active 运行中 / ok 完成已放行 / warn 待验证接近上限 / err 报错已拦截 / muted 空闲已归档。
import type {ReactNode} from "react";
import "./atoms.css";

export type StatusTone = "active" | "ok" | "warn" | "err" | "muted";

export function StatusDot({tone = "muted", pulse = false, label, className}:{
  tone?: StatusTone;
  pulse?: boolean;
  label?: string;
  className?: string;
}){
  return <span
    className={`ui-dot ui-tone-${tone}${pulse ? " is-pulse" : ""}${className ? ` ${className}` : ""}`}
    role={label ? "img" : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
  />;
}

export function StatusBadge({tone = "muted", children, className, label, role}:{
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
  label?: string;
  role?: "status";
}){
  return <span className={`ui-badge ui-tone-${tone}${className ? ` ${className}` : ""}`} role={role} aria-label={label}>{children}</span>;
}
