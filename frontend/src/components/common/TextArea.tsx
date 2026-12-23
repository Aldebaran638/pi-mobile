// 多行短文本输入（3–5 行）：继承主题底色/边框、满宽、禁原生灰底与拖拽角、焦点与禁用态。
import {forwardRef, type ComponentProps} from "react";
import "./forms.css";

export const TextArea = forwardRef<HTMLTextAreaElement, ComponentProps<"textarea">>(function TextArea({className, rows = 3, ...rest}, ref){
  return <textarea ref={ref} rows={rows} className={`text-area${className ? ` ${className}` : ""}`} {...rest}/>;
});
