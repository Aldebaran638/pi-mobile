// 无边框图标按钮：统一 .icon-btn 基线（透明、固定触控目标、按压反馈），转发全部原生属性与 ref。
import {forwardRef, type ButtonHTMLAttributes} from "react";

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function IconButton({className, children, ...rest}, ref){
    return <button ref={ref} className={`icon-btn${className?` ${className}`:""}`} {...rest}>{children}</button>;
  },
);