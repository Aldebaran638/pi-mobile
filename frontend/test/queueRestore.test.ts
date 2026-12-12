// 刷新后队列要能从 hello 的快照恢复：队列只靠 queue_update 增量更新，
// 否则刷新就丢，直到下一次队列变化才重新出现。
import {describe,expect,test} from "vitest";
import {chatReducer} from "../src/domain/chatReducer";
import {emptyChat} from "../src/domain/chatModel";
import type {Hello} from "../src/domain/protocol";

const hello=(queue?:{steering:string[];followUp:string[]}):Hello=>({
  type:"hello",dev:false,history:[],models:[],historyVersion:{count:0,tailId:null},
  state:{open:true,sessionTitle:"chat",streaming:true,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false},
  ...(queue?{queue}:{}),
});

describe("队列快照", () => {
  test("hello 带队列时恢复出来", () => {
    const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello({steering:["转向这条"],followUp:["跟进这条","还有这条"]})});
    expect(chat.queue).toEqual({steering:["转向这条"],followUp:["跟进这条","还有这条"]});
  });

  test("hello 不带队列时保持原样（老服务端 / 空队列）", () => {
    const before={...emptyChat(),queue:{steering:["已有"],followUp:[]}};
    expect(chatReducer(before,{type:"snapshot",hello:hello()}).queue).toEqual({steering:["已有"],followUp:[]});
    expect(chatReducer(emptyChat(),{type:"snapshot",hello:hello()}).queue).toEqual({steering:[],followUp:[]});
  });

  test("快照里的数组是拷贝，不和 hello 对象共享引用", () => {
    const source={steering:["a"],followUp:[]};
    const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello(source)});
    source.steering.push("b");
    expect(chat.queue.steering).toEqual(["a"]);
  });
});
