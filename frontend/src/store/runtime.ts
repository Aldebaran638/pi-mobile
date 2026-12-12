import {emptyChat} from "../domain/chatModel";
import type {ClientMessage, Hello, ServerMessage} from "../domain/protocol";
import {consumeToken,parseRoute,rememberTarget,restoreRoute,routeHash,targetOf,TOKEN_KEY,type Route,type Target} from "../domain/sessionRouter";
import {createApi} from "../transport/apiClient";
import {reportViewing,type AndroidWindow} from "../transport/androidBridge";
import {createWsClient} from "../transport/wsClient";
import {receive,updateChat} from "./receive";
import {clearDraft,notify,readDraft,resetSessionOverlay,useAuthStore,useChatStore,useNavigationStore,useOverlayStore} from "./stores";

const nativeWindow:Window&AndroidWindow&{__piBootToken?:string}=window;
export const api=createApi(()=>useAuthStore.getState().token);
let bootHello=false, started=false, serial=0;
let desired:Target|undefined;
let op:{id:string; kind:"open"|"new"|"refresh"|"close"; target?:Target; timer:ReturnType<typeof setTimeout>}|undefined;
let recentCwd:string[]=[];
function writeUrl(route:Route, replace=false) {
  const hash=routeHash(route);
  if(location.hash!==hash){if(replace)history.replaceState(null,"",hash);else history.pushState(null,"",hash);}
  useNavigationStore.setState({route,mobileDrawerOpen:false});showViewing();
}
function showViewing(){
  const route=useNavigationStore.getState().route;
  const session=useChatStore.getState().session;
  reportViewing(nativeWindow,!document.hidden && route.screen==="chat" && route.target.sessionFile===session?.sessionFile ? session.sessionFile:undefined);
}
export function recents(){return recentCwd;}
function recent(cwd:string){
  recentCwd=[cwd,...recentCwd.filter(x=>x!==cwd)].slice(0,8);
  try{localStorage.setItem("pi-mobile-recents",JSON.stringify(recentCwd.map(cwd=>({cwd,at:Date.now()}))));}catch{/* Optional persistence. */}
}
function finishOp(problem?:string){
  clearTimeout(op?.timer);op=undefined;
  useNavigationStore.setState({pending:false,problem});
  if(problem)notify(problem);
}
function startOp(kind:NonNullable<typeof op>["kind"],make:(id:string)=>ClientMessage,target?:Target){
  clearTimeout(op?.timer);
  const id=`nav-${Date.now()}-${++serial}`;
  op={id,kind,target,timer:setTimeout(()=>finishOp("等待服务端确认超时，请重试"),20000)};
  useNavigationStore.setState({pending:true,problem:undefined});
  if(!ws.send(make(id))){finishOp("会话连接未就绪");return false;}
  return true;
}
const ws=createWsClient({location,nativeWindow,onConnection:connection=>{
  useAuthStore.setState({connection});
  if(connection!=="online"){
    bootHello=false;
    if(op)finishOp(connection==="unauthorized"?undefined:"连接中断，操作未确认");
    resetSessionOverlay();
  }
  if(connection==="unauthorized"){
    try{localStorage.removeItem(TOKEN_KEY);}catch{/* Storage blocked. */}
    useAuthStore.setState({token:""});useNavigationStore.setState({problem:"访问令牌无效"});
  }
},onMessage});

