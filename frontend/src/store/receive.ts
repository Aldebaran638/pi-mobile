import {chatReducer} from "../domain/chatReducer";
import type {ServerMessage} from "../domain/protocol";
import {notify,useChatStore,useNavigationStore,useOverlayStore} from "./stores";
import {applyRemoteBindings} from "./shortcuts";
import {applyRemoteAliases} from "./aliases";

export function updateChat(action:Parameters<typeof chatReducer>[1]) {
  useChatStore.setState(state=>({chat:chatReducer(state.chat,action)}));
}
let reloadQueued=false;
export function receive(message:ServerMessage) {
  const state=useChatStore.getState();
  const session=state.session;
  const scope="sessionFile" in message ? message.sessionFile : undefined;
  if(message.type==="session_status") {
    const previous=useNavigationStore.getState().statuses[message.sessionFile];
    useNavigationStore.setState(s=>({statuses:{...s.statuses,[message.sessionFile]:message.running},listRevision:s.listRevision+(!message.running?1:0)}));
    if(previous&&!message.running&&!windowHasNative()&&typeof Notification!=="undefined"&&Notification.permission==="granted"&&(session?.sessionFile!==message.sessionFile||document.hidden||useNavigationStore.getState().route.screen!=="chat")){
      try {const notice=new Notification("会话结束",{tag:`pimobile-${message.sessionFile}`,icon:"/icon-192.png"});notice.onclick=()=>window.focus();}catch{/* Notification API can be unavailable in WebView. */}
    }
    return;
  }
  if(scope && scope!==session?.sessionFile)return;
  switch(message.type){
    case "shortcuts":applyRemoteBindings(message.bindings);break;
    case "aliases":applyRemoteAliases(message.aliases);break;
    case "models":useChatStore.setState({models:message.models});break;
    case "state":if(session?.sessionFile&&message.sessionFile===session.sessionFile)useChatStore.setState({session:message});break;
    case "event":{
      if(!session)return;
      if(message.event.type==="compaction_start")useChatStore.setState({session:{...session,compacting:true}});
      if(message.event.type==="compaction_end")useChatStore.setState({session:{...session,compacting:false}});
      if(message.event.type==="agent_settled"){
        useChatStore.setState({session:{...session,streaming:false}});
        if(reloadQueued){reloadQueued=false;location.reload();}
      }
      updateChat({type:"event",event:message.event});break;
    }
    case "bash_start":case "bash_chunk":case "bash_result":{
      if(!session||(!scope&&!state.bashRunning))break;
      useChatStore.setState({bashRunning:message.type!=="bash_result"});
      updateChat({type:"bash",frame:message});break;
    }
    case "ui-select":case "ui-confirm":case "ui-input":case "ui-editor":case "ui-question":
      if(session)useOverlayStore.setState({dialog:message});break;
    case "ui-notify":notify(message.message);break;
    case "ui-status":useOverlayStore.setState({uiStatus:message.text});break;
    case "terminals":case "shell-tasks":useOverlayStore.setState({terminals:message.terminals??message.tasks??[]});break;
    case "terminal-data":{
      const overlay=useOverlayStore.getState();
      if(overlay.terminalId!==message.id)break;
      const terminalText=(message.reset?message.text:overlay.terminalText+message.text).slice(-262144);
      useOverlayStore.setState({terminalText,terminals:overlay.terminals.map(terminal=>terminal.id===message.id?{...terminal,state:message.state??terminal.state,commandState:message.commandState??terminal.commandState,exitCode:message.exitCode??terminal.exitCode,command:message.command??terminal.command}:terminal)});break;
    }
    case "terminal-output":case "shell-output":
      updateChat({type:"notice",tone:"terminal",text:`${message.name ?? "终端"}\n${message.command??""}\n${message.output??""}`});break;
    case "terminal-start-result":case "terminal-result":case "shell-result":
      notify(message.ok?(message.type==="terminal-start-result"?"终端已启动":"终端操作完成"):`终端操作失败：${message.error??"未知错误"}`);break;
    case "plan-state":useChatStore.setState({plan:message.active,planMarkdown:message.planMarkdown});break;
    case "permission-mode":if(session)useChatStore.setState({session:{...session,permissionMode:message.mode}});break;
    case "error":notify(message.message);if(state.bashRunning){useChatStore.setState({bashRunning:false});updateChat({type:"bash",frame:{type:"bash_result",output:message.message,cancelled:false,truncated:false,exitCode:1}});}if(session)updateChat({type:"notice",tone:"warn",text:message.message});break;
    case "reload_done":notify("已重载扩展与设置");break;
    case "__dev_reload":if(!import.meta.env.DEV){if(state.chat.streaming)reloadQueued=true;else location.reload();}break;
  }
}
function windowHasNative(){return "PiMobileAndroid" in window;}
