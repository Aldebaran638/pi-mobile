// 会话行状态的三个运行态与待处理计数：状态翻转只改这一行，不重新拉列表、不换节点。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";
import type {SessionRow} from "../src/domain/protocol";

const sent:unknown[]=[];
const rows:SessionRow[]=Array.from({length:3},(_,i)=>({
  path:`/s/${i}.jsonl`,id:`id${i}`,cwd:"/repo",name:`会话${i}`,created:"2026-01-01T00:00:00Z",
  modified:`2026-01-0${8-i}T00:00:00Z`,messageCount:i,firstMessage:`内容${i}`,allMessagesText:"",open:false,running:false,interrupted:false,
}));
let sessionsImpl=async()=>({sessions:rows});
const calls=vi.fn(()=>({sessions:sessionsImpl}));
vi.mock("../src/store/runtime",()=>({
  api:{sessions:()=>calls().sessions(),fileUrl:()=>""},
  navigate:(route:unknown)=>sent.push({type:"navigate",route}),
  recents:()=>[],
  send:(message:unknown)=>{sent.push(message);return true;},
}));

const {SessionMarks}=await import("../src/components/chat/SessionMarks");
const {RecentSessions}=await import("../src/components/navigation/SidebarLists");
const {receive}=await import("../src/store/receive");
const {useNavigationStore}=await import("../src/store/stores");

beforeEach(()=>{
  sent.length=0;
  calls.mockClear();
  sessionsImpl=async()=>({sessions:rows});
  useNavigationStore.setState({statuses:{},listRevision:0});
  try{localStorage.clear();}catch{/* 忽略 */}
});
afterEach(cleanup);

describe("会话行标记",()=>{
  test("三种运行态只用色点表达（不重复文字标签），无障碍标签仍在",()=>{
    const {container}=render(<>
      <SessionMarks phase="running"/>
      <SessionMarks phase="ended"/>
      <SessionMarks phase="interrupted"/>
    </>);
    expect(container.querySelector(".row-phase")).toBeNull();
    expect([...container.querySelectorAll(".ui-dot")].map(node=>node.getAttribute("aria-label"))).toEqual(["正在运行","已结束","异常中断"]);
    const dots=[...container.querySelectorAll(".ui-dot")];
    expect(dots[0]?.className).toContain("ui-tone-ok");
    expect(dots[1]?.className).toContain("ui-tone-muted");
    expect(dots[2]?.className).toContain("ui-tone-err");
  });

  test("待处理计数把问答、审批、排队、阻塞相加，超过 99 显示 99+",()=>{
    const {container}=render(<SessionMarks phase="running" pending={{questions:2,dialogs:1,queue:0,blocked:1}}/>);
    expect(container.querySelector(".row-pending")?.textContent).toBe("4");
    expect(container.querySelector(".row-pending")?.getAttribute("aria-label")).toBe("待处理 4 项");
    const many=render(<SessionMarks phase="running" pending={{questions:99,dialogs:9,queue:0,blocked:0}}/>);
    expect(many.container.querySelector(".row-pending")?.textContent).toBe("99+");
  });

  test("没有待处理时不渲染徽标，行里仍保留状态色点",()=>{
    const {container}=render(<SessionMarks phase="ended"/>);
    expect(container.querySelector(".row-pending")).toBeNull();
    expect(container.querySelector(".ui-dot")?.getAttribute("aria-label")).toBe("已结束");
  });
});

describe("实时状态只改这一行",()=>{
  test("收到 session_status 不增加 listRevision，列表内容不重新加载",async()=>{
    const {container}=render(<RecentSessions/>);
    await waitFor(()=>expect(container.querySelectorAll(".session-row")).toHaveLength(3));
    const loads=calls.mock.calls.length;
    const row=container.querySelector('.session-row[data-path="/s/0.jsonl"]');
    receive({type:"session_status",sessionFile:"/s/0.jsonl",running:true,phase:"running",pending:{questions:1,dialogs:0,queue:0,blocked:0}});
    await waitFor(()=>expect(row?.querySelector(".ui-dot")?.getAttribute("aria-label")).toBe("正在运行"));
    const badge=row?.parentElement?.querySelector('.pending-toggle');
    expect(badge?.textContent).toBe('1');
    fireEvent.click(badge!);
    expect(row?.parentElement?.textContent).toContain('待回答 1');
    const current=useNavigationStore.getState().statuses;
    receive({type:'session_status',sessionFile:'/s/0.jsonl',running:true,phase:'running',pending:{questions:1,dialogs:0,queue:0,blocked:0}});
    expect(useNavigationStore.getState().statuses).toBe(current);
    expect(useNavigationStore.getState().listRevision).toBe(0);
    expect(calls.mock.calls.length).toBe(loads);
    // 同一行节点没有因为状态变化被卸载重建。
    expect(container.querySelector('.session-row[data-path="/s/0.jsonl"]')).toBe(row);
  });

  test("状态回到已结束并清空待办时只改色点，不留旧徽标",async()=>{
    const {container}=render(<RecentSessions/>);
    await waitFor(()=>expect(container.querySelectorAll(".session-row")).toHaveLength(3));
    const phase=()=>container.querySelector('.session-row[data-path="/s/1.jsonl"] .ui-dot')?.getAttribute("aria-label");
    receive({type:"session_status",sessionFile:"/s/1.jsonl",running:true,phase:"running",pending:{questions:2,dialogs:0,queue:0,blocked:0}});
    await waitFor(()=>expect(phase()).toBe("正在运行"));
    receive({type:"session_status",sessionFile:"/s/1.jsonl",running:false,phase:"ended"});
    await waitFor(()=>expect(phase()).toBe("已结束"));
    expect(container.querySelector('.pending-toggle')).toBeNull();
  });
});