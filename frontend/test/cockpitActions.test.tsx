import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import Cockpit from "../src/screens/Cockpit";

const row={id:"sample",email:"mock@example.test",plan:null,membership:"outside",hourlyPercent:50,weeklyPercent:null,requiresReauth:false,quotaFailed:false};
function snapshot(membership:string,remaining=50){
  return Response.json({running:true,accounts:[{...row,membership,hourlyPercent:remaining}]});
}
type Write={id:string;action:string;expected:string};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

test("取消移出零写入；移出与刷新后回读最新状态",async()=>{
  const confirm=vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm",confirm);
  const writes:Write[]=[];
  const state={membership:"outside",hourly:50,quotaFailed:false};
  vi.stubGlobal("fetch",async(url:string,init:RequestInit={})=>{
    if(url.endsWith("/change")){
      const body=JSON.parse(String(init.body)) as Write;
      writes.push(body);
      if(body.action==="join")state.membership="active";
      if(body.action==="remove")state.membership="outside";
      if(body.action==="refresh"){state.hourly=70;state.quotaFailed=false;}
      return Response.json({ok:true});
    }
    return Response.json({running:true,accounts:[{...row,membership:state.membership,hourlyPercent:state.hourly,quotaFailed:state.quotaFailed}]});
  });
  render(<Cockpit/>);
  await screen.findByText("网关运行中");
  await waitFor(()=>expect(writes).toHaveLength(1)); // 打开页面时的自动同步
  expect(writes[0]).toEqual({id:"sample",action:"refresh",expected:"outside"});
  fireEvent.click(screen.getByText("账号详情"));
  fireEvent.click(await screen.findByText("加入号池"));
  await screen.findByText("移出号池");
  expect(confirm).not.toHaveBeenCalled(); // 只有移出需要确认
  fireEvent.click(screen.getByText("移出号池"));
  expect(confirm).toHaveBeenCalledTimes(1); // 第一次取消：不应写入
  expect(writes).toHaveLength(2);
  fireEvent.click(screen.getByText("移出号池"));
  await screen.findByText("加入号池");
  expect(confirm).toHaveBeenCalledTimes(2);
  fireEvent.click(await screen.findByText("刷新配额"));
  await waitFor(()=>expect(screen.getByText("70%")).toBeTruthy());
  expect(writes.slice(1).map(({action,expected})=>({action,expected}))).toEqual([
    {action:"join",expected:"outside"},
    {action:"remove",expected:"active"},
    {action:"refresh",expected:"outside"},
  ]);
});

test("结果未确认时锁定操作，只重读列表不再重发写请求",async()=>{
  const writes:Write[]=[];
  let release=()=>{};
  vi.stubGlobal("fetch",async (url:string,init:RequestInit={})=>{
    if(url.endsWith("/change")){
      const body=JSON.parse(String(init.body)) as Write;
      writes.push(body);
      if(body.action==="refresh"&&writes.length===1)return Response.json({ok:true});
      return new Promise((_,reject)=>{release=()=>reject(new Error("timeout"));});
    }
    return snapshot("active");
  });
  render(<Cockpit/>);
  fireEvent.click(await screen.findByText("账号详情"));
  const button=screen.getByText("刷新配额");
  fireEvent.click(button);
  await waitFor(()=>expect(writes).toHaveLength(2));
  fireEvent.click(button);
  expect(button.hasAttribute("disabled")).toBe(true);
  release();
  await waitFor(()=>expect(screen.getByText(/未能确认操作成功/)).toBeTruthy());
  expect(writes.filter(item=>item.action==="refresh")).toHaveLength(2);
});