// 折叠卡片回归：收起必须是"先收上去再摘 open"，否则正文瞬间消失，和展开时的高度过渡对不上。
import {act,cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {Disclosure} from "../src/components/common/Disclosure";

beforeEach(()=>vi.useFakeTimers());
afterEach(()=>{cleanup();vi.useRealTimers();});

const view=(onOpenChange?:(open:boolean)=>void)=>
  <Disclosure className="tool-exec" defaultOpen summary="读文件" onOpenChange={onOpenChange}><p>正文</p></Disclosure>;

test("收起时正文先跟着动画收上去，再摘掉 open",()=>{
  const changes:boolean[]=[];
  const {container}=render(view(open=>changes.push(open)));
  const details=container.querySelector("details")!;
  expect(details.open).toBe(true);
  fireEvent.click(details.querySelector("summary")!);
  expect(details.hasAttribute("data-collapsed")).toBe(true);
  expect(details.open).toBe(true);          // 动画期间正文仍在 DOM 里
  expect(container.textContent).toContain("正文");
  act(()=>{vi.advanceTimersByTime(300);});
  expect(details.open).toBe(false);
  expect(changes).toEqual([false]);
});

test("收起到一半又点会留在展开态，并把展开状态补报回去",()=>{
  const changes:boolean[]=[];
  const {container}=render(view(open=>changes.push(open)));
  const details=container.querySelector("details")!;
  const summary=details.querySelector("summary")!;
  fireEvent.click(summary);
  expect(details.hasAttribute("data-collapsed")).toBe(true);
  fireEvent.click(summary);
  expect(details.hasAttribute("data-collapsed")).toBe(false);
  act(()=>{vi.advanceTimersByTime(300);});
  expect(details.open).toBe(true);
  expect(changes).toEqual([false,true]);   // 撤销要补一次 true，否则记忆里记成关了
});

test("展开先从 0fr 起步，下一帧再过渡到 1fr",()=>{
  const changes:boolean[]=[];
  const {container}=render(<Disclosure className="tool-exec" summary="读文件" onOpenChange={open=>changes.push(open)}><p>正文</p></Disclosure>);
  const details=container.querySelector("details")!;
  expect(details.open).toBe(false);
  fireEvent.click(details.querySelector("summary")!);
  expect(details.open).toBe(true);
  expect(details.hasAttribute("data-collapsed")).toBe(true);   // 首帧高度为 0
  act(()=>{vi.advanceTimersByTime(32);});
  expect(details.hasAttribute("data-collapsed")).toBe(false);   // 之后展开
  expect(changes).toEqual([true]);
});

test("点正文不会误触发开合",()=>{
  const {container}=render(view());
  const details=container.querySelector("details")!;
  fireEvent.click(container.querySelector("p")!);
  expect(details.open).toBe(true);
  expect(details.hasAttribute("data-collapsed")).toBe(false);
});

test("展开途中再点会直接收起，不会卡在展开态",()=>{
  const {container}=render(<Disclosure className="tool-exec" summary="读文件"><p>正文</p></Disclosure>);
  const details=container.querySelector("details")!;
  const summary=details.querySelector("summary")!;
  fireEvent.click(summary);          // 开始展开
  expect(details.open).toBe(true);
  fireEvent.click(summary);          // 展开动画还没结束就再点
  expect(details.hasAttribute("data-collapsed")).toBe(true);
  act(()=>{vi.advanceTimersByTime(300);});
  expect(details.open).toBe(false);
});
