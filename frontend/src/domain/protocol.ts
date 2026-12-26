import { z } from "zod";
import {boardSchema,type TaskList,type TaskChange} from "./taskBoard";

const str = z.string();
const num = z.number();
const bool = z.boolean();
export const permissionSchema = z.enum(["strict", "ask", "allow"]);
export type PermissionMode = z.infer<typeof permissionSchema>;
export const modelSchema = z.object({provider:str, id:str, name:str, reasoning:bool.optional(), thinkingLevelMap:z.record(str,z.unknown()).optional()});
export type Model = z.infer<typeof modelSchema>;
export const stateSchema = z.object({
  open:bool, cwd:str.optional(), sessionFile:str.optional(), sessionName:str.optional(), sessionTitle:str,
  streaming:bool, compacting:bool, model:modelSchema.nullable(), thinkingLevel:str.optional(), permissionMode:permissionSchema,
  contextUsage:z.object({tokens:num.nullable(),contextWindow:num,percent:num.nullable()}).nullable(), drift:bool,
  pendingExecution:bool.optional(), planActive:bool.optional(), planMarkdown:str.optional(),
});
export type SessionState = z.infer<typeof stateSchema>;
export const imageSchema = z.object({data:str,mimeType:str});
export type Image = z.infer<typeof imageSchema>;
export const partSchema = z.union([
  z.object({type:z.enum(["text","thinking"]),text:str,contentIndex:num.optional()}),
  z.object({type:z.literal("toolCall"),toolCallId:str,toolName:str,args:z.unknown(),parentToolCallId:str.optional(),contentIndex:num.optional()}),
]);
export type WirePart = z.infer<typeof partSchema>;
const base = {historyId:str,timestamp:str,bodyDeferred:bool.optional(),deferredBytes:num.optional()};
export const historyItemSchema = z.discriminatedUnion("kind", [
  z.object({...base,kind:z.literal("user"),text:str.optional(),images:z.array(imageSchema).optional()}),
  z.object({...base,kind:z.literal("assistant"),parts:z.array(partSchema),messageTimestamp:num.optional(),model:str.optional(),provider:str.optional(),usage:z.unknown().optional(),stopReason:str.optional(),errorMessage:str.optional()}),
  z.object({...base,kind:z.literal("toolResult"),toolCallId:str,toolName:str,text:str.optional(),isError:bool,details:z.unknown().optional()}),
  z.object({...base,kind:z.literal("bash"),command:str,output:str.optional(),exitCode:num.nullish(),cancelled:bool.optional(),excluded:bool.optional(),truncated:bool.optional()}),
  z.object({...base,kind:z.literal("compaction"),summary:str.optional(),tokensBefore:num}),
  z.object({...base,kind:z.literal("branch"),summary:str.optional(),tokensBefore:num.optional()}),
  z.object({...base,kind:z.literal("custom"),customType:str,text:str.optional()}),
  z.object({...base,kind:z.literal("system"),tone:str,text:str.optional(),label:str.optional()}),
  z.object({...base,kind:z.literal("deferred"),itemKind:str,bytes:num,toolName:str.optional(),text:str.optional(),summary:str.optional(),tokensBefore:num.optional(),customType:str.optional(),parts:z.array(partSchema).optional(),command:str.optional(),exitCode:num.nullish(),tone:str.optional(),model:str.optional(),provider:str.optional()}),
]);
export type HistoryItem = z.infer<typeof historyItemSchema>;
export const queueFileSchema = z.object({name:str,mime:str.optional(),isImage:bool.optional(),path:str.optional(),size:num.optional()});
export const queueItemSchema = z.object({id:str,text:str,files:z.array(queueFileSchema)});
export const versionSchema = z.object({count:num,tailId:str.nullable(),format:str.optional()});
export const cursorSchema = z.object({sessionFile:str.optional(),before:str.nullable(),total:num});
export const historyPageSchema = z.object({history:z.array(historyItemSchema),historyPage:cursorSchema});
export type HistoryCursor = z.infer<typeof cursorSchema>;
// Three run states only: running (a turn or a compaction), ended (the last turn finished on its
// own), interrupted (it was cut off). "What waits on the user" is a separate count, not a state.
export const phaseSchema = z.enum(["running","ended","interrupted"]);
export type SessionPhase = z.infer<typeof phaseSchema>;
export const pendingSchema = z.object({questions:num,dialogs:num,queue:num,blocked:num,reviews:num.optional()});
export type SessionPending = z.infer<typeof pendingSchema>;
export const sessionStatusSchema = z.object({phase:phaseSchema,running:bool,pending:pendingSchema.optional()});
const questionsSchema=z.array(z.object({id:str.min(1),question:str,deferred:bool,batch:str.optional()}));
export type BackgroundQuestion=z.infer<typeof questionsSchema>[number];
export const helloSchema = z.object({type:z.literal("hello"),dev:bool,state:stateSchema,history:z.array(historyItemSchema).nullable(),
  models:z.array(modelSchema),historyVersion:versionSchema,historyPage:cursorSchema.optional(),requestId:str.optional(),
  deliveries:z.array(z.object({messageId:str,path:str,sha256:str,kind:str,size:z.number(),mime:str})).optional(),
  board:boardSchema.optional(),questions:questionsSchema.optional(),
  queue:z.object({
    steering:z.array(str),followUp:z.array(str),
    steeringItems:z.array(queueItemSchema).optional(),followUpItems:z.array(queueItemSchema).optional(),
  }).optional(),
  liveTail:z.object({kind:z.literal("assistant"),parts:z.array(partSchema),streaming:z.literal(true),timestamp:num.optional()}).optional(),
  pendingUser:str.optional(),
});
export type Hello = z.infer<typeof helloSchema>;
export const questionDraft = z.object({selectedOptions:z.array(num),customAnswer:str,text:str});
export type QuestionDraft = z.infer<typeof questionDraft>;
const scope = {sessionFile:str.optional()};
const dialog = {...scope,id:str,permission:bool.optional()};
export const dialogSchema = z.discriminatedUnion("type", [
  z.object({...dialog,type:z.literal("ui-select"),title:str,options:z.array(str),execution:z.object({draftId:str.optional(),model:str.optional(),thinkingLevel:str.optional()}).optional()}),
  z.object({...dialog,type:z.literal("ui-confirm"),title:str,message:str}),
  z.object({...dialog,type:z.literal("ui-input"),title:str,placeholder:str.optional()}),
  z.object({...dialog,type:z.literal("ui-editor"),title:str,prefill:str.optional()}),
  z.object({...dialog,type:z.literal("ui-batch"),batchId:str.optional(),canDefer:bool.optional(),questions:z.array(z.object({draft:questionDraft.optional(),questionId:str,question:str,multiSelect:bool,options:z.array(z.object({label:str,description:str.optional()})).optional()}))}),
  z.object({...dialog,type:z.literal("ui-question"),questionId:str,question:str,options:z.array(z.object({label:str,description:str.optional()})).optional(),multiSelect:bool,canDefer:bool,draft:questionDraft.optional()}),
]);
export type Dialog = z.infer<typeof dialogSchema>;
export const terminalSchema = z.object({id:str,name:str,description:str,cwd:str,state:str,commandState:str.optional(),command:str.optional(),exitCode:num.nullish(),signal:num.optional(),startedAt:num});
export type Terminal = z.infer<typeof terminalSchema>;
// The SDK event payload is extensible. Unknown event types pass through the
// envelope and are ignored unless a domain reducer recognizes their fields.
export const eventSchema = z.looseObject({type:str,historyId:str.optional()});
export type AgentEvent = z.infer<typeof eventSchema>;
export const ideaSchema=z.object({revision:str,items:z.array(z.object({id:str,text:str,done:z.boolean().optional(),archived:z.enum(["accepted","discarded"]).optional(),files:z.array(z.object({name:str,path:str,size:z.number(),mime:str})).optional()}))});
export type Ideas=z.infer<typeof ideaSchema>;
export const messageSchema = z.union([
  z.object({type:z.literal("ideas-result"),cwd:str,sessionFile:str,requestId:str,snapshot:ideaSchema.optional(),error:str.optional()}),
  z.object({type:z.literal("ideas-changed"),cwd:str,sessionFile:str,revision:str}),
  helloSchema, dialogSchema,
  z.object({type:z.literal("questions-state"),sessionFile:str,questions:questionsSchema}),
  z.object({type:z.literal("task-state"),sessionFile:str,board:boardSchema}),
  z.object({type:z.literal("task-result"),sessionFile:str,board:boardSchema,requestId:str,error:str.optional()}),
  z.object({type:z.literal("task-export-result"),sessionFile:str,requestId:str,filename:str,content:str}),
  z.object({...dialog,type:z.literal("ui-dismiss"),keepDraft:bool.optional()}),
  stateSchema.extend({type:z.literal("state")}),
  z.object({type:z.literal("models"),models:z.array(modelSchema)}),
  z.object({type:z.literal("event"),...scope,event:eventSchema}),
  z.object({type:z.literal("session_status"),sessionFile:str,running:bool,phase:phaseSchema.optional(),pending:pendingSchema.optional()}),
  z.object({type:z.enum(["closed","reload_done"]),...scope,requestId:str.optional()}),
  z.object({type:z.literal("error"),...scope,requestId:str.optional(),message:str}),
  z.object({type:z.literal("__dev_reload"),file:str}),
  z.object({type:z.literal("prompt-receipt"),sessionFile:str,messageId:str,status:z.enum(["saved","pending","unknown","missing"])}),
  z.object({type:z.literal("user_prompt"),...scope,text:str,queued:z.enum(["steer","followUp"]).optional()}),
  z.object({type:z.literal("bash_start"),...scope,command:str,excluded:bool}),
  z.object({type:z.literal("bash_chunk"),...scope,chunk:str}),
  z.object({type:z.literal("bash_result"),...scope,output:str,exitCode:num.nullish(),cancelled:bool,truncated:bool}),
  z.object({type:z.literal("ui-notify"),...scope,message:str,tone:z.enum(["info","warning","error"])}),
  z.object({type:z.literal("ui-status"),...scope,key:str,text:str.optional()}),
  z.object({type:z.enum(["terminals","shell-tasks"]),...scope,terminals:z.array(terminalSchema).optional(),tasks:z.array(terminalSchema).optional()}),
  z.object({type:z.enum(["terminal-output","shell-output"]),...scope,ok:bool.optional(),name:str.optional(),command:str.optional(),state:str.optional(),commandState:str.optional(),exitCode:num.nullish(),output:str.optional()}),
  z.object({type:z.literal("terminal-data"),...scope,id:str,text:str,reset:bool,state:str.optional(),commandState:str.optional(),exitCode:num.nullish(),command:str.optional(),kind:str.optional(),clientId:str.optional()}),
  z.object({type:z.literal("browser-state"),...scope,pages:z.array(z.object({id:str,url:str,title:str,active:bool,favicon:str.optional()})),activeId:str.optional(),controller:str}),
  z.object({type:z.literal("browser-frame"),...scope,data:str}),
  z.object({type:z.literal("browser-result"),ok:bool,error:str.optional()}),
  z.object({type:z.enum(["terminal-result","shell-result","terminal-start-result"]),ok:bool,error:str.optional(),id:str.optional()}),
  z.object({type:z.literal("plan-state"),...scope,active:bool,planMarkdown:str.optional()}),
  z.object({type:z.literal("pending-execution"),...scope,pending:bool}),
  z.object({type:z.literal("permission-mode"),...scope,mode:permissionSchema}),
  z.object({type:z.literal("shortcuts"),bindings:z.record(str,str),requestId:str.optional()}),
  z.object({type:z.literal("aliases"),aliases:z.record(str,str),requestId:str.optional()}),
]);
export type ServerMessage = z.infer<typeof messageSchema>;
export type Attachment = {name:string;data:string;mime:string;isImage:boolean};
export type QuestionAnswer = {status:"answered"|"deferred"|"cancelled"|"skipped";answer?:string;option?:number;options?:number[];customAnswer?:string;draft?:QuestionDraft};
export type ClientMessage =
  // cwd is the pool key; sessionFile still routes the reply to the session that asked.
  | {type:"ideas-get";cwd:string;sessionFile:string;requestId:string}
  | {type:"ideas-save";cwd:string;sessionFile:string;requestId:string;change:Ideas}
  | {type:"question-open";sessionFile:string;id:string}
  | {type:"task-mode";sessionFile:string;enabled:boolean}
  | {type:"task-edit";sessionFile:string;requestId:string;revision:string;edit:{list:TaskList;change:TaskChange}}
  | {type:"task-import";sessionFile:string;requestId:string;revision:string}
  | {type:"task-export";sessionFile:string;requestId:string}
  | {type:"hello"; historyVersion?:z.infer<typeof versionSchema>}
  | {type:"open";cwd:string;sessionFile?:string;requestId?:string}
  | {type:"new-session";cwd?:string;requestId?:string}
  | {type:"refresh"|"close";requestId?:string}
  | {type:"prompt-status";sessionFile:string;messageId:string}
  | {type:"queue-send";sessionFile?:string}
  | {type:"queue-edit";sessionFile?:string;id:string;text:string;keep?:string[];files?:Attachment[]}
  | {type:"queue-delete";sessionFile?:string;id:string}
  | {type:"prompt";sessionFile?:string;messageId?:string;text:string;files?:Attachment[];bang?:0|1|2;queue?:"steer"|"followUp"}
  | {type:"abort"|"bash_abort"|"compact"|"model-catalog"|"terminals"|"shell-tasks"|"plan-mode"|"plan-review"}
  | {type:"browsers"|"browser-subscribe"|"browser-unsubscribe"|"browser-takeover"|"browser-release"}
  | {type:"browser-input";kind:string;x?:number;y?:number;dx?:number;dy?:number;text?:string;key?:string}
  | {type:"browser-activate";id:string}
  | {type:"model";provider:string;id:string} | {type:"rename";name:string} | {type:"thinking";level:string}
  | {type:"ui-select-answer"|"ui-input-answer"|"ui-editor-answer";id:string;value?:string;sessionFile?:string}
  | {type:"ui-select-answer";id:string;sessionFile?:string;value:{choice:string;model:string;thinkingLevel:string}}
  | {type:"ui-confirm-answer";id:string;value?:boolean;sessionFile?:string}
  | {type:"ui-question-answer";id:string;answer:QuestionAnswer;sessionFile?:string}
  | {type:"ui-batch-answer";id:string;answers:QuestionAnswer[];sessionFile?:string}
  | {type:"terminal-start"|"shell-start";name:string;description:string;command:string}
  | {type:"terminal-view"|"shell-view"|"terminal-close"|"shell-stop"|"terminal-interrupt"|"terminal-subscribe"|"terminal-unsubscribe";id:string}
  | {type:"terminal-input";id:string;data:string}
  | {type:"terminal-signal";id:string;signal?:"SIGINT"}
  | {type:"permission-mode";mode:PermissionMode}
  | {type:"shortcuts-get"} | {type:"shortcuts-set";bindings:Record<string,string>}
  | {type:"aliases-get"} | {type:"aliases-set";cwd:string;alias:string};

export const browseSchema = z.object({path:str,parent:str.nullable(),dirs:z.array(str),files:z.array(str)});
export const sessionsSchema = z.object({sessions:z.array(z.object({path:str,id:str,cwd:str,name:str.optional(),parentSessionPath:str.optional(),created:str,modified:str,messageCount:num,firstMessage:str,allMessagesText:str.optional(),open:bool,running:bool,interrupted:bool,phase:phaseSchema.optional(),pending:pendingSchema.optional()}))});
export type SessionRow = z.infer<typeof sessionsSchema>["sessions"][number];
export const portsSchema = z.object({wslIp:str.nullable(),rules:z.array(z.object({listenAddress:str,listenPort:num,connectAddress:str,connectPort:num,status:z.enum(["ok","stale","windows","external"])})),firewallRule:bool,firewallLan:bool});
export const packSchema = z.object({name:str,ticket:str});
