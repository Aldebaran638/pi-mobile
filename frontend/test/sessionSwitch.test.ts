// 会话切换回归：hello 引导到目标会话时，上一个会话的 bash/计划状态必须清掉。
// 取代旧 web/ 的 bash-leak-test（那套驱动 app.js 的 applyHello）。
import {afterEach,expect,test,vi} from "vitest";

type Handler=(message:unknown)=>void;
const mocks=vi.hoisted(()=>({send:vi.fn(()=>true),hello:undefined as Handler|undefined}));
vi.mock("../src/transport/wsClient",()=>({createWsClient:(options:{onMessage:Handler})=>{
  mocks.hello=options.onMessage;
  return {send:mocks.send,connect:vi.fn()};
}}));
vi.mock("../src/transport/apiClient",()=>({createApi:()=>({})}));
vi.mock("../src/transport/androidBridge",()=>({reportViewing:vi.fn()}));

const {useChatStore}=await import("../src/store/stores");
await import("../src/store/runtime");

const state={open:true,cwd:"/repo",sessionFile:"/repo/a.jsonl",sessionTitle:"会话甲",streaming:false,compacting:false,model:null,permissionMode:"ask" as const,contextUsage:null,drift:false};

afterEach(()=>{vi.clearAllMocks();localStorage.clear();});

test("引导 hello 会打开目标会话，并清掉遗留的 bash/计划状态",()=>{
  useChatStore.setState({bashRunning:true,plan:true,planMarkdown:"遗留计划"});
  mocks.hello?.({type:"hello",state,models:[],dev:false});
  expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({type:"open",cwd:"/repo",sessionFile:"/repo/a.jsonl"}));
  expect(useChatStore.getState().bashRunning).toBe(false);
  expect(useChatStore.getState().plan).toBe(false);
  expect(useChatStore.getState().planMarkdown).toBeUndefined();
});