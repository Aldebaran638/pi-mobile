// 侧栏导航分组与条目：只管外观与点击，路由与图标由调用方给，底座保持零业务依赖。
import type {ReactNode} from "react";
import "./atoms.css";

export function NavGroup({children, label}:{children: ReactNode; label?: string}){
  return <nav className="nav-group" aria-label={label}>{children}</nav>;
}

export function NavItem({children, icon, active, onClick}:{
  children: ReactNode;
  icon?: ReactNode;
  active?: boolean;
  onClick?: () => void;
}){
  return <button type="button" className={`nav-item${active ? " active" : ""}`} aria-current={active ? "page" : undefined} onClick={onClick}>
    {icon && <span className="nav-item-icon" aria-hidden="true">{icon}</span>}
    <span className="nav-item-label">{children}</span>
  </button>;
}
