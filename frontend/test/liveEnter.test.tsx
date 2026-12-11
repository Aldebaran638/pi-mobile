// 入场标记回归：只有实时路径（WS 事件 / bash / notice）新增的条目带 enter:"live"，
// 快照、向上分页、水合得来的历史条目不带，因此刷新与切会话不会满屏重播入场动画。
import {cleanup,render} from "@testing-library/react";
import {afterEach,expect,test} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {chatReducer} from "../src/domain/chatReducer";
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
  expect(container.querySelector(".node-slot")?.getAttribute("data-enter")).toBe("live");
});

test("bash 与 notice 也是实时路径，同样带标记",()=>{
  const bash=chatReducer(emptyChat(),{type:"bash",frame:{type:"bash_start",command:"ls",excluded:false}});
  expect(bash.items[0]?.enter).toBe("live");
  const notice=chatReducer(bash,{type:"notice",tone:"warn",text:"提示"});
  expect(notice.items[1]?.enter).toBe("live");
});