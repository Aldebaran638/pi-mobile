// 抽屉动效约束：手机端侧栏滑到位时不能丢掉合成层，否则整块回主线程重画，
// 真机上表现为"完全展开前闪一下"。这里直接读样式源，钉住这条实现决定。
import {readFileSync} from "node:fs";
import path from "node:path";
import {expect,test} from "vitest";

const css=readFileSync(path.resolve(process.cwd(),"src/components/layout/layout.css"),"utf8");
const mobile=/@media \(max-width: 1023\.98px\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1]??"";
const rule=(selector:string)=>{
  const start=mobile.indexOf(selector);
  return start<0?"":mobile.slice(start,mobile.indexOf("}",start)+1);
};

test("移动端抽屉滑到位仍保留变换，不落到 transform:none",()=>{
  expect(mobile,`.app-sidebar 的移动端规则块应存在`).not.toBe("");
  const open=rule(".drawer-open .app-sidebar");
  expect(open).toContain("visibility: visible");
  expect(open).toMatch(/transform:\s*translate3d\(0,\s*0,\s*0\)/);
  expect(open).not.toMatch(/transform:\s*none/);
});

test("抽屉位移只走 transform 与 visibility，且减少动效时关闭过渡",()=>{
  expect(rule(".app-sidebar")).toMatch(/transition:\s*transform var\(--dur-drawer\)[^;]*,\s*visibility var\(--dur-drawer\)/);
  expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^}]*\.app-sidebar[^;]*transition: none/);
});

test("浮层面板停在零位移的 3D 变换上：底座写一次，业务 CSS 不重复",()=>{
  const overlays=readFileSync(path.resolve(process.cwd(),"src/components/overlays/overlays.css"),"utf8");
  const base=/\.term-panel\s*\{([^}]*)\}/.exec(overlays)?.[1]??"";
  expect(base).not.toBe("");
  expect(base).toMatch(/transform:\s*translate3d\(0,\s*0,\s*0\)/);
  expect(base).not.toMatch(/transform:\s*none/);
  // 任务面板不再自己写 transform：合成层归底座，换别的面板也不用再补一遍。
  const tasks=readFileSync(path.resolve(process.cwd(),"src/components/tasks/tasks.css"),"utf8");
  const panel=/\.task-panel\s*\{([^}]*)\}/.exec(tasks)?.[1]??"";
  expect(panel).not.toBe("");
  expect(panel).not.toMatch(/transform:/);
});
