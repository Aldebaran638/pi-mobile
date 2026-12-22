// 侧栏三段：别名优先显示、可切完整路径、最近会话跨目录取最近 5 条。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";
import type {SessionRow} from "../src/domain/protocol";

const sent:unknown[]=[];
const rows:SessionRow[]=Array.from({length:8},(_,i)=>({
  path:`/s/${i}.jsonl`,id:`id${i}`,cwd:i<4?"/repo/alpha":"/repo/beta",name:`会话${i}`,created:"2026-01-01T00:00:00Z",
  modified:`2026-01-0${8-i}T00:00:00Z`,messageCount:i,firstMessage:`内容${i}`,allMessagesText:"",open:false,running:false,interrupted:false,
}));
let sessionsImpl:()=>Promise<{sessions:SessionRow[]}> = async()=>({sessions:rows});
vi.mock("../src/store/runtime",()=>({
  api:{sessions:()=>sessionsImpl(),fileUrl:()=>""},
  navigate:(route:unknown)=>sent.push({type:"navigate",route}),
  recents:()=>["/repo/alpha","/repo/beta/long-name"],
  send:(message:unknown)=>{sent.push(message);return true;},
}));

const {dirLabel,RecentDirs,RecentSessions,SidebarLists}=await import("../src/components/navigation/SidebarLists");
const {applyRemoteAliases}=await import("../src/store/aliases");

beforeEach(()=>{
  sent.length=0;
  applyRemoteAliases({});
  sessionsImpl=async()=>({sessions:rows});
  try{localStorage.clear();}catch{/* 忽略 */}
});
afterEach(cleanup);

describe("dirLabel", () => {
  test("默认别名优先，没有别名用末段；选了完整路径就显示真路径", () => {
    expect(dirLabel("/repo/alpha",{"/repo/alpha":"工作目录"},false)).toBe("工作目录");
    expect(dirLabel("/repo/alpha",{},false)).toBe("alpha");
    expect(dirLabel("/repo/alpha",{} ,true)).toBe("/repo/alpha");
    expect(dirLabel("/repo/alpha",{"/repo/alpha":"工作目录"},true)).toBe("/repo/alpha");
  });
});

describe("活跃目录", () => {
  test("没别名时显示末段，切「完整路径」后显示全路径", () => {
    const {container}=render(<RecentDirs/>);
    expect(container.textContent).toContain("alpha");
    expect(container.textContent).not.toContain("/repo/alpha");
    fireEvent.click(container.querySelectorAll(".sidebar-seg button")[1]!);
    expect(container.textContent).toContain("/repo/alpha");
  });

  test("给目录起别名后立刻显示别名，并回写到服务端", () => {
    const {container}=render(<RecentDirs/>);
    fireEvent.click(container.querySelector('[aria-label="给 alpha 起别名"]')!);
    const input=container.querySelector<HTMLInputElement>(".dir-alias-input")!;
    fireEvent.change(input,{target:{value:"阿尔法"}});
    fireEvent.submit(input.closest("form")!);
    expect(container.textContent).toContain("阿尔法");
    expect(sent.at(-1)).toEqual({type:"aliases-set",cwd:"/repo/alpha",alias:"阿尔法"});
  });

  test("清空别名等于删除", () => {
    applyRemoteAliases({"/repo/alpha":"阿尔法"});
    const {container}=render(<RecentDirs/>);
    expect(container.textContent).toContain("阿尔法");
    fireEvent.click(container.querySelector('[aria-label="给 阿尔法 起别名"]')!);
    fireEvent.change(container.querySelector(".dir-alias-input")!,{target:{value:""}});
    fireEvent.submit(container.querySelector(".dir-alias-input")!.closest("form")!);
    expect(sent.at(-1)).toEqual({type:"aliases-set",cwd:"/repo/alpha",alias:""});
    expect(container.textContent).toContain("alpha");
  });
});

