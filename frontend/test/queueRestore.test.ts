// 刷新后队列要能从 hello 的快照恢复：队列只靠 queue_update 增量更新，
// 否则刷新就丢，直到下一次队列变化才重新出现。新旧两种格式都要吃。
import {describe,expect,test} from "vitest";
import {chatReducer} from "../src/domain/chatReducer";
import {emptyChat,queueFrom} from "../src/domain/chatModel";
import type {Hello} from "../src/domain/protocol";

type QueuePayload = NonNullable<Hello["queue"]>;
const hello=(queue?:QueuePayload):Hello=>({
  type:"hello",dev:false,history:[],models:[],historyVersion:{count:0,tailId:null},
  state:{open:true,sessionTitle:"chat",streaming:true,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false},
  ...(queue?{queue}:{}),
});
const strings=(steering:string[],followUp:string[]):QueuePayload=>({steering,followUp});

describe("队列快照", () => {
  test("hello 带队列时恢复出来", () => {
    const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello(strings(["转向这条"],["跟进这条","还有这条"]))});
    expect(chat.queue.steering.map(item=>item.text)).toEqual(["转向这条"]);
    expect(chat.queue.followUp.map(item=>item.text)).toEqual(["跟进这条","还有这条"]);
  });

  test("结构化条目优先，附件一起恢复", () => {
    const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello({
      steering:["看图"],followUp:[],
      steeringItems:[{id:"q1",text:"看图",files:[{name:"a.png",isImage:true,path:"uploads/a.png",size:2048}]}],
      followUpItems:[],
    })});
    expect(chat.queue.steering[0]?.files[0]).toMatchObject({name:"a.png",isImage:true,path:"uploads/a.png",size:2048});
  });

  test("hello 不带队列时保持原样（老服务端 / 空队列）", () => {
    const before={...emptyChat(),queue:{steering:[{id:"keep",text:"已有",files:[]}],followUp:[]}};
    expect(chatReducer(before,{type:"snapshot",hello:hello()}).queue.steering.map(item=>item.text)).toEqual(["已有"]);
    expect(chatReducer(emptyChat(),{type:"snapshot",hello:hello()}).queue).toEqual({steering:[],followUp:[]});
  });

  test("快照里的数组是拷贝，不和 hello 对象共享引用", () => {
    const source=strings(["a"],[]);
    const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello(source)});
    source.steering.push("b");
    expect(chat.queue.steering.map(item=>item.text)).toEqual(["a"]);
  });

  test("queueFrom 兼容纯字符串和结构化条目", () => {
    expect(queueFrom({steering:["x"],followUp:["y"]})).toEqual({
      steering:[{id:"legacy:0",text:"x",files:[]}],
      followUp:[{id:"legacy:0",text:"y",files:[]}],
    });
    expect(queueFrom(undefined)).toEqual({steering:[],followUp:[]});
  });
});
