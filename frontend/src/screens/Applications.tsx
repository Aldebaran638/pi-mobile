import {lazy,Suspense,useCallback,useEffect,useRef,useState,type ComponentType,type LazyExoticComponent} from "react";
import {api,navigate} from "../store/runtime";
import {useAuthStore,useChatStore} from "../store/stores";
import {targetOf} from "../domain/sessionRouter";
import {SidebarSection} from "../components/navigation/SidebarLists";
import {containerTarget} from "../domain/container";
import {Button} from "../components/common/Controls";
import {Icon, type IconSlot} from "../components/common/Icon";
import {PageStage} from "../components/layout/PageStage";

const modules=import.meta.glob<{default:ComponentType}>("./*.tsx");
// 侧栏应用按三组分栏：工作台（每天要用的入口）/ 能力与观测（看状态与配置）/ 运维与系统（改环境）。
type AppGroup="work"|"observe"|"ops";
const GROUP_TITLES:Record<AppGroup,string>={work:"工作台",observe:"能力与观测",ops:"运维与系统"};
type App=
  | {screen:"cockpit"|"qwen"|"opencode-go"|"prompts"|"network"|"requests"|"skills"|"feedback"|"lab";name:string;icon:IconSlot;kind:"page";Page:LazyExoticComponent<ComponentType>;group:AppGroup}
  | {screen:"container";name:string;icon:IconSlot;kind:"target";target:{cwd:string;sessionFile:string};group:AppGroup};
const registry:App[]=[
  {screen:"lab",name:"AI 实验室",icon:"ui.lab",kind:"page",Page:lazy(modules["./Lab.tsx"]!),group:"work"},
  {screen:"cockpit",name:"Cockpit",icon:"ui.cockpit",kind:"page",Page:lazy(modules["./Cockpit.tsx"]!),group:"work"},
  {screen:"qwen",name:"用量与观测",icon:"ui.usage",kind:"page",Page:lazy(modules["./AiUsage.tsx"]!),group:"observe"},
  {screen:"prompts",name:"来源总览",icon:"ui.sources",kind:"page",Page:lazy(modules["./PromptSources.tsx"]!),group:"observe"},
  {screen:"skills",name:"Skill 管理",icon:"ui.skills",kind:"page",Page:lazy(modules["./Skills.tsx"]!),group:"observe"},
  {screen:"network",name:"网络规则",icon:"ui.network",kind:"page",Page:lazy(modules["./NetworkRules.tsx"]!),group:"ops"},
  {screen:"requests",name:"请求检查",icon:"ui.requests",kind:"page",Page:lazy(modules["./RequestInspect.tsx"]!),group:"observe"},
  {screen:"feedback",name:"工具反馈",icon:"ui.feedback",kind:"page",Page:lazy(modules["./Feedback.tsx"]!),group:"observe"},
  // The dev container opens the normal chat screen on its own target; it never creates a host session.
  {screen:"container",name:"开发容器",icon:"ui.container",kind:"target",target:containerTarget,group:"work"},
];
export interface ApplicationsState {
  apps: App[] | undefined;
  /** True when the last attempt failed; the previous list stays visible instead of vanishing. */
  failed: boolean;
  /** True once a response (even an empty one) has arrived, so "nothing" can be told from "not yet". */
  loaded: boolean;
  retry: () => void;
}

export function useApplications():ApplicationsState{
  const token=useAuthStore(s=>s.token),online=useAuthStore(s=>s.connection==="online");
  const [catalog,setCatalog]=useState<{token:string;apps:string[];failed?:boolean}>();
  const [attempt,setAttempt]=useState(0);
  const inflight=useRef<AbortController|undefined>(undefined);
  const retry=useCallback(()=>setAttempt(value=>value+1),[]);
  const load=useCallback((force:boolean)=>{
    if(!token||!online)return;
    // Swiping between apps fires visibility twice; one request at a time is enough.
    if(!force&&inflight.current&&!inflight.current.signal.aborted)return;
    inflight.current?.abort();
    const controller=new AbortController();
    inflight.current=controller;
    const settle=()=>{ if(inflight.current===controller)inflight.current=undefined; };
    void api.apps(controller.signal).then(({apps})=>{
      settle();
      if(!controller.signal.aborted)setCatalog({token,apps});
    }).catch(()=>{
      settle();
      if(controller.signal.aborted)return;
      // A failed request is not "no apps": keep what we had and offer a retry.
      setCatalog(current=>current&&current.token===token?{...current,failed:true}:{token,apps:[],failed:true});
    });
  },[token,online]);
  useEffect(()=>{ load(true); return ()=>inflight.current?.abort(); },[load,attempt]);
  // Coming back from the background is exactly when the list used to be missing.
  useEffect(()=>{
    const onVisible=()=>{ if(document.visibilityState==="visible")load(false); };
    const onOnline=()=>load(false);
    document.addEventListener("visibilitychange",onVisible);
    window.addEventListener("online",onOnline);
    return ()=>{document.removeEventListener("visibilitychange",onVisible);window.removeEventListener("online",onOnline);};
  },[load]);
  const usable=catalog?.token===token?catalog:undefined;
  return {apps:usable?registry.filter(app=>usable.apps.includes(app.screen)):undefined,
    failed:usable?.failed===true,loaded:usable!==undefined,retry};
}

type Props={apps:ApplicationsState};
export function AppLinks({apps}:Props){
  // 应用收进与最近会话、活跃目录同一套折叠里，默认收起，不再白占七行把目录挤下去。
  const body=!apps.apps?.length
    ? (apps.loaded
      ? <Button type="button" onClick={apps.retry}>{apps.failed?"加载失败 · 重试":"没有可用应用 · 重试"}</Button>
      : null)
    : <>
      {(Object.keys(GROUP_TITLES) as AppGroup[]).map(group=>{
        const list=apps.apps!.filter(app=>app.group===group);
        if(!list.length)return null;
        return <div className="sidebar-group" key={group}>
          <span className="sidebar-group-title">{GROUP_TITLES[group]}</span>
          {list.map(app=><Button key={app.screen} onClick={()=>navigate(app.kind==="target"?{screen:"chat",target:app.target}:{screen:app.screen})}><Icon slot={app.icon} size={16}/><span>{app.name}</span></Button>)}
        </div>;
      })}
      {apps.failed&&<Button type="button" className="sidebar-retry" onClick={apps.retry}>刷新失败 · 重试</Button>}
    </>;
  if(!body)return null;
  return <SidebarSection title="应用" name="apps"><nav className="sidebar-links" aria-label="应用">{body}</nav></SidebarSection>;
}
export function AppPage({apps,screen}:Props&{screen:string}){
  const session=useChatStore(s=>s.session),target=session&&targetOf(session);
  const app=apps.apps?.find(row=>row.screen===screen);
  return <PageStage id={`app-${screen}`} className={`app-page${screen === "lab" ? " lab-host" : ""}`}>
    {target&&<Button onClick={()=>navigate({screen:"chat",target})}>返回当前会话</Button>}
    {app?.kind==="page"?<Suspense fallback={<p role="status">正在加载应用…</p>}><app.Page/></Suspense>:<p role="status">{app?"应用请从侧栏打开":"应用未启用"}</p>}
  </PageStage>;
}
