// 非聊天页的统一控件：Button 与 Input。screens/ 里不允许再直接裸写 <button>/<input>（门禁 native-control-in-screen）。
import type {ComponentProps} from "react";
import "./atoms.css";

export function Button({variant, className, type = "button", ...rest}: ComponentProps<"button"> & {
  variant?: "primary" | "danger";
}){
  return <button {...rest} type={type} className={`ui-btn${variant ? ` ${variant}` : ""}${className ? ` ${className}` : ""}`}/>;
}

export function Input({className, ...rest}: ComponentProps<"input">){
  return <input {...rest} className={`ui-input${className ? ` ${className}` : ""}`}/>;
}