describe("最近会话", () => {
  test("跨目录按修改时间取最近 5 条，并带上所在目录", async () => {
    const {container}=render(<RecentSessions/>);
    await waitFor(()=>expect(container.querySelectorAll(".session-row")).toHaveLength(5));
    const paths=[...container.querySelectorAll(".session-row")].map(row=>row.getAttribute("data-path"));
    expect(paths).toEqual(["/s/0.jsonl","/s/1.jsonl","/s/2.jsonl","/s/3.jsonl","/s/4.jsonl"]);
    expect(container.textContent).toContain("/repo/beta");
  });

  test("点行跳到对应会话", async () => {
    const {container}=render(<RecentSessions/>);
    await waitFor(()=>expect(container.querySelector(".session-row")).not.toBeNull());
    fireEvent.click(container.querySelector(".session-row")!);
    expect(sent.at(-1)).toEqual({type:"navigate",route:{screen:"chat",target:{cwd:"/repo/alpha",sessionFile:"/s/0.jsonl"}}});
  });
});

describe("最近会话的异常态", () => {
  test("拉取失败时显示失败原因和重试按钮，而不是空白", async () => {
    sessionsImpl=async()=>{throw new Error("网络断了");};
    const {container}=render(<RecentSessions/>);
    await waitFor(()=>expect(container.querySelector(".sidebar-error")).not.toBeNull());
    expect(container.querySelector(".sidebar-error")?.textContent).toContain("网络断了");
    expect(container.querySelector(".sidebar-error button")?.textContent).toBe("重试");
  });

  test("点重试会重新请求", async () => {
    let calls=0;
    sessionsImpl=async()=>{calls+=1;if(calls===1)throw new Error("第一次失败");return {sessions:rows};};
    const {container}=render(<RecentSessions/>);
    await waitFor(()=>expect(container.querySelector(".sidebar-error")).not.toBeNull());
    fireEvent.click(container.querySelector(".sidebar-error button")!);
    await waitFor(()=>expect(container.querySelectorAll(".session-row")).toHaveLength(5));
    expect(container.querySelector(".sidebar-error")).toBeNull();
  });
});

describe("侧栏顺序", () => {
  test("最近会话排在最上面，其次活跃目录，最后当前目录", async () => {
    const {container}=render(<SidebarLists cwd="/repo/alpha"/>);
    await waitFor(()=>expect(container.querySelectorAll(".sidebar-section").length).toBe(3));
    expect([...container.querySelectorAll(".sidebar-section-toggle span")].map(el=>el.textContent))
      .toEqual(["最近会话","活跃目录","当前目录 · alpha"]);
  });
});

describe("板块折叠", () => {
  test("没有缓存时展开最近会话与活跃目录，当前目录收起", () => {
    const {container}=render(<SidebarLists cwd="/repo/alpha"/>);
    // 打开抽屉第一眼要看到目录，所以 dirs 也默认展开；当前目录的会话仍收着。
    expect([...container.querySelectorAll(".sidebar-section")].map(section=>section.classList.contains("open")))
      .toEqual([true,true,false]);
  });

  test("点标题折叠，正文收成 0fr，再点恢复", () => {
    const {container}=render(<SidebarLists cwd="/repo/alpha"/>);
    const section=container.querySelectorAll(".sidebar-section")[0]!;
    const toggle=section.querySelector<HTMLButtonElement>(".sidebar-section-toggle")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(section.classList.contains("open")).toBe(false);
    fireEvent.click(toggle);
    expect(section.classList.contains("open")).toBe(true);
  });

  test("折叠状态按 key 记住，重开侧栏仍然折叠", () => {
    const first=render(<SidebarLists cwd="/repo/alpha"/>);
    fireEvent.click(first.container.querySelectorAll(".sidebar-section-toggle")[0]!);
    cleanup();
    const second=render(<SidebarLists cwd="/repo/alpha"/>);
    const toggle=second.container.querySelectorAll<HTMLButtonElement>(".sidebar-section-toggle")[0]!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  test("活跃目录默认展开，右侧的显示方式开关仍可点", () => {
    const {container}=render(<SidebarLists cwd="/repo/alpha"/>);
    const section=container.querySelectorAll(".sidebar-section")[1]!;
    expect(section.classList.contains("open")).toBe(true);
    expect(section.querySelector(".sidebar-seg button")).not.toBeNull();
    const full=section.querySelectorAll<HTMLButtonElement>(".sidebar-seg button")[1]!;
    fireEvent.click(full);
    expect(full.getAttribute("aria-pressed")).toBe("true");
  });
});
