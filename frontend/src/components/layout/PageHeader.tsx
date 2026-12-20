// 统一顶栏骨架：左操作区 / 中标题区 / 右操作区。
// 中间槽吃剩余宽度并允许收缩，标题再长也只在自己的格子里截断，不会把两侧按钮挤走。
import type {ReactNode} from "react";

export function PageHeader({className, left, main, right, mainClassName="topbar-main"}:{
  className?: string;
  left?: ReactNode;
  main: ReactNode;
  right?: ReactNode;
  mainClassName?: string;
}){
  return <header className={`topbar${className?` ${className}`:""}`}>
    <div className="topbar-group">{left}</div>
    <div className={mainClassName}>{main}</div>
    <div className="topbar-group topbar-right">{right}</div>
  </header>;
}