import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import Cockpit from "../src/screens/Cockpit";

const base={plan:"Team",requiresReauth:false,quotaFailed:false,hourlyPercent:null,weeklyPercent:32};
const accounts=[
  {...base,id:"1",email:"one@example.test",membership:"active"},
  {...base,id:"2",email:"two@example.test",membership:"paused"},
  {...base,id:"3",email:"three@example.test",membership:"outside"},
  {...base,id:"4",email:"four@example.test",membership:"active",requiresReauth:true,quotaFailed:true},
];
type Reply={running:boolean;accounts:typeof accounts};
function stub(state:{reply:Reply|Error}){
  const writes:unknown[]=[];
  vi.stubGlobal("fetch",async(url:string,init:RequestInit={})=>{
    if(url.endsWith("/change")){
      writes.push(JSON.parse(String(init.body)));
      return Response.json({ok:true});
    }
    if(state.reply instanceof Error)throw state.reply;
    return Response.json(state.reply);
  });
  return writes;
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

test("counts include paused members; usage, details and combined filters",async()=>{
  const writes=stub({reply:{running:true,accounts}});
  const {container}=render(<Cockpit/>);
  await screen.findByText("网关运行中");
  expect(container.querySelector("progress")).toBeNull();
  expect(screen.getAllByRole("definition").map(el=>el.textContent)).toEqual(["4","3","1","1"]);
  expect(screen.getAllByText("未知")).toHaveLength(4);
  expect(screen.getAllByText("32%")).toHaveLength(4);
  fireEvent.click(screen.getByText("号池中"));
  expect(screen.getAllByRole("article")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button",{name:"未入池"}));
  expect(screen.getByRole("article").textContent).toContain("three@example.test");
  fireEvent.click(screen.getByText("异常"));
  expect(screen.getAllByRole("article")).toHaveLength(2);
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:" FOUR "}});
  expect(screen.getByRole("article").textContent).toContain("需重新授权");
  fireEvent.click(screen.getByText("账号详情"));
  expect(screen.getByText("账号 ID：4").closest("details")?.open).toBe(true);
  fireEvent.change(input,{target:{value:"missing"}});
  fireEvent.click(screen.getByText("清除筛选"));
  expect(screen.getAllByRole("article")).toHaveLength(4);
  // 只读缓存快照：进页不再自动遍历全池刷新配额；手动点击才写 refresh。
  await new Promise(resolve=>setTimeout(resolve,30));
  expect(writes).toEqual([]);
  const account4=screen.getByText("four@example.test").closest("article") as HTMLElement;
  fireEvent.click(within(account4).getByRole("button",{name:"刷新配额"}));
  await waitFor(()=>expect(writes).toHaveLength(1));
  expect(writes[0]).toEqual({id:"4",action:"refresh",expected:"active"});
});

test("failed reload clears stale rows; only a successful empty response shows zero accounts",async()=>{
  const state:{reply:Reply|Error}={reply:{running:true,accounts}};
  stub(state);
  render(<Cockpit/>);
  await screen.findByText("网关运行中");
  state.reply=new Error("offline");
  fireEvent.click(screen.getByText("刷新列表"));
  await screen.findByRole("alert");
  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.queryByText("账号总数")).toBeNull();
  state.reply={running:false,accounts:[]};
  fireEvent.click(screen.getByText("重试"));
  await screen.findByText("暂无 Codex 账号");
  expect(screen.getByText("网关未运行")).toBeTruthy();
});