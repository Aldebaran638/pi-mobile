import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {CustomCard} from "../src/components/chat/ChatCards";
import {TaskModeBar} from "../src/components/chat/TaskModeBar";
import type {TaskBoard} from "../src/domain/taskBoard";
import {send} from "../src/store/runtime";
import {useChatStore,useOverlayStore} from "../src/store/stores";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true)}));

const sessionFile="/job/session.jsonl";
const long=Array.from({length:12},(_,i)=>`P${String(i+1).padStart(2,"0")} [${i<3?"完成":"待办"}] 第 ${i+1} 步`).join("\n");
const board:TaskBoard={revision:"v1",mode:"on",steps:[],project:[],
  run:{state:"running",list:"steps",reason:"自动推进中"}};
const bar=(over:Partial<TaskBoard>={})=><TaskModeBar board={{...board,...over}} sessionFile={sessionFile} open={vi.fn()}/>;

afterEach(()=>{cleanup();vi.clearAllMocks();useChatStore.setState({board:undefined});});

test("new task updates link to the board without duplicating its contents",()=>{
  const {container}=render(<CustomCard item={{id:"c",kind:"custom",customType:"mobile-checklist",text:"任务表已更新，新增 12 项。"}} sessionFile={sessionFile}/>);
  expect(container.textContent).toBe("任务表已更新，新增 12 项。查看任务");
  fireEvent.click(screen.getByRole("button",{name:"查看任务"}));
  expect(useOverlayStore.getState().panelRequest?.panel).toBe("tasks");
});

test.each(["mobile-task-book","proposed-plan"])("historical %s remains accessible but closed",customType=>{
  const {container}=render(<CustomCard item={{id:"old",kind:"custom",customType,text:long}} sessionFile={sessionFile}/>);
  expect(container.querySelector("details")?.open).toBe(false);
  expect(container.querySelector("summary")?.textContent).not.toContain("第 1 步");
});

test("long custom output is folded with a readable label instead of a bare wall of text",()=>{
  render(<CustomCard item={{id:"c1",kind:"custom",customType:"mobile-checklist",text:long}} sessionFile={sessionFile}/>);
  expect(screen.getByText("任务清单 · 3/12 完成 · P04")).toBeTruthy();
  const body=screen.getByText(/第 1 步/);
  expect(body.closest("details")?.hasAttribute("open")).toBe(false);
});

test("auto-continuation prompts are labelled by target, not shown as user input",()=>{
  useChatStore.setState({board:{...board,project:[{id:"P06",text:"验证手机布局",status:"active",group:"测试"}]}});
  render(<CustomCard item={{id:"c2",kind:"custom",customType:"mobile-reminder",
    text:"任务模式 · 当前步骤 · P06。请从已记录的结果继续。"}} sessionFile={sessionFile}/>);
  expect(screen.getByText("继续：验证手机布局").closest("details")?.hasAttribute("open")).toBe(false);
});

test("unknown custom types stay recognisable and short ones stay inline",()=>{
  const {container}=render(<CustomCard item={{id:"c3",kind:"custom",customType:"some-extension",text:"短消息"}} sessionFile={sessionFile}/>);
  expect(screen.getByText("短消息")).toBeTruthy();
  expect(container.querySelector(".custom-msg-label")?.textContent).toBe("扩展消息 · some-extension");
  expect(container.querySelector(".custom-msg .ui-dot")).toBeTruthy();
  cleanup();
  render(<CustomCard item={{id:"c4",kind:"custom",customType:"some-extension",text:"长".repeat(400)}} sessionFile={sessionFile}/>);
  expect(screen.getByText("扩展消息 · some-extension")).toBeTruthy();
});

test("the task-mode bar shows only the remaining count of this run and can be turned off",()=>{
  const boardWithRows={...board,project:[{id:"U1",group:"x",text:"a",status:"pending" as const},{id:"U2",group:"x",text:"b",status:"active" as const},{id:"U3",group:"x",text:"c",status:"done" as const}]};
  render(<TaskModeBar board={boardWithRows} sessionFile={sessionFile} open={vi.fn()}/>);
  expect(screen.getByRole("button",{name:"任务模式 剩余 2"}).textContent).toBe("2");
  expect(screen.queryByText(/自动推进中|已完成/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"关闭任务模式"}));
  expect(send).toHaveBeenCalledWith({type:"task-mode",sessionFile,enabled:false});
  cleanup();
  const off=render(bar({mode:"off"}));
  expect(off.container.textContent).toBe("");
});

test("a finished or paused run keeps the icon, with the count only while counting",()=>{
  const rows={...board,project:[{id:"U1",group:"x",text:"a",status:"pending" as const}]};
  render(bar({...rows,run:{state:"paused",list:"project",reason:"暂停"}}));
  expect(screen.getByRole("button",{name:"任务模式 剩余 1"}).textContent).toBe("1");
  cleanup();
  render(bar({...rows,run:{state:"finished",list:"project",reason:"完成"}}));
  expect(screen.getByRole("button",{name:"任务模式"}).textContent).toBe("");
});

test("an automatic turn links back to the task it is working on",()=>{
  useOverlayStore.setState({panelRequest:undefined});
  const item={kind:"custom" as const,id:"c1",customType:"mobile-reminder",text:"任务模式 · 任务 · U123456。请从已记录的结果继续。",historyId:"h1",timestamp:1};
  render(<CustomCard item={item} sessionFile={sessionFile}/>);
  fireEvent.click(screen.getByRole("button",{name:"查看任务 U123456"}));
  expect(useOverlayStore.getState().panelRequest?.panel).toBe("tasks");
});
