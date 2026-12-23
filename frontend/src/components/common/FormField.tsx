// 纵向字段壳：标签在上、控件 100% 满宽，可选说明与校验提示；替代散落的 .ui-field 局部样式。
import type {ReactNode} from "react";
import "./forms.css";

export function FormField({label, hint, error, className, children}:{
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}){
  return <label className={`form-field${className ? ` ${className}` : ""}`}>
    {label !== undefined && label !== null && <span className="form-field-label">{label}</span>}
    {children}
    {hint !== undefined && hint !== null && !error && <span className="form-field-hint">{hint}</span>}
    {error !== undefined && error !== null && <span className="form-field-error" role="alert">{error}</span>}
  </label>;
}
