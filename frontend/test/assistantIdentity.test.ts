import {expect,test} from "vitest";
import {agentItem} from "../src/domain/agentMessages";
import {chatReducer} from "../src/domain/chatReducer";
import {emptyChat,historyToItems} from "../src/domain/chatModel";
import type {HistoryItem} from "../src/domain/protocol";

const timestamp=Date.parse("2026-01-01T00:00:00Z");
const usage={input:120,output:30,cacheRead:40,cacheWrite:5,reasoning:12,totalTokens:195,
  cost:{input:0.12,output:0.06,cacheRead:0.004,cacheWrite:0.005,total:0.189,totalFromProvider:false}};
const raw={role:"assistant",content:[{type:"text",text:"Hello"}],model:"m",provider:"p",usage,stopReason:"stop",errorMessage:"",timestamp};

test("实时 message_end 带 historyId、模型与原始 usage；历史与实时同一请求身份一致",()=>{
  const live=chatReducer(emptyChat(),{type:"event",event:{type:"message_end",historyId:"entry-1",message:raw}});
  const item=live.items[0];
  expect(item).toMatchObject({kind:"assistant",historyId:"entry-1",model:"m",provider:"p",usage});
  expect(live.items).toHaveLength(1);
  const history=[historyToItems({historyId:"entry-1",timestamp:new Date(timestamp).toISOString(),kind:"assistant",parts:[{type:"text",text:"Hello"}],model:"m",provider:"p",usage,stopReason:"stop"})[0]];
  expect(history[0]).toMatchObject({historyId:"entry-1",model:"m",provider:"p",usage});
});

test("message_start 无身份，message_end 补上同一 historyId 且保留流式项 id",()=>{
  let chat=chatReducer(emptyChat(),{type:"event",event:{type:"agent_start"}});
  chat=chatReducer(chat,{type:"event",event:{type:"message_start",message:{role:"assistant",content:[],timestamp}}});
  const liveId=chat.items[0]?.id;
  expect(chat.items[0]).toMatchObject({kind:"assistant",isStreaming:true});
  expect(chat.items[0]?.historyId).toBeUndefined();
  chat=chatReducer(chat,{type:"event",event:{type:"message_end",historyId:"entry-2",message:raw}});
  expect(chat.items[0]).toMatchObject({id:liveId,kind:"assistant",historyId:"entry-2",model:"m",provider:"p",usage,isStreaming:false});
});

test("无 usage 时实时与历史都缺省该字段，不补 0",()=>{
  const noUsage={role:"assistant",content:[],stopReason:"error",errorMessage:"中断",timestamp};
  expect(agentItem("live","x")).toBeUndefined();
  const mapped=agentItem("live",noUsage,"entry-3");
  expect(mapped).toMatchObject({kind:"assistant",historyId:"entry-3",stopReason:"error",errorMessage:"中断"});
  expect(mapped && "usage" in mapped).toBe(false);
  const live=chatReducer(emptyChat(),{type:"event",event:{type:"message_end",historyId:"entry-3",message:noUsage}});
  const liveItem=live.items[0];
  expect(liveItem).toMatchObject({kind:"assistant",historyId:"entry-3"});
  expect(liveItem && "usage" in liveItem).toBe(false);
  const [historyItem]=historyToItems({kind:"assistant",historyId:"entry-3",timestamp:new Date(timestamp).toISOString(),parts:[],stopReason:"error",errorMessage:"中断"});
  expect(historyItem).toMatchObject({kind:"assistant",historyId:"entry-3"});
  expect(historyItem && "usage" in historyItem).toBe(false);
});
