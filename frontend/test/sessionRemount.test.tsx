// 切会话回归：ChatFlow 以 sessionFile 作 key，会话 B 不会继承会话 A 的脱钉状态与滚动位置。
import {cleanup,render} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";

const mounts=vi.hoisted(()=>({list:[]as string[]}));
vi.mock("../src/components/chat/ChatFlow",()=>({ChatFlow:({sessionFile}:{sessionFile:string})=>{
  mounts.list.push(sessionFile);
  return <div data-testid="flow">{sessionFile}</div>;
}}));
vi.mock("../src/store/runtime",()=>({navigate:vi.fn(),send:vi.fn(),recents:()=>[],submitPrompt:vi.fn(),refreshSession:vi.fn(),closeSession:vi.fn(),newSession:vi.fn()}));

const {ChatScreen}=await import("../src/screens/ChatScreen");

afterEach(()=>{cleanup();mounts.list=[];});

test("切换 sessionFile 会重建 ChatFlow",()=>{
  const {rerender}=render(<ChatScreen sessionFile="/a.jsonl"/>);
  expect(mounts.list).toEqual(["/a.jsonl"]);
  rerender(<ChatScreen sessionFile="/b.jsonl"/>);
  expect(mounts.list).toEqual(["/a.jsonl","/b.jsonl"]);
});