import {lazy,Suspense,useEffect,useState,type ComponentType,type LazyExoticComponent} from "react";
import {api,navigate} from "../store/runtime";
import {useAuthStore,useChatStore} from "../store/stores";
import {targetOf} from "../domain/sessionRouter";
import {containerTarget} from "../domain/container";

const modules=import.meta.glob<{default:ComponentType}>("./*.tsx");
type App=
  | {screen:"cockpit"|"qwen"|"prompts"|"network"|"tools"|"requests"|"skills"|"lab";name:string;kind:"page";Page:LazyExoticComponent<ComponentType>}
  | {screen:"container";name:string;kind:"target";target:{cwd:string;sessionFile:string}};
const registry:App[]=[
  {screen:"cockpit",name:"Cockpit",kind:"page",Page:lazy(modules["./Cockpit.tsx"]!)},
  {screen:"qwen",name:"AI 用量",kind:"page",Page:lazy(modules["./AiUsage.tsx"]!)},
  {screen:"prompts",name:"提示词来源",kind:"page",Page:lazy(modules["./PromptSources.tsx"]!)},
  {screen:"skills",name:"Skill 管理",kind:"page",Page:lazy(modules["./Skills.tsx"]!)},
  {screen:"network",name:"网络规则",kind:"page",Page:lazy(modules["./NetworkRules.tsx"]!)},
  {screen:"tools",name:"工具与 Hook",kind:"page",Page:lazy(modules["./Tools.tsx"]!)},
  {screen:"requests",name:"请求检查",kind:"page",Page:lazy(modules["./RequestInspect.tsx"]!)},
  {screen:"lab",name:"AI 实验室",kind:"page",Page:lazy(modules["./Lab.tsx"]!)},
  // The dev container opens the normal chat screen on its own target; it never creates a host session.
  {screen:"container",name:"开发容器",kind:"target",target:containerTarget},
];
export function useApplications(){
  const token=useAuthStore(s=>s.token),online=useAuthStore(s=>s.connection==="online");
  const [catalog,setCatalog]=useState<{token:string;apps:string[]}>();
  useEffect(()=>{
    if(!token||!online){setCatalog(undefined);return;}
    const controller=new AbortController();
    void api.apps(controller.signal).then(({apps})=>{
      if(!controller.signal.aborted)setCatalog({token,apps});
    }).catch(()=>{if(!controller.signal.aborted)setCatalog({token,apps:[]});});
    return ()=>controller.abort();
  },[token,online]);
  return online&&catalog?.token===token?registry.filter(app=>catalog.apps.includes(app.screen)):undefined;
}
type Props={apps:ReturnType<typeof useApplications>};
export function AppLinks({apps}:Props){
  if(!apps?.length)return null;
  return <nav className="sidebar-links" aria-label="应用"><small className="muted">应用</small>
    {apps.map(app=><button key={app.screen} onClick={()=>navigate(app.kind==="target"?{screen:"chat",target:app.target}:{screen:app.screen})}>{app.name}</button>)}
  </nav>;
}
export function AppPage({apps,screen}:Props&{screen:string}){
  const session=useChatStore(s=>s.session),target=session&&targetOf(session);
  const app=apps?.find(row=>row.screen===screen);
  return <main className="page read-width">
    {target&&<button className="ui-btn" onClick={()=>navigate({screen:"chat",target})}>返回当前会话</button>}
    {app?.kind==="page"?<Suspense fallback={<p role="status">正在加载应用…</p>}><app.Page/></Suspense>:<p role="status">{app?"应用请从侧栏打开":"应用未启用"}</p>}
  </main>;
}
