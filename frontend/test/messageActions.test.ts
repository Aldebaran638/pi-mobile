// 助手回复操作条：正文不足一行时，复制 / 重试 / 详情也要落在正文下一行，不能挤在右侧。
import {readFileSync} from "node:fs";
import path from "node:path";
import {expect,test} from "vitest";

const css=readFileSync(path.resolve(process.cwd(),"src/components/chat/chat.css"),"utf8");

test("assistant-bubble 的 msg-tools 独占一行",()=>{
  const rule=/\.assistant-bubble\s+\.msg-tools\s*\{([^}]*)\}/.exec(css)?.[1]??"";
  expect(rule).not.toBe("");
  expect(rule).toMatch(/flex-basis:\s*100%/);
});
