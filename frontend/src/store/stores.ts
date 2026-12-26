import { create } from "zustand";
import {emptyChat, type Chat} from "../domain/chatModel";
import type {BackgroundQuestion, Dialog, HistoryCursor, Model, SessionState, SessionPending, SessionPhase, Terminal} from "../domain/protocol";
import type {TaskBoard} from "../domain/taskBoard";
import type {Route} from "../domain/sessionRouter";
import type {Connection} from "../transport/wsClient";
import {persistDraft,persistedDraft,type PersistedDraft} from "./draftPersistence";

export const useAuthStore=create<{token:string;connection:Connection;dev:boolean}>()(()=>({token:"",connection:"offline",dev:false}));
// 移动端抽屉与桌面端折叠是两种语义：抽屉随路由关闭，桌面折叠是用户偏好，切路由必须保留。
// Live per-session status, pushed by the server for the one session that changed. A status flip
// never bumps listRevision or recentRevision: the session list updates that row in place instead of refetching.
export type SessionStatus={phase:SessionPhase;running:boolean;pending?:SessionPending};
export const useNavigationStore=create<{route:Route; pending:boolean;problem?:string;mobileDrawerOpen:boolean;desktopSidebarCollapsed:boolean;statuses:Record<string,SessionStatus>;listRevision:number;recentRevision:number}>()(()=>({route:{screen:"home"},pending:false,mobileDrawerOpen:false,desktopSidebarCollapsed:false,statuses:{},listRevision:0,recentRevision:0}));
export const useChatStore=create<{board?:TaskBoard;taskResult?:{requestId:string;error?:string};session?:SessionState;chat:Chat;cursor?:HistoryCursor;models:Model[];bashRunning:boolean;sent:number;plan:boolean;planMarkdown?:string;pendingExecution:boolean;deliveries:Record<string,string>}>()(()=>({chat:emptyChat(),models:[],bashRunning:false,sent:0,plan:false,pendingExecution:false,deliveries:{}}));
export type Draft=PersistedDraft;
const emptyDraft:Draft={text:"",files:[],bang:0};
export const useComposerStore=create<{drafts:Record<string,Draft>}>()(()=>({drafts:{}}));
function draftKey(session:string){return `pi-draft:${session}`;}
export function readDraft(session:string):Draft {
  const present=useComposerStore.getState().drafts[session];
  if(present)return present;
  let text="";
  try {text=localStorage.getItem(draftKey(session))??"";}catch{/* Optional persistence. */}
  const draft={...emptyDraft,text};
  useComposerStore.setState(({drafts})=>({drafts:{...drafts,[session]:draft}}));
  void persistedDraft(session).then(saved=>{
    if(saved)useComposerStore.setState(({drafts})=>drafts[session]===draft?{drafts:{...drafts,[session]:{...saved,text:text||saved.text}}}:{});
  });
  return draft;
}
export function setDraft(session:string,patch:Partial<Draft>){
  const draft={...readDraft(session),messageId:undefined,queue:undefined,...patch};
  useComposerStore.setState(({drafts})=>({drafts:{...drafts,[session]:draft}}));
  void persistDraft(session,draft);
  if(patch.text!==undefined)try{if(draft.text)localStorage.setItem(draftKey(session),draft.text);else localStorage.removeItem(draftKey(session));}catch{/* Optional persistence. */}
}
export function clearDraft(session:string){setDraft(session,emptyDraft);}
export interface BrowserPage {id:string;url:string;title:string;active:boolean;favicon?:string}
export const useOverlayStore=create<{questions:BackgroundQuestion[];dialog?:Dialog;terminals:Terminal[];terminalId?:string;terminalText:string;termNotice?:string;uiStatus?:string;toast?:string;image?:{src:string;alt:string;gallery?:{src:string;alt:string}[]};panelRequest?:{panel:"inbox"|"tasks";nonce:number};browserPages:BrowserPage[];browserActiveId?:string;browserController:string;browserFrame?:string;browserError?:string}>()(()=>({questions:[],terminals:[],terminalText:"",browserPages:[],browserController:"ai"}));
/** Ask the chat screen to open a panel; any card can link back to the requirement tree. */
export function requestPanel(panel:"inbox"|"tasks"){useOverlayStore.setState(s=>({panelRequest:{panel,nonce:(s.panelRequest?.nonce??0)+1}}));}
let noticeTimer:ReturnType<typeof setTimeout>;
export function notify(toast:string){
  clearTimeout(noticeTimer);useOverlayStore.setState({toast});noticeTimer=setTimeout(()=>useOverlayStore.setState({toast:undefined}),3300);
}
export function resetSessionOverlay(){useOverlayStore.setState({questions:[],dialog:undefined,terminals:[],terminalId:undefined,terminalText:"",termNotice:undefined,uiStatus:undefined,browserPages:[],browserActiveId:undefined,browserController:"ai",browserFrame:undefined,browserError:undefined});}
