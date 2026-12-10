import type {ReactNode} from "react";
import {navigate,recents} from "../../store/runtime";
import {useAuthStore,useNavigationStore} from "../../store/stores";
import {useVisualViewport} from "../../hooks/useVisualViewport";
import {setMode,useTheme} from "../../theme/themeEngine";
import {Icon} from "../common/Icon";
import "./layout.css";

export function Appearance(){
  const mode=useTheme(s=>s.mode);
  const label=mode==="dark"?"切换到日间模式":"切换到夜间模式";
  return <button className="icon-btn theme-btn" aria-label={label} title={label} onClick={()=>setMode(mode==="dark"?"light":"dark")}><Icon slot={mode==="dark"?"ui.sun":"ui.moon"}/></button>;
}
export function AppShell({children,sidebar}:{children:ReactNode;sidebar?:ReactNode}){
  const height=useVisualViewport();
  const visible=useNavigationStore(s=>s.sidebar);
  const dev=useAuthStore(s=>s.dev);
  return <div className={`app-shell${visible?" drawer-open":""}${sidebar?"":" no-sidebar"}`} style={height?{height}:undefined}>
    {sidebar && <><button type="button" className="drawer-scrim" aria-label="关闭导航" onClick={()=>useNavigationStore.setState({sidebar:false})}/><aside className="app-sidebar" aria-label="会话导航">{sidebar}</aside></>}
    <div className="app-main">{children}</div>{dev&&<span className="dev-pill">DEV</span>}
  </div>;
}
export function ShellNav({children}:{children?:ReactNode}){
  return <><header className="sidebar-header"><button className="icon-btn" aria-label="折叠导航" onClick={()=>useNavigationStore.setState(s=>({sidebar:!s.sidebar}))}><Icon slot="ui.sidebar"/></button><strong>π Mobile</strong></header>
    <div className="sidebar-links">
      <button onClick={()=>navigate({screen:"browse"})}><Icon slot="ui.folder"/>选择工作目录</button>
      <button onClick={()=>navigate({screen:"sessions"})}><Icon slot="ui.chat"/>全部历史会话</button>
      <button onClick={()=>navigate({screen:"ports"})}><Icon slot="ui.ports"/>端口转发</button>
    </div>
    <div className="sidebar-body">{children}{!!recents().length&&<details className="sidebar-recents" open={!children}><summary>最近目录</summary><div className="sidebar-links">{recents().map(cwd=><button key={cwd} title={cwd} onClick={()=>navigate({screen:"sessions",cwd})}><Icon slot="ui.folder"/><span>{cwd}</span></button>)}</div></details>}</div>
  </>;
}
export function NavToggle(){return <button className="icon-btn nav-toggle" aria-label="会话导航" onClick={()=>useNavigationStore.setState(s=>({sidebar:!s.sidebar}))}><Icon slot="ui.sidebar"/></button>;}