export function send(message:ClientMessage) {
  if(ws.send(message))return true;
  notify("会话连接未就绪");return false;
}
function resetTransient(){
  const terminal=useOverlayStore.getState().terminalId;
  if(terminal)ws.send({type:"terminal-unsubscribe",id:terminal});
  resetSessionOverlay();useChatStore.setState({bashRunning:false,plan:false,planMarkdown:undefined});
}
function bindTarget(target:Target){
  desired=target;resetTransient();
  startOp("open",requestId=>({type:"open",...target,requestId}),target);
}
function selectTarget(target:Target,replace=false){
  desired=target;writeUrl({screen:"chat",target},replace);
  if(bootHello)bindTarget(target);
}
export function navigate(route:Route){
  if(route.screen==="chat"){selectTarget(route.target);return;}
  if((route.screen==="sessions"||route.screen==="browse")&&route.cwd?.startsWith("/"))recent(route.cwd);
  if(op?.kind==="open")finishOp();
  writeUrl(route);
}
export function newSession(cwd:string){
  resetTransient();startOp("new",requestId=>({type:"new-session",cwd,requestId}));
}
export function refreshSession(){
  if(desired)startOp("refresh",requestId=>({type:"refresh",requestId}),desired);
}
export function closeSession(){startOp("close",requestId=>({type:"close",requestId}),desired);}
function acceptHello(message:Hello,target:Target){
  const current=useChatStore.getState().session;
  if(current?.sessionFile!==target.sessionFile)useChatStore.setState({chat:emptyChat()});
  useChatStore.setState({session:message.state,cursor:message.historyPage,models:message.models,plan:!!message.state.planActive,planMarkdown:message.state.planMarkdown});
  updateChat({type:"snapshot",hello:message});
  const navigating=op?.kind==="new";
  finishOp();desired=target;readDraft(target.sessionFile);rememberTarget(localStorage,target);recent(target.cwd);
  if(navigating)writeUrl({screen:"chat",target});else showViewing();
  ws.send({type:"terminals"});
}
function syncHello(message:Hello){
  useAuthStore.setState({dev:message.dev});
  // hello 说明 socket 已连通：先要一次快捷键绑定（#/settings 这类不建会话的页面也靠它）
  ws.send({type:"shortcuts-get"});
  ws.send({type:"aliases-get"});
  const snapshot=targetOf(message.state);
  if(!bootHello){
    bootHello=true;
    const route=restoreRoute(new URL(location.href),localStorage,snapshot);
    if(route.screen==="chat")selectTarget(route.target,true);else writeUrl(route.screen==="token"?{screen:"home"}:route,true);
    return;
  }
  const expected=op;
  if(!expected||!snapshot||expected.kind==="close")return;
  if(message.requestId ? message.requestId!==expected.id : expected.kind==="new")return;
  if(expected.target && expected.target.sessionFile!==snapshot.sessionFile)return;
  if(!message.state.open)return;
  acceptHello(message,snapshot);
}
function onMessage(message:ServerMessage){
  if(message.type==="hello"){syncHello(message);return;}
  if(message.type==="closed"){
    if(op?.kind==="refresh")return; // legacy broadcasts closed while rebuilding
    const session=useChatStore.getState().session;
    if(op?.kind==="close"&&(!message.requestId || message.requestId===op.id) || message.sessionFile&&session?.sessionFile===message.sessionFile){
      finishOp();resetTransient();desired=undefined;rememberTarget(localStorage,undefined);
      useChatStore.setState({chat:emptyChat(),session:undefined,cursor:undefined});writeUrl({screen:"home"});
    }
    return;
  }
  if(message.type==="error"&&op&&(message.requestId===op.id || !message.requestId && !message.sessionFile)){
    finishOp(message.message);return;
  }
  if(op && message.type!=="session_status"&&message.type!=="models")return;
  receive(message);
}
export function authenticate(token:string){
  if(!token.trim())return;
  try{localStorage.setItem(TOKEN_KEY,token.trim());}catch{/* Optional persistence. */}
  useNavigationStore.setState({problem:undefined});useAuthStore.setState({token:token.trim()});ws.connect(token.trim());
}
export function startRuntime(){
  if(started)return;started=true;
  try{
    const raw:unknown=JSON.parse(localStorage.getItem("pi-mobile-recents")||"[]");
    if(Array.isArray(raw))recentCwd=raw.flatMap(item=>item && typeof item==="object" && typeof item.cwd==="string"?[String(item.cwd)]:[]);
  }catch{/* Ignore invalid saved recents. */}
  const token=nativeWindow.__piBootToken||consumeToken(new URL(location.href),localStorage,url=>history.replaceState(null,"",url));
  delete nativeWindow.__piBootToken;
  const route=parseRoute(new URL(location.href));
  if(route)useNavigationStore.setState({route});
  window.addEventListener("popstate",()=>{
    const route=parseRoute(new URL(location.href));
    if(route?.screen==="chat")selectTarget(route.target,true);
    else if(route){if(op?.kind==="open")finishOp();useNavigationStore.setState({route});showViewing();}
  });
  document.addEventListener("visibilitychange",showViewing);
  if(token)authenticate(token);
  setInterval(()=>{
    const route=useNavigationStore.getState().route;
    if(route.screen!=="chat"||document.hidden||useAuthStore.getState().connection!=="online")return;
    const file=route.target.sessionFile;
    void api.state(file).then(snapshot=>{
      const session=useChatStore.getState().session;
      if(session?.sessionFile===file&&snapshot.sessionFile===file&&session.drift!==snapshot.drift)useChatStore.setState({session:{...session,drift:snapshot.drift}});
    }).catch(()=>{});
  },4000);
}
export function submitPrompt(sessionFile:string,queue?:"steer"|"followUp"){
  const draft=readDraft(sessionFile);
  if(!draft.text.trim()&&!draft.files.length)return;
  if(send({type:"prompt",text:draft.text,files:draft.files,bang:draft.bang,queue})){
    if(draft.bang||draft.text.trimStart().startsWith("!"))useChatStore.setState({bashRunning:true});
    clearDraft(sessionFile);useChatStore.setState(s=>({sent:s.sent+1}));
  }
}
