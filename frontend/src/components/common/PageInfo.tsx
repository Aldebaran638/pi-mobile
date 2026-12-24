// 页面说明浮层：主界面只留标题与内容，解释性文案收进贴着信息图标的小浮层。
import {useRef, useState, type ReactNode} from "react";
import {Icon} from "./Icon";
import {IconButton} from "./IconButton";
import {Popover} from "../overlays/Popover";
import "./atoms.css";

export function PageInfo({label, title, children}:{label: string; title?: ReactNode; children: ReactNode}){
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return <>
    <IconButton ref={anchor} className="page-info-btn" aria-label={label} aria-expanded={open} data-menu-anchor onClick={() => setOpen(value => !value)}>
      <Icon slot="ui.info" size={18}/>
    </IconButton>
    <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} label={label} className="page-info-pop">
      {title && <strong className="page-info-title">{title}</strong>}
      <div className="page-info-body">{children}</div>
    </Popover>
  </>;
}
