// 侧栏宽度：默认值、键盘/拖动调节、边界、持久化与窄屏上限。
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, test} from "vitest";
import {useSidebarWidth} from "../src/components/navigation/useSidebarWidth";
import {AppShell} from "../src/components/layout/AppShell";

const initialWidth = window.innerWidth;
function Harness(){
  const sidebarResize = useSidebarWidth();
  return <AppShell sidebar={<div>导航</div>} sidebarResize={sidebarResize}><div>正文</div></AppShell>;
}
function shellOf(container: HTMLElement){
  return container.querySelector(".app-shell") as HTMLElement;
}
function setViewport(width: number){
  Object.defineProperty(window, "innerWidth", {value: width, writable: true, configurable: true});
  act(() => { window.dispatchEvent(new Event("resize")); });
}
afterEach(() => {
  cleanup();
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", {value: initialWidth, writable: true, configurable: true});
});

test("默认 280px，拖动后改变并记住", () => {
  const {container} = render(<Harness/>);
  const shell = shellOf(container);
  const handle = screen.getByRole("separator", {name: "调整侧栏宽度"});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("280px");
  expect(handle.getAttribute("aria-valuemin")).toBe("200");
  expect(handle.getAttribute("aria-valuemax")).toBe("560");
  expect(handle.getAttribute("aria-valuenow")).toBe("280");

  fireEvent.pointerDown(handle, {pointerId: 7, pointerType: "mouse", button: 0, clientX: 280});
  expect(shell.classList.contains("resizing")).toBe(true);
  fireEvent.pointerMove(handle, {pointerId: 7, clientX: 380});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("380px");
  fireEvent.pointerUp(handle, {pointerId: 7, clientX: 380});
  expect(shell.classList.contains("resizing")).toBe(false);
  expect(localStorage.getItem("pi-sidebar-width")).toBe("380");
  cleanup();

  const again = render(<Harness/>);
  expect(shellOf(again.container).style.getPropertyValue("--sidebar-width")).toBe("380px");
});

test("拖动限制在 200–560px 内", () => {
  const {container} = render(<Harness/>);
  const shell = shellOf(container);
  const handle = screen.getByRole("separator", {name: "调整侧栏宽度"});
  fireEvent.pointerDown(handle, {pointerId: 1, pointerType: "mouse", button: 0, clientX: 280});
  fireEvent.pointerMove(handle, {pointerId: 1, clientX: 2000});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("560px");
  fireEvent.pointerMove(handle, {pointerId: 1, clientX: -2000});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("200px");
  fireEvent.pointerUp(handle, {pointerId: 1, clientX: -2000});
  expect(localStorage.getItem("pi-sidebar-width")).toBe("200");
});

test("方向键、Home、End 可调并保存", () => {
  const {container} = render(<Harness/>);
  const shell = shellOf(container);
  const handle = screen.getByRole("separator", {name: "调整侧栏宽度"});
  fireEvent.keyDown(handle, {key: "ArrowRight"});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("296px");
  expect(localStorage.getItem("pi-sidebar-width")).toBe("296");
  fireEvent.keyDown(handle, {key: "Home"});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("200px");
  fireEvent.keyDown(handle, {key: "End"});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("560px");
});

test("窄屏抽屉不会超过可用宽度的 86%，回到桌面仍恢复原宽度", () => {
  localStorage.setItem("pi-sidebar-width", "500");
  const {container} = render(<Harness/>);
  const shell = shellOf(container);
  const handle = screen.getByRole("separator", {name: "调整侧栏宽度"});
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("500px");
  setViewport(390);
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("335px");
  expect(handle.getAttribute("aria-valuemax")).toBe("335");
  expect(handle.getAttribute("aria-valuenow")).toBe("335");
  setViewport(1280);
  expect(shell.style.getPropertyValue("--sidebar-width")).toBe("500px");
  expect(handle.getAttribute("aria-valuemax")).toBe("560");
});
