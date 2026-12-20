// 聊天里交付的应用：消息里是卡片，点开才换票进沙箱，刷新后仍能打开（标记来自消息本身）。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {ChatAppCard,appMarkers} from "../src/components/chat/ChatAppCard";

const {tickets}=vi.hoisted(()=>({tickets:[] as string[]}));
vi.mock("../src/store/runtime",()=>({api:{openChatApp:async(sessionFile:string,appId:string)=>{tickets.push(`${sessionFile}|${appId}`);return {ticket:"once"};}}}));
afterEach(()=>{cleanup();tickets.length=0;});

test("只认合法的应用标记",()=>{
  const text="已保存应用 landing（2KB，哈希 abc123）：/w/.pi/apps/landing/app.html\n<app name=\"landing\" hash=\"abc123\" />";
  expect(appMarkers(text)).toEqual([{name:"landing",hash:"abc123"}]);
  expect(appMarkers("普通输出，没有应用")).toEqual([]);
});

test("卡片只有名字与短哈希，点开在沙箱里跑",async()=>{
  const {container}=render(<ChatAppCard name="landing" hash="abc123def456" sessionFile="/s.jsonl"/>);
  expect(screen.getByText("landing")).toBeTruthy();
  expect(screen.getByText("abc123de")).toBeTruthy();
  fireEvent.click(container.querySelector(".chat-app-open")!);
  await waitFor(()=>expect(tickets).toEqual(["/s.jsonl|landing"]));
  const frame=await screen.findByTitle("landing");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("src")).toContain("ticket=once");
  fireEvent.click(screen.getByLabelText("关闭应用"));
  expect(screen.queryByTitle("landing")).toBeNull();
});

test("工具结果里的应用标记渲染成卡片，不再是裸标记",async()=>{
  const {ToolCard}=await import("../src/components/chat/ToolCard");
  const tool={id:"t1",kind:"tool",toolCallId:"c1",name:"tool_use",status:"ok",output:"已保存应用 landing（2KB）\n<app name=\"landing\" hash=\"abc123\" />",animate:false};
  const {container}=render(<ToolCard tool={tool as never} sessionFile="/s.jsonl"/>);
  expect(container.querySelector(".chat-app-card")).toBeTruthy();
  // 输出区仍保留原文，标记本身不当作资产展示
  expect(container.textContent).toContain("已保存应用 landing");
});
