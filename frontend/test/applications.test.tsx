import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {AppLinks,AppPage,useApplications} from "../src/screens/Applications";
import {initialConfig} from "../src/domain/labSamples";
import {parseRoute} from "../src/domain/sessionRouter";
import {readDraft,setDraft,useAuthStore,useChatStore,useNavigationStore} from "../src/store/stores";
import {navigate} from "../src/store/runtime";

const target={cwd:"/mock",sessionFile:"/mock/test.jsonl"};
const snapshot={running:true,accounts:[{id:"sample",email:"demo@example.test",plan:"Team",membership:"active",requiresReauth:false,hourlyPercent:null,weeklyPercent:32,quotaFailed:false}]};
function Fixture(){
  const apps=useApplications(),route=useNavigationStore(s=>s.route);
  return <><AppLinks apps={apps}/>{["cockpit","qwen","lab"].includes(route.screen)&&<AppPage apps={apps} screen={route.screen}/>}</>;
}
test("实验室从应用进入，可多选和查看三题，浏览不调用模型",async()=>{
  const urls=setup(["lab"]);
  navigate({screen:"home"});render(<Fixture/>);
  fireEvent.click(await screen.findByRole("button",{name:"AI 实验室"}));
  await screen.findByText("书签筛选与空态");
  expect(parseRoute(new URL(location.href))).toEqual({screen:"lab"});
  const switches=screen.getAllByRole("switch");
  expect(switches).toHaveLength(3);
  fireEvent.click(switches[1]!);
  expect(screen.getByText(/已选 2 题/)).toBeTruthy();
  const summaries=screen.getAllByText("题面与验收");
  for(const summary of summaries.slice(1))fireEvent.click(summary);
  expect(document.querySelectorAll("details.lab-sample[open]")).toHaveLength(3);
  for(const pattern of [/恢复四条/,/林溪仍在/,/渡口排在花市前/])expect(screen.getByText(pattern)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("每题次数"),{target:{value:"3"}});
  expect(screen.getByText(/共 6 次/)).toBeTruthy();
  expect(screen.getByLabelText("题面 书签筛选与空态").classList.contains("text-area")).toBe(true);
  fireEvent.change(screen.getByLabelText("题面 书签筛选与空态"),{target:{value:"新题"}});
  expect(screen.queryByText(/恢复四条/)).toBeNull();
  fireEvent.click(screen.getByText("保存配置"));
  expect(await screen.findByText(/修改题面后/)).toBeTruthy();
  fireEvent.click(screen.getByRole("switch",{name:/通用检查/}));
  fireEvent.click(screen.getAllByText("复制题目")[0]!);
  expect(screen.getByText(/共 9 次/)).toBeTruthy();
  expect(urls).toEqual(["/api/apps","/api/apps/lab","/api/apps/lab/trial","/api/apps/lab/batches"]);
});
function setup(apps:string[]){
  const urls:string[]=[];
  vi.stubGlobal("fetch",async (url:string)=>{
    urls.push(url);
    if(url==="/api/apps")return Response.json({apps});
    if(url==="/api/apps/lab")return Response.json(initialConfig());
    if(url==="/api/apps/lab/trial")return Response.json({ready:false,problems:["缺少 Skill"],plan:null,planError:"测试不提供真实试跑",lastRun:null});
    if(url==="/api/apps/lab/batches")return Response.json({batches:[],storage:{totalBytes:0,batches:{count:0,bytes:0},trials:{count:0,bytes:0,frozenBytes:0},otherBytes:0}});
    if(url==="/api/apps/cockpit")return Response.json(snapshot);
    if(url==="/api/apps/qwen")return Response.json({days:[],models:[],lastAt:null,scannedBytes:0,truncated:false});
    throw Error("unexpected request");
  });
  useAuthStore.setState({token:"fixture",connection:"online"});
  return urls;
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
test("disabled: no entry or account probe even on a direct route",async()=>{
  const urls=setup([]);
  navigate({screen:"cockpit"});render(<Fixture/>);
  await screen.findByText("应用未启用");
  // 空列表也要给重试入口，而不是整块消失
  await screen.findByText("没有可用应用 · 重试");
  expect(screen.queryByRole("button",{name:"Cockpit"})).toBeNull();expect(urls).toEqual(["/api/apps"]);
});
test("enabled: one entry, on-demand snapshot and return to draft",async()=>{
  const urls=setup(["cockpit","cockpit"]);
  useChatStore.setState({session:{...target,open:true,sessionTitle:"示例",contextUsage:null,drift:false,streaming:false,compacting:false,model:null,permissionMode:"ask"}});
  setDraft(target.sessionFile,{text:"未发送"});navigate({screen:"chat",target});render(<Fixture/>);
  const button=await screen.findByRole("button",{name:"Cockpit"});
  expect(urls).toEqual(["/api/apps"]);fireEvent.click(button);
  await screen.findByText("demo@example.test");expect(parseRoute(new URL(location.href))).toEqual({screen:"cockpit"});
  fireEvent.click(screen.getByText("返回当前会话"));
  await waitFor(()=>expect(useNavigationStore.getState().route).toEqual({screen:"chat",target}));
  expect(readDraft(target.sessionFile).text).toBe("未发送");expect(urls.slice(0,2)).toEqual(["/api/apps","/api/apps/cockpit"]);
  expect(urls.filter(url=>url.endsWith("/change"))).toHaveLength(1); // 打开时同步一次额度
});
test("dev container opens the chat screen on the container target",async()=>{
  setup(["container"]);
  navigate({screen:"home"});render(<Fixture/>);
  const button=await screen.findByRole("button",{name:"开发容器"});
  fireEvent.click(button);
  await waitFor(()=>expect(useNavigationStore.getState().route).toEqual({screen:"chat",target:{cwd:"container:pi-mobile-dev",sessionFile:"container:pi-mobile-dev"}}));
  expect(screen.queryByText("应用未启用")).toBeNull();
});

// A failed request must not look like "no apps": the previous list stays and a retry is offered.
test("请求失败时保留上一次结果，并给出重试",async()=>{
  let fail=false, calls=0;
  vi.stubGlobal("fetch",async (url:string)=>{
    if(url!=="/api/apps")throw Error("unexpected request");
    calls++;
    if(fail)throw Error("network down");
    return Response.json({apps:["cockpit","qwen"]});
  });
  useAuthStore.setState({token:"fixture",connection:"online"});
  const {rerender}=render(<Fixture/>);
  await screen.findByRole("button",{name:"Cockpit"});
  // 现在让下一次请求失败：重连触发 effect 重跑
  fail=true;
  // 两次更新之间要给 React 一次渲染，否则批处理会合并、effect 不会重跑
  act(()=>{useAuthStore.setState({connection:"offline"});});
  await Promise.resolve();
  act(()=>{useAuthStore.setState({connection:"online"});});
  await waitFor(()=>expect(screen.getByText("刷新失败 · 重试")).toBeTruthy());
  expect(screen.getByRole("button",{name:"Cockpit"})).toBeTruthy();
  void rerender;
  // 重试成功后失败提示消失
  fail=false;
  fireEvent.click(screen.getByText("刷新失败 · 重试"));
  await waitFor(()=>expect(screen.queryByText("刷新失败 · 重试")).toBeNull());
  expect(calls).toBeGreaterThan(2);
});

test("首次就失败时给出可点的重试，而不是空白",async()=>{
  vi.stubGlobal("fetch",async (url:string)=>{ if(url!=="/api/apps")throw Error("unexpected");throw Error("network down"); });
  useAuthStore.setState({token:"fixture",connection:"online"});
  render(<Fixture/>);
  const retry=await screen.findByText("加载失败 · 重试");
  fireEvent.click(retry);
  expect(retry).toBeTruthy();
});

// 退到后台再回来是应用列表最容易丢的时刻：回前台要重新拉，且不能叠加重复请求。
test("回到前台会重新拉取，连续触发只发一次",async()=>{
  let calls=0, release:(()=>void)|undefined;
  vi.stubGlobal("fetch",async (url:string)=>{
    if(url!=="/api/apps")throw Error("unexpected request");
    calls++;
    // 第二次请求挂住，用来验证并发去重
    if(calls>1)await new Promise<void>(resolve=>{release=resolve;});
    return Response.json({apps:["cockpit","qwen"]});
  });
  useAuthStore.setState({token:"fixture",connection:"online"});
  render(<Fixture/>);
  await screen.findByRole("button",{name:"Cockpit"});
  expect(calls).toBe(1);
  const fire=()=>act(()=>{document.dispatchEvent(new Event("visibilitychange"));});
  fire();
  await waitFor(()=>expect(calls).toBe(2));
  // 第二个还在飞的时候再切两次前台：不应再发
  fire();
  fire();
  await Promise.resolve();
  expect(calls).toBe(2);
  release?.();
});

// 空列表与"还没加载好"必须分得开：前者给重试，后者不占位。
test("还没加载完不占位，加载完为空才给重试",async()=>{
  let resolve:((value:Response)=>void)|undefined;
  vi.stubGlobal("fetch",async (url:string)=>{
    if(url!=="/api/apps")throw Error("unexpected request");
    return new Promise<Response>(done=>{resolve=done;});
  });
  useAuthStore.setState({token:"fixture",connection:"online"});
  const {container}=render(<Fixture/>);
  await waitFor(()=>expect(resolve).toBeTruthy());
  // 请求在飞：不出现应用段
  expect(container.querySelector('[aria-label="应用"]')).toBeNull();
  act(()=>{resolve!(Response.json({apps:[]}));});
  await screen.findByText("没有可用应用 · 重试");
});

// 应用段默认收起、点开才占位，开关状态记在本地；不因为宽屏或刷新而自己铺开。
test("应用段默认收起，展开后全部可见，开关记忆生效",async()=>{
  localStorage.removeItem("pi-sidebar-open:apps");
  setup(["cockpit","qwen"]);
  const first=render(<Fixture/>);
  await screen.findByRole("button",{name:"Cockpit"});
  const toggle=()=>screen.getByRole("button",{name:/^应用$/});
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle());
  expect(toggle().getAttribute("aria-expanded")).toBe("true");
  expect(localStorage.getItem("pi-sidebar-open:apps")).toBe("1");
  expect(screen.getByRole("button",{name:"Cockpit"})).toBeTruthy();
  first.unmount();

  // 重新挂载后从本地记忆恢复，不需要再点一次
  localStorage.setItem("pi-sidebar-open:apps","1");
  render(<Fixture/>);
  await screen.findByRole("button",{name:"Cockpit"});
  expect(screen.getByRole("button",{name:/^应用$/}).getAttribute("aria-expanded")).toBe("true");
});

// 路由层面：tab 必须能直达，否则「工具与 Hook」只能靠手点。
test("来源总览的 tab 参数能直达并被写回地址",()=>{
  expect(parseRoute(new URL("http://x/#/prompts?tab=tools"))).toEqual({screen:"prompts",tab:"tools"});
  expect(parseRoute(new URL("http://x/#/prompts"))).toEqual({screen:"prompts"});
  expect(parseRoute(new URL("http://x/#/tools"))).toEqual({screen:"prompts",tab:"tools"});
});
