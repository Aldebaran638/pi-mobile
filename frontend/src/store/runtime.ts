import {resumeIdeas} from "./ideas";
import {deliver,receipt,restoreDelivery} from "./delivery";
import {emptyChat} from "../domain/chatModel";
import type {ClientMessage, Hello, ServerMessage} from "../domain/protocol";
import {consumeToken,parseRoute,rememberTarget,restoreRoute,routeHash,targetOf,TOKEN_KEY,type Route,type Target} from "../domain/sessionRouter";
import {createApi} from "../transport/apiClient";
import {reportViewing,type AndroidWindow} from "../transport/androidBridge";
import {createWsClient} from "../transport/wsClient";
import {isContainerCwd} from "../domain/container";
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
let reconnectTerminal:{file:string;id:string}|undefined;
const ws=createWsClient({location,nativeWindow,onConnection:connection=>{
  useAuthStore.setState({connection});
  if(connection!=="online"){
    bootHello=false;
    useNavigationStore.setState({statuses:{}});
    if(op)finishOp(connection==="unauthorized"?undefined:"连接中断，操作未确认");
    const id=useOverlayStore.getState().terminalId;
    const file=useChatStore.getState().session?.sessionFile;
    if(connection==="offline"&&file&&id)reconnectTerminal={file,id};
    if(connection==="unauthorized")reconnectTerminal=undefined;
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
  useChatStore.setState({session:message.state,board:message.board,taskResult:undefined,cursor:message.historyPage,models:message.models,pendingExecution:!!message.state.pendingExecution,plan:!!message.state.planActive,planMarkdown:message.state.planMarkdown});
  useOverlayStore.setState({questions:message.questions??[],terminalId:reconnectTerminal?.file===target.sessionFile?reconnectTerminal.id:undefined});
  reconnectTerminal=undefined;
  updateChat({type:"snapshot",hello:message});
  const navigating=op?.kind==="new";
  const refreshing=op?.kind==="refresh";
  // 开发容器会话不是本机项目：不进最近项目列表
  finishOp();desired=target;readDraft(target.sessionFile);rememberTarget(localStorage,target);if(!isContainerCwd(target.cwd))recent(target.cwd);
  // 每次打开/新建会话都让「最近会话」重取：会话续聊后 mtime 变了，名单顺序也该跟着变。
  // 但切换同一目录下的已有会话，不该把「当前目录」的会话列表也重新拉一遍。
  useNavigationStore.setState(s=>({
    recentRevision:s.recentRevision+1,
    ...(navigating||refreshing?{listRevision:s.listRevision+1}:{}),
  }));
  if(navigating)writeUrl({screen:"chat",target});else showViewing();
  resumeIdeas(target.cwd,target.sessionFile,send);
  if(!isContainerCwd(target.cwd))void restoreDelivery(target.sessionFile,send);
  ws.send({type:"terminals"});
}
function syncHello(message:Hello){
  useAuthStore.setState({dev:message.dev});
  // 交付摘要按「消息|路径」存放：旧消息点开时用当时的副本，而不是现在的文件。
  useChatStore.setState({deliveries:Object.fromEntries((message.deliveries??[]).map(item=>[`${item.messageId}|${item.path}`,item.sha256]))});
  // hello 说明 socket 已连通：先要一次快捷键绑定（#/settings 这类不建会话的页面也靠它）
  ws.send({type:"shortcuts-get"});
  ws.send({type:"aliases-get"});
  const snapshot=targetOf(message.state);
  if(!bootHello){
    bootHello=true;
    useNavigationStore.setState(s=>({listRevision:s.listRevision+1,recentRevision:s.recentRevision+1}));
    const route=restoreRoute(new URL(location.href),localStorage,snapshot);
    if(route.screen==="chat")selectTarget(route.target,true);else writeUrl(route.screen==="token"?{screen:"home"}:route,true);
    return;
  }
  // 重连后也刷新一次最近会话：后台期间别的端可能新建或续聊过会话。
  useNavigationStore.setState(s=>({listRevision:s.listRevision+1,recentRevision:s.recentRevision+1}));
  const expected=op;
  if(!expected||!snapshot||expected.kind==="close")return;
  if(message.requestId ? message.requestId!==expected.id : expected.kind==="new")return;
  if(expected.target && expected.target.sessionFile!==snapshot.sessionFile)return;
  if(!message.state.open)return;
  acceptHello(message,snapshot);
}
function onMessage(message:ServerMessage){
  if(message.type==="prompt-receipt"){receipt(message);return;}
  if(message.type==="hello"){syncHello(message);return;}
  if(message.type==="closed"){
    if(op?.kind==="refresh")return; // legacy broadcasts closed while rebuilding
    const session=useChatStore.getState().session;
    if(op?.kind==="close"&&(!message.requestId || message.requestId===op.id) || message.sessionFile&&session?.sessionFile===message.sessionFile){
      finishOp();resetTransient();desired=undefined;rememberTarget(localStorage,undefined);
      useChatStore.setState({chat:emptyChat(),session:undefined,board:undefined,taskResult:undefined,cursor:undefined});writeUrl({screen:"home"});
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
// Only slash commands use the legacy echo, never an ordinary message.
let pendingPrompt:{sessionFile:string;text:string;timer:ReturnType<typeof setTimeout>}|undefined;
export function promptAcknowledged(sessionFile:string|undefined,text:string){
  if(!pendingPrompt)return;
  if((sessionFile??"")!==pendingPrompt.sessionFile||text!==pendingPrompt.text)return;
  const file=pendingPrompt.sessionFile;
  clearTimeout(pendingPrompt.timer);
  pendingPrompt=undefined;clearDraft(file);useChatStore.setState(s=>({sent:s.sent+1}));
}
export function promptRejected(sessionFile:string|undefined,message:string){
  if(!pendingPrompt)return;
  if((sessionFile??"")!==pendingPrompt.sessionFile)return;
  clearTimeout(pendingPrompt.timer);
  pendingPrompt=undefined;notify(`消息未发送，草稿已保留：${message}`);
}
export function submitPrompt(sessionFile:string,queue?:"steer"|"followUp"){
  const draft=readDraft(sessionFile);
  if(!draft.text.trim()&&!draft.files.length)return;
  // Shell commands answer through the bash stream, not a user_prompt echo.
  if(draft.bang||draft.text.trimStart().startsWith("!")){
    if(send({type:"prompt",text:draft.text,files:draft.files,bang:draft.bang,queue})){
      useChatStore.setState({bashRunning:true});clearDraft(sessionFile);useChatStore.setState(s=>({sent:s.sent+1}));
    }
    return;
  }
  if(!draft.text.trimStart().startsWith("/")){
    void deliver(sessionFile,send,queue);return;
  }
  // No answer at all (network drop, worker restart) must not look like a delivered message.
  const timer=setTimeout(()=>{
    if(!pendingPrompt||pendingPrompt.sessionFile!==sessionFile)return;
    pendingPrompt=undefined;
    notify("未收到服务端确认，消息可能未发送，草稿已保留。");
  },10000);
  pendingPrompt={sessionFile,text:draft.text,timer};
  if(!send({type:"prompt",text:draft.text,files:draft.files,bang:draft.bang,queue}))pendingPrompt=undefined;
}
