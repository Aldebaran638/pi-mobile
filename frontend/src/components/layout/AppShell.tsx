import type {ReactNode} from "react";
import {navigate} from "../../store/runtime";
import {useAuthStore,useNavigationStore} from "../../store/stores";
import {useVisualViewport} from "../../hooks/useVisualViewport";
import {setMode,useTheme} from "../../theme/themeEngine";
import {Icon} from "../common/Icon";
import {IconButton} from "../../components/common/IconButton";
import {SidebarLists} from "../navigation/SidebarLists";
import {PageBackdrop} from "./PageBackdrop";
import "./layout.css";

export function Appearance(){
  const mode=useTheme(s=>s.mode);
  const label=mode==="dark"?"切换到日间模式":"切换到夜间模式";
  return <IconButton className="theme-btn" aria-label={label} title={label} onClick={()=>setMode(mode==="dark"?"light":"dark")}><Icon slot={mode==="dark"?"ui.sun":"ui.moon"}/></IconButton>;
}
const DESKTOP="(min-width: 1024px)";
// 同一个按钮两种语义：桌面端折叠侧栏（偏好，切路由保留），移动端开关抽屉（随路由关闭）。
function toggleSidebar(){
  const desktop=typeof window.matchMedia==="function"&&window.matchMedia(DESKTOP).matches;
  useNavigationStore.setState(state=>desktop?{desktopSidebarCollapsed:!state.desktopSidebarCollapsed}:{mobileDrawerOpen:!state.mobileDrawerOpen});
}
export function AppShell({children,sidebar}:{children:ReactNode;sidebar?:ReactNode}){
  const height=useVisualViewport();
  const visible=useNavigationStore(s=>s.mobileDrawerOpen);
  const collapsed=useNavigationStore(s=>s.desktopSidebarCollapsed);
  const dev=useAuthStore(s=>s.dev);
  return <div className={`app-shell${visible?" drawer-open":""}${collapsed?" sidebar-collapsed":""}${sidebar?"":" no-sidebar"}`} style={height?{height}:undefined}>
    {sidebar && <><button type="button" className="drawer-scrim" aria-label="关闭导航" onClick={()=>useNavigationStore.setState({mobileDrawerOpen:false})}/><aside className="app-sidebar" aria-label="会话导航"><div className="sidebar-inner">{sidebar}</div></aside></>}
    <div className="app-main"><PageBackdrop>{children}</PageBackdrop></div>{dev&&<span className="dev-pill">DEV</span>}
  </div>;
}
// 侧栏：顶部导航 + 列表（最近会话 / 活跃目录 / 当前目录）+ 应用。
// 应用放最后并默认收起：目录与会话才是打开侧栏要找的东西。
export function ShellNav({cwd,apps}:{cwd?:string;apps?:ReactNode}){
  return <><header className="sidebar-header"><IconButton aria-label="折叠导航" onClick={toggleSidebar}><Icon slot="ui.sidebar"/></IconButton><strong>π Mobile</strong></header>
    <div className="sidebar-links">
      <button onClick={()=>navigate({screen:"browse"})}><Icon slot="ui.folder"/>选择工作目录</button>
      <button onClick={()=>navigate({screen:"sessions"})}><Icon slot="ui.chat"/>全部历史会话</button>
      <button onClick={()=>navigate({screen:"ports"})}><Icon slot="ui.ports"/>端口转发</button>
      <button onClick={()=>navigate({screen:"settings"})}><Icon slot="ui.moreV"/>设置</button>
    </div>
    <div className="sidebar-body"><SidebarLists cwd={cwd}/></div>
    {apps}
  </>;
}
export function NavToggle(){return <IconButton className="nav-toggle" aria-label="会话导航" onClick={toggleSidebar}><Icon slot="ui.sidebar"/></IconButton>;}
