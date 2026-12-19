// 流式回归：每吐一次字 MarkdownView 都会重渲染。自定义 components 必须保持稳定身份，
// 否则 react-markdown 会把代码块整棵重建（动画重播、滚动复位、闪烁）。
import {cleanup,render} from "@testing-library/react";
import {afterEach,expect,test} from "vitest";
import {MarkdownView} from "../src/components/common/MarkdownView";

afterEach(cleanup);

const source=(text:string)=>`前一段\n\n\`\`\`ts\n${text}\n\`\`\`\n`;

test("流式追加只更新文本，不重建代码块节点",()=>{
  const {container,rerender}=render(<MarkdownView source={source("const a = 1;")} sessionFile="/s.jsonl"/>);
  const before=container.querySelector(".codeblock");
  expect(before).toBeTruthy();
  rerender(<MarkdownView source={source("const a = 1;\nconst b = 2;")} sessionFile="/s.jsonl"/>);
  const after=container.querySelector(".codeblock");
  expect(after).toBe(before);
  expect(after?.textContent).toContain("const b = 2;");
});

test("换会话时重建代码块（sessionFile 变了，相对链接要指向新会话）",()=>{
  const {container,rerender}=render(<MarkdownView source={source("x")} sessionFile="/a.jsonl"/>);
  const before=container.querySelector(".codeblock");
  rerender(<MarkdownView source={source("x")} sessionFile="/b.jsonl"/>);
  expect(container.querySelector(".codeblock")).not.toBe(before);
});

test("围栏代码块按语言着色，文本与复制源仍是原文",()=>{
  const {container}=render(<MarkdownView source={source('const a: number = 1; // note')} sessionFile="/s.jsonl"/>);
  const pre=container.querySelector(".codeblock pre")!;
  expect(pre.textContent?.trimEnd()).toBe("const a: number = 1; // note");
  expect(pre.querySelector(".syn-keyword")?.textContent).toBe("const");
  expect(pre.querySelector(".syn-comment")?.textContent).toContain("note");
  expect(container.querySelector(".codeblock-head")?.textContent).toContain("ts");
});
