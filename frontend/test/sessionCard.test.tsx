// 会话卡回归：运行中圆点、中断标记、标题回退都来自 wire 行字段。
// 取代旧 web/ 的 session-card-test（那套驱动的是 app.js 的会话列表）。
import {cleanup,render,screen,waitFor} from "@testing-library/react";
import {useNavigationStore} from "../src/store/stores";
import {afterEach,describe,expect,test,vi} from "vitest";
import type {SessionRow} from "../src/domain/protocol";

const mocks=vi.hoisted(()=>({sessions:vi.fn(),navigate:vi.fn()}));
vi.mock("../src/store/runtime",()=>({
  api:{sessions:mocks.sessions},
  navigate:mocks.navigate,
  newSession:vi.fn(),
  recents:()=>[],
  authenticate:vi.fn(),
}));

const {SessionList}=await import("../src/components/navigation/SessionList");

afterEach(()=>{cleanup();vi.clearAllMocks();});

const row=(patch:Partial<SessionRow>&{path:string}):SessionRow=>({
  id:patch.path,
  cwd:"/repo",
  created:"2026-01-01T00:00:00.000Z",
  modified:"2026-01-02T00:00:00.000Z",
  messageCount:7,
  firstMessage:"第一条消息",
  allMessagesText:"",
  open:false,
  running:false,
  interrupted:false,
  ...patch,
});

describe("会话卡",()=>{
  test("运行中的会话显示生成指示灯，中断的显示标记",async()=>{
    mocks.sessions.mockResolvedValue({sessions:[
      row({path:"/repo/a.jsonl",name:"修复登录",running:true,messageCount:7}),
      row({path:"/repo/b.jsonl",firstMessage:"  多行\n  第一条 ",interrupted:true,messageCount:3}),
    ]});
    render(<SessionList cwd="/repo"/>);
    expect(await screen.findByText("修复登录")).toBeTruthy();
    expect(screen.getByLabelText("正在运行")).toBeTruthy();
    expect(screen.getByLabelText("异常中断")).toBeTruthy();
    expect(screen.getByText(/7 条消息/)).toBeTruthy();
  });
  test("没有 name 时用首条消息压成一行，空会话显示占位",async()=>{
    mocks.sessions.mockResolvedValue({sessions:[
      row({path:"/repo/c.jsonl",firstMessage:"  多行\n  第一条 "}),
      row({path:"/repo/d.jsonl",firstMessage:"",messageCount:0}),
    ]});
    const {container}=render(<SessionList cwd="/repo"/>);
    await screen.findByText("多行 第一条");
    const titles=[...container.querySelectorAll(".session-row strong")].map(node=>node.textContent);
    expect(titles).toEqual(["多行 第一条","新会话"]);
  });
  test("点会话卡跳到该会话",async()=>{
    mocks.sessions.mockResolvedValue({sessions:[row({path:"/repo/e.jsonl",name:"可点"})]});
    render(<SessionList cwd="/repo"/>);
    (await screen.findByText("可点")).closest("button")?.click();
    expect(mocks.navigate).toHaveBeenCalledWith({screen:"chat",target:{cwd:"/repo",sessionFile:"/repo/e.jsonl"}});
  });
  test("同目录切换会话：recentRevision 变化不重拉当前目录，listRevision 才重拉",async()=>{
    mocks.sessions.mockResolvedValue({sessions:[row({path:"/repo/a.jsonl",name:"甲"}),row({path:"/repo/b.jsonl",name:"乙"})]});
    render(<SessionList cwd="/repo"/>);
    await screen.findByText("甲");
    const loads=mocks.sessions.mock.calls.length;
    useNavigationStore.setState(s=>({recentRevision:s.recentRevision+1}));
    await Promise.resolve();
    expect(mocks.sessions.mock.calls.length).toBe(loads);
    useNavigationStore.setState(s=>({listRevision:s.listRevision+1}));
    await waitFor(()=>expect(mocks.sessions.mock.calls.length).toBe(loads+1));
  });

  test("加载态不占位：加载前后是同一个零高槽位，列表不会上弹",async()=>{
    let resolve:((value:{sessions:SessionRow[]})=>void)|undefined;
    mocks.sessions.mockImplementation(()=>new Promise(r=>{resolve=r;}));
    const {container}=render(<SessionList cwd="/repo"/>);
    const slot=container.querySelector(".status-slot")!;
    expect(slot).not.toBeNull();
    // 加载中：挂 is-busy（绝对定位的 2px 细条），读屏仍能读到文字。
    expect(slot.classList.contains("is-busy")).toBe(true);
    expect(slot.textContent).toContain("正在加载");
    resolve!({sessions:[row({path:"/repo/f.jsonl",name:"好了"})]});
    await waitFor(()=>expect(screen.getByText("好了")).toBeTruthy());
    // 加载结束：同一个节点、只去掉 is-busy，不卸载也不重建，高度始终为 0。
    expect(container.querySelector(".status-slot")).toBe(slot);
    expect(slot.classList.contains("is-busy")).toBe(false);
    expect(slot.textContent).toBe("");
  });
});