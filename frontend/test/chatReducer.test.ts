import {expect,test} from "vitest";
import {chatReducer} from "../src/domain/chatReducer";
import {emptyChat} from "../src/domain/chatModel";
import type {HistoryItem,Hello} from "../src/domain/protocol";
const timestamp=Date.parse("2026-01-01T00:00:00Z");
const iso=new Date(timestamp).toISOString();
const user={role:"user",content:"Hi",timestamp};
const assistant={role:"assistant",content:[{type:"thinking",thinking:"A"},{type:"text",text:"Hello"},{type:"toolCall",id:"x",name:"read",arguments:{path:"file"}}],stopReason:"toolUse",timestamp};
const result={role:"toolResult",toolCallId:"x",toolName:"read",content:[{type:"text",text:"contents"}],isError:false,timestamp};
const metadata=(historyId:string)=>({historyId,timestamp:iso});
const history:HistoryItem[]=[
  {...metadata("1"),kind:"user",text:"Hi"},
  {...metadata("2"),kind:"assistant",parts:[{type:"thinking",text:"A"},{type:"text",text:"Hello"},{type:"toolCall",toolCallId:"x",toolName:"read",args:{path:"file"}}],stopReason:"toolUse"},
  {...metadata("3"),kind:"toolResult",toolName:"read",toolCallId:"x",text:"contents",isError:false},
];
const hello=(history:HistoryItem[]):Hello=>({type:"hello",dev:false,history,models:[],historyVersion:{count:history.length,tailId:null},state:{open:true,sessionTitle:"chat",streaming:false,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false}});
test("replay and streaming settle to the same renderable parts and tool outcome",()=>{
  const events=[{type:"agent_start"},{type:"message_start",message:user},{type:"message_start",message:{...assistant,content:[]}},{type:"message_update",assistantMessageEvent:{type:"thinking_delta",contentIndex:0,delta:"A"}},{type:"message_update",assistantMessageEvent:{type:"text_delta",contentIndex:1,delta:"Hel"}},{type:"message_end",message:assistant},{type:"tool_execution_start",toolName:"read",toolCallId:"x",args:{path:"file"}},{type:"tool_execution_end",toolName:"read",toolCallId:"x",result:{content:result.content},isError:false},{type:"message_end",message:result},{type:"agent_settled"}];
  const live=events.reduce((state,event)=>chatReducer(state,{type:"event",event}),emptyChat());
  const replay=chatReducer(emptyChat(),{type:"snapshot",hello:hello(history)});
  const view=(chat:typeof live)=>chat.items.map(item=>{
    switch(item.kind){
      case "user":return [item.kind,item.text,item.images];
      case "assistant":return [item.kind,item.isStreaming,item.parts,item.stopReason];
      case "tool":return [item.kind,item.name,item.toolCallId,item.status,item.output];
      default:return [item.kind];
    }
  });
  expect(view(live)).toEqual(view(replay));
});
test("prepending deduplicates pages and hydration replaces the deferred slot",()=>{
  const [first,second,third]=history;
  if(!first||!second||!third)throw new Error("fixture");
  const state=chatReducer(emptyChat(),{type:"snapshot",hello:hello([second,{...metadata(third.historyId),kind:"deferred",itemKind:"toolResult",bytes:30000}])});
  const older=chatReducer(state,{type:"older",history:[first,second]});
  expect(older.items.map(x=>x.kind)).toEqual(["user","assistant","deferred"]);
  expect(chatReducer(older,{type:"hydrate",item:third}).items.map(x=>x.kind)).toEqual(["user","assistant","tool"]);
});
