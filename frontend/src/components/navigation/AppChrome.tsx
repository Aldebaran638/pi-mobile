// 应用外框的业务接线：抽屉/折叠状态、主题切换、侧栏导航与 DEV 标记。
// 底座的 AppShell 是纯插槽，这里是唯一知道 store 与路由的地方。
import type {ReactNode} from "react";
import {navigate} from "../../store/runtime";
import {useAuthStore, useNavigationStore} from "../../store/stores";
import {useVisualViewport} from "../../hooks/useVisualViewport";
import {setMode, useTheme} from "../../theme/themeEngine";
import {Icon} from "../common/Icon";
import {IconButton} from "../common/IconButton";
import {NavGroup, NavItem} from "../common/Nav";
import {AppShell} from "../layout/AppShell";
import {SidebarLists} from "./SidebarLists";
import {useSidebarWidth} from "./useSidebarWidth";

const DESKTOP = "(min-width: 1024px)";

// 同一个按钮两种语义：桌面端折叠侧栏（偏好，切路由保留），移动端开关抽屉（随路由关闭）。
function toggleSidebar(){
  const desktop = typeof window.matchMedia === "function" && window.matchMedia(DESKTOP).matches;
  useNavigationStore.setState(state => desktop
    ? {desktopSidebarCollapsed: !state.desktopSidebarCollapsed}
    : {mobileDrawerOpen: !state.mobileDrawerOpen});
}

export function Appearance(){
  const mode = useTheme(s => s.mode);
  const label = mode === "dark" ? "切换到日间模式" : "切换到夜间模式";
  return <IconButton className="theme-btn" aria-label={label} title={label} onClick={() => setMode(mode === "dark" ? "light" : "dark")}>
    <Icon slot={mode === "dark" ? "ui.sun" : "ui.moon"}/>
  </IconButton>;
}

export function NavToggle(){
  return <IconButton className="nav-toggle" aria-label="会话导航" onClick={toggleSidebar}><Icon slot="ui.sidebar"/></IconButton>;
}

// 侧栏：顶部导航 + 列表（最近会话 / 活跃目录 / 当前目录）+ 应用。
// 应用放最后并默认收起：目录与会话才是打开侧栏要找的东西。
export function ShellNav({cwd, apps}:{cwd?: string; apps?: ReactNode}){
  return <>
    <header className="sidebar-header">
      <IconButton aria-label="折叠导航" onClick={toggleSidebar}><Icon slot="ui.sidebar"/></IconButton>
      <strong>π Mobile</strong>
    </header>
    <NavGroup label="全局">
      <NavItem icon={<Icon slot="ui.folder"/>} onClick={() => navigate({screen: "browse"})}>选择工作目录</NavItem>
      <NavItem icon={<Icon slot="ui.chat"/>} onClick={() => navigate({screen: "sessions"})}>全部历史会话</NavItem>
      <NavItem icon={<Icon slot="ui.ports"/>} onClick={() => navigate({screen: "ports"})}>端口转发</NavItem>
      <NavItem icon={<Icon slot="ui.moreV"/>} onClick={() => navigate({screen: "settings"})}>设置</NavItem>
    </NavGroup>
    <div className="sidebar-body"><SidebarLists cwd={cwd}/></div>
    {apps}
  </>;
}

// 外壳接线：把 store 里的抽屉/折叠/视口高度/DEV 标记喂给纯壳 AppShell。
export function AppChrome({children, sidebar}:{children: ReactNode; sidebar?: ReactNode}){
  const height = useVisualViewport();
  const open = useNavigationStore(s => s.mobileDrawerOpen);
  const collapsed = useNavigationStore(s => s.desktopSidebarCollapsed);
  const sidebarResize = useSidebarWidth();
  const dev = useAuthStore(s => s.dev);
  return <AppShell
    open={open}
    collapsed={collapsed}
    height={height}
    sidebar={sidebar}
    sidebarResize={sidebarResize}
    onScrimClose={() => useNavigationStore.setState({mobileDrawerOpen: false})}
    footer={dev ? <span className="dev-pill">DEV</span> : null}
  >{children}</AppShell>;
}
