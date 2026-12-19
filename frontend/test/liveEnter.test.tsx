// 入场标记回归：只有实时路径（WS 事件 / bash / notice）新增的条目带 enter:"live"，
// 快照、向上分页、水合得来的历史条目不带，因此刷新与切会话不会满屏重播入场动画。
import {cleanup,render} from "@testing-library/react";
import {afterEach,expect,test} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {chatReducer} from "../src/domain/chatReducer";
import {projectFlow,type FlowNode} from "../src/domain/projectFlow";
import {emptyChat,type Chat} from "../src/domain/chatModel";
import type {HistoryItem,Hello} from "../src/domain/protocol";

afterEach(cleanup);

const timestamp=Date.parse("2026-01-01T00:00:00Z");
const iso=new Date(timestamp).toISOString();
const metadata=(historyId:string)=>({historyId,timestamp:iso});
const history:HistoryItem[]=[
  {...metadata("1"),kind:"user",text:"Hi"},
  {...metadata("2"),kind:"assistant",parts:[{type:"toolCall",toolCallId:"x",toolName:"read",args:{path:"file"}}],stopReason:"toolUse"},
  {...metadata("3"),kind:"toolResult",toolName:"read",toolCallId:"x",text:"contents",isError:false},
];
const hello:Hello={type:"hello",dev:false,history,models:[],historyVersion:{count:history.length,tailId:null},state:{open:true,sessionTitle:"chat",streaming:false,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false}};
const helloWith=(items:HistoryItem[]):Hello=>({...hello,history:items,historyVersion:{count:items.length,tailId:null}});
const renderable=(chat:Chat)=>render(<MessageList chat={chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);

test("快照、分页、水合造出的历史条目都不带实时入场标记",()=>{
  const snapshot=chatReducer(emptyChat(),{type:"snapshot",hello});
  expect(snapshot.items.map(item=>item.enter)).toEqual([undefined,undefined,undefined]);
  const older=chatReducer(snapshot,{type:"older",history:[{...metadata("0"),kind:"user",text:"earlier"}]});
  expect(older.items.every(item=>item.enter===undefined)).toBe(true);
  const hydrated=chatReducer(snapshot,{type:"hydrate",item:{...metadata("3"),kind:"toolResult",toolName:"read",toolCallId:"x",text:"contents",isError:false}});
  expect(hydrated.items.every(item=>item.enter===undefined)).toBe(true);
  const {container}=renderable(snapshot);
  expect(container.querySelectorAll('[data-enter="live"]')).toHaveLength(0);
});

test("实时事件新增的消息与工具节点带标记，并渲染成 data-enter",()=>{
  const live=chatReducer(emptyChat(),{type:"event",event:{type:"message_start",message:{role:"user",content:"Now",timestamp}}});
  const chat=chatReducer(live,{type:"event",event:{type:"tool_execution_start",toolName:"read",toolCallId:"x",args:{path:"file"}}});
  expect(chat.items.map(item=>item.enter)).toEqual(["live","live"]);
  const {container}=renderable(chat);
  expect(container.querySelector(".msg-user")?.closest(".flow-node")?.getAttribute("data-enter")).toBe("live");
  // 过程块整体由外层 flow-node 缓入；随块一起挂载的首个节点不再叠加 node-enter
  expect(container.querySelector(".pending-badge")).toBeNull();
  expect(container.querySelector(".process-box")?.closest(".flow-node")?.getAttribute("data-enter")).toBe("live");
  expect(container.querySelector(".node-slot")?.getAttribute("data-enter")).toBeNull();
});

test("未处理只标记明确指定的历史消息，恢复工作后不再出现",()=>{
  const snapshot=chatReducer(emptyChat(),{type:"snapshot",hello:{...helloWith(history.slice(0,1)),pendingUser:"1"}});
  const {container,rerender}=renderable(snapshot);
  expect(container.querySelector(".pending-badge")?.textContent).toContain("尚未处理");
  const running=chatReducer(snapshot,{type:"event",event:{type:"agent_start"}});
  const settled=chatReducer(running,{type:"event",event:{type:"agent_settled"}});
  rerender(<MessageList chat={settled} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  expect(container.querySelector(".pending-badge")).toBeNull();
});

test("bash 与 notice 也是实时路径，同样带标记",()=>{
  const bash=chatReducer(emptyChat(),{type:"bash",frame:{type:"bash_start",command:"ls",excluded:false}});
  expect(bash.items[0]?.enter).toBe("live");
  const notice=chatReducer(bash,{type:"notice",tone:"warn",text:"提示"});
  expect(notice.items[1]?.enter).toBe("live");
});

test("toolcall_end 先于 tool_execution_start 时，首个工具节点立刻带实时标记",()=>{
  const assistant={role:"assistant",content:[],timestamp};
  let chat=chatReducer(emptyChat(),{type:"event",event:{type:"message_start",message:assistant}});
  chat=chatReducer(chat,{type:"event",event:{type:"message_update",assistantMessageEvent:{type:"toolcall_end",contentIndex:0,toolCall:{id:"x",name:"read",arguments:{path:"file"}}}}});
  // 工具结果还没来，节点由 projectFlow 现造——这里漏标记就会先无动画蹦出来再重播一次
  const nodes:FlowNode[]=projectFlow(chat.items,chat.streaming).flatMap(row=>row.kind==="turn"?row.nodes:[row.node]);
  const tool=nodes.find(node=>node.kind==="tool");
  expect(tool?.enter).toBe("live");
});

const flowNodes=(chat:Chat)=>projectFlow(chat.items,chat.streaming).flatMap(row=>row.kind==="turn"?row.nodes:[row.node]);

test("报错/重试节点在实时流下带标记，在历史快照下不带",()=>{
  const failed={role:"assistant",content:[{type:"text",text:"半句"}],stopReason:"error",errorMessage:"上游 502",timestamp};
  const live=chatReducer(emptyChat(),{type:"event",event:{type:"message_end",message:failed}});
  const liveErrors=flowNodes(live).find(node=>node.kind==="errors");
  expect(liveErrors?.enter).toBe("live");
  const replay=chatReducer(emptyChat(),{type:"snapshot",hello:helloWith([{...metadata("9"),kind:"assistant",parts:[{type:"text",text:"半句"}],stopReason:"error",errorMessage:"上游 502"}])});
  const replayErrors=flowNodes(replay).find(node=>node.kind==="errors");
  expect(replayErrors).toBeTruthy();
  expect(replayErrors?.enter).toBeUndefined();
});

test("长度上限截断的空回复与警告节点继承实时标记",()=>{
  const truncated={role:"assistant",content:[],stopReason:"length",errorMessage:"回复因长度上限结束",timestamp};
  const chat=chatReducer(emptyChat(),{type:"event",event:{type:"message_end",message:truncated}});
  const nodes=flowNodes(chat);
  expect(nodes.filter(node=>node.enter==="live").length).toBe(2);
});

test("历史错误按用户输入分轮，只有当前轮收到重试事件才显示次数",()=>{
  const failure=(id:string):HistoryItem=>({...metadata(id),kind:"assistant",parts:[],stopReason:"error",errorMessage:"Upstream stream disconnected"});
  const snapshot=chatReducer(emptyChat(),{type:"snapshot",hello:helloWith([
    {...metadata("1"),kind:"user",text:"第一轮"},failure("2"),failure("3"),
    {...metadata("4"),kind:"user",text:"继续"},failure("5"),
  ])});
  const {container,rerender}=renderable(snapshot);
  const summaries=()=>Array.from(container.querySelectorAll(".retry-wrap summary"),el=>el.textContent);
  expect(summaries()).toEqual(["异常记录 2 条","异常记录 1 条"]);
  const retrying=chatReducer(snapshot,{type:"event",event:{type:"auto_retry_start",attempt:1,maxAttempts:3}});
  rerender(<MessageList chat={retrying} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  expect(summaries()).toEqual(["异常记录 2 条","自动重试 1/3"]);
});

test("重试卡只有一个子节点，能整体走 flow-node 的展开",()=>{
  const failed={role:"assistant",content:[],stopReason:"error",errorMessage:"上游 502",timestamp};
  const chat=chatReducer(emptyChat(),{type:"event",event:{type:"message_end",message:failed}});
  const {container}=renderable(chat);
  const card=container.querySelector(".retry-card");
  expect(card?.children).toHaveLength(2);
  expect(card?.parentElement?.className).toContain("flow-node");
  expect(card?.parentElement?.getAttribute("data-enter")).toBe("live");
});