import {AppLinks,AppPage,useApplications} from "./screens/Applications";
import {useState} from "react";
import {AppChrome,Appearance,NavToggle,ShellNav} from "./components/navigation/AppChrome";
import {ImageLightbox} from "./components/media/ImageLightbox";
import {SessionMenu} from "./components/menus/SessionMenu";
import {BrowseScreen,HomeScreen,PortsScreen,SessionsScreen,TokenScreen} from "./screens/NavigationScreens";
import {ChatScreen} from "./screens/ChatScreen";
import {SettingsScreen} from "./screens/SettingsScreen";
import SessionSkills from "./screens/SessionSkills";
import LabReview from "./screens/LabReview";
import LabReport from "./screens/LabReport";
import Ideas from "./screens/Ideas";
import {navigate} from "./store/runtime";
import {useAuthStore,useChatStore,useNavigationStore,useOverlayStore} from "./store/stores";
import {Icon} from "./components/common/Icon";
import {IconButton} from "./components/common/IconButton";
import "./components/overlays/overlays.css";

export function App() {
  const auth=useAuthStore(s=>s.token),route=useNavigationStore(s=>s.route);
  const problem=useNavigationStore(s=>s.problem),pending=useNavigationStore(s=>s.pending);
  const session=useChatStore(s=>s.session),overlay=useOverlayStore(s=>s.toast),uiStatus=useOverlayStore(s=>s.uiStatus);
  const [settings,setSettings]=useState(false);
  const apps=useApplications();
  if(!auth)return <AppChrome><TokenScreen/></AppChrome>;
  const cwd=route.screen==="chat"?route.target.cwd:route.screen==="sessions"?route.cwd:undefined;
  const chatVisible=route.screen==="chat"&&session?.sessionFile===route.target.sessionFile&&!pending;
  return <AppChrome sidebar={<ShellNav cwd={cwd} apps={<AppLinks apps={apps}/>}/>}>
    {!chatVisible&&<header className="topbar"><NavToggle/>{route.screen!=="home"&&<IconButton aria-label="返回主页" onClick={()=>navigate({screen:"home"})}><Icon slot="ui.arrowLeft"/></IconButton>}<strong>π Mobile</strong><span className="spacer"/><IconButton aria-label="主题与设置" onClick={()=>setSettings(true)}><Icon slot="ui.moreV"/></IconButton><Appearance/></header>}
    {"screen" in route && (route.screen==="cockpit"||route.screen==="qwen"||route.screen==="opencode-go"||route.screen==="prompts"||route.screen==="network"||route.screen==="requests"||route.screen==="skills"||route.screen==="feedback"||route.screen==="lab")?<AppPage apps={apps} screen={route.screen}/>:route.screen==="chat"?chatVisible?<ChatScreen key={route.target.sessionFile} sessionFile={route.target.sessionFile}/>:<main className="page read-width" role="status">{problem??"正在同步会话…"}{problem&&<p><button className="ui-btn" onClick={()=>navigate(route)}>重试</button></p>}</main>:
      route.screen==="session-skills"?<SessionSkills sessionFile={route.sessionFile}/>:route.screen==="lab-review"?<LabReview batchId={route.batchId}/>:route.screen==="lab-report"?<LabReport batchId={route.batchId}/>:route.screen==="ideas"?<Ideas cwd={route.cwd} sessionFile={route.sessionFile}/>:route.screen==="browse"?<BrowseScreen cwd={route.cwd}/>:route.screen==="sessions"?<SessionsScreen cwd={route.cwd}/>:route.screen==="ports"?<PortsScreen/>:route.screen==="settings"?<SettingsScreen/>:<HomeScreen/>}
    {settings&&<SessionMenu close={()=>setSettings(false)}/>}
    <ImageLightbox/>{overlay&&<div id="toast" role="status" className="toast">{overlay}</div>}
    {uiStatus&&<div className="ui-status" role="status">{uiStatus}</div>}
  </AppChrome>;
}
