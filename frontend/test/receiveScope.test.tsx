// 不在聊天页时（灵感、会话 Skill 有自己的页），带 sessionFile 的回执仍要落到对应 store：
// 这里曾经因为只认 chat store 的会话而整条丢弃，灵感页就永远停在「正在读取灵感…」。
import {act,cleanup} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";

vi.mock("../src/store/runtime",()=>({
  send:()=>true,navigate:()=>{},refreshSession:()=>{},newSession:()=>{},closeSession:()=>{},
  api:{fileUrl:()=>""},
}));
vi.mock("../src/store/delivery",()=>({deliver:async()=>true,useDelivery:Object.assign(()=>undefined,{setState:()=>{}})}));

const {receive}=await import("../src/store/receive");
const {useIdeas}=await import("../src/store/ideas");
const {useChatStore,useNavigationStore}=await import("../src/store/stores");

const file="/tmp/session.jsonl";
const cwd="/tmp/work";
afterEach(()=>{cleanup();useChatStore.setState({session:undefined} as never);useIdeas.setState({cwd:"",sessionFile:"",data:undefined,request:undefined,remote:undefined,dirty:false});});

test("灵感页在没有聊天会话时也收得到回执",()=>{
  useChatStore.setState({session:undefined} as never);
  act(()=>{useNavigationStore.setState({route:{screen:"ideas",sessionFile:file,cwd}} as never);});
  act(()=>{useIdeas.setState({cwd,sessionFile:file,request:"r1",dirty:false});});
  act(()=>{receive({type:"ideas-result",cwd,sessionFile:file,requestId:"r1",snapshot:{revision:"x",items:[]}} as never);});
  expect(useIdeas.getState().data?.revision).toBe("x");
});

test("别的会话的帧仍然被丢掉",()=>{
  useChatStore.setState({session:undefined} as never);
  act(()=>{useNavigationStore.setState({route:{screen:"ideas",sessionFile:file,cwd}} as never);});
  act(()=>{useIdeas.setState({cwd,sessionFile:file,request:"r1",dirty:false});});
  act(()=>{receive({type:"ideas-result",cwd,sessionFile:"/tmp/other.jsonl",requestId:"r1",snapshot:{revision:"y",items:[]}} as never);});
  expect(useIdeas.getState().data).toBeUndefined();
});
