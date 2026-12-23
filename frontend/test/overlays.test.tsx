// 通用浮窗壳的行为契约：关闭规矩、退场标记与结构。这里只测壳，不带任何业务。
import {cleanup, fireEvent, render, screen, act} from "@testing-library/react";
import {afterEach, expect, test, vi} from "vitest";
import {Popover} from "../src/components/overlays/Popover";
import {PullUpTray} from "../src/components/overlays/PullUpTray";
import {ModalSheet} from "../src/components/overlays/ModalSheet";
import {InlineBannerSheet} from "../src/components/overlays/InlineBannerSheet";
import {Lightbox} from "../src/components/overlays/Lightbox";
import {Toast} from "../src/components/overlays/Toast";
import {ChoiceSheet} from "../src/components/overlays/ChoiceSheet";
import {DateSheet} from "../src/components/overlays/DateSheet";

afterEach(()=>cleanup());

test("Popover：点外部空白关闭，点面板内部不关",()=>{
  const onClose=vi.fn();
  render(<><Popover open onClose={onClose} label="菜单"><button>项目</button></Popover><div data-testid="outside"/></>);
  fireEvent.pointerDown(screen.getByText("项目"));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByTestId("outside"));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("Popover：触发按钮自己被放过，否则会先关再被按钮打开",()=>{
  const onClose=vi.fn();
  render(<><button data-menu-anchor>触发</button><Popover open onClose={onClose} label="菜单"><span>项目</span></Popover></>);
  fireEvent.pointerDown(screen.getByText("触发"));
  expect(onClose).not.toHaveBeenCalled();
});

test("Popover：Esc 关闭，但子层已处理时不重复关",()=>{
  const onClose=vi.fn();
  render(<Popover open onClose={onClose} label="菜单"><span>项目</span></Popover>);
  fireEvent.keyDown(document,{key:"Escape"});
  expect(onClose).toHaveBeenCalledTimes(1);
  const handled=new KeyboardEvent("keydown",{key:"Escape",cancelable:true});
  handled.preventDefault();
  document.dispatchEvent(handled);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("Popover：open 为假时不渲染",()=>{
  const {container}=render(<Popover open={false} onClose={()=>{}} label="菜单"><span>项目</span></Popover>);
  expect(container.querySelector(".menu-pop")).toBeNull();
});

test("Popover：open 变 false 先挂 closing 退场，到点再卸载",()=>{
  vi.useFakeTimers();
  try {
    const {container,rerender}=render(<Popover open onClose={()=>{}} label="菜单"><span>项目</span></Popover>);
    rerender(<Popover open={false} onClose={()=>{}} label="菜单"><span>项目</span></Popover>);
    expect(container.querySelector(".menu-pop")?.classList.contains("closing")).toBe(true);
    act(()=>{vi.advanceTimersByTime(210);});
    expect(container.querySelector(".menu-pop")).toBeNull();
  } finally { vi.useRealTimers(); }
});

test("PullUpTray：托盘外壳承载滚动，closing 时挂退场类",()=>{
  const {container, rerender}=render(<PullUpTray label="模型目录"><div className="pop-body">一</div></PullUpTray>);
  const tray=container.querySelector(".pull-tray")!;
  expect(tray.getAttribute("role")).toBe("dialog");
  expect(tray.querySelector(".tray-body .pop-body")).not.toBeNull();
  rerender(<PullUpTray label="模型目录" closing><div className="pop-body">一</div></PullUpTray>);
  expect(container.querySelector(".pull-tray")?.classList.contains("closing")).toBe(true);
});

test("ModalSheet：点遮罩关闭、点面板内部不关、Esc 关闭",()=>{
  const onClose=vi.fn();
  const {container}=render(<ModalSheet open onClose={onClose} label="面板"><p>内容</p></ModalSheet>);
  const overlay=container.querySelector(".overlay")!;
  fireEvent.click(container.querySelector(".term-panel")!);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(overlay);
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document,{key:"Escape"});
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(container.querySelector(".term-panel")?.getAttribute("role")).toBe("dialog");
});

test("ModalSheet：Esc 只关弹窗，不穿透到底层监听的停止生成",()=>{
  const onClose=vi.fn();
  const underlying=vi.fn();
  render(<ModalSheet open onClose={onClose} label="面板"><p>内容</p></ModalSheet>);
  document.addEventListener("keydown",underlying);
  fireEvent.keyDown(document,{key:"Escape"});
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(underlying).not.toHaveBeenCalled();
  document.removeEventListener("keydown",underlying);
});

test("InlineBannerSheet：没有遮罩，退场只挂类",()=>{
  const {container}=render(<InlineBannerSheet closing label="交互问题"><p>问题</p></InlineBannerSheet>);
  expect(container.querySelector(".overlay")).toBeNull();
  const sheet=container.querySelector(".pending-dialog")!;
  expect(sheet.classList.contains("closing")).toBe(true);
  expect(sheet.getAttribute("role")).toBe("dialog");
});

test("Lightbox：操作区插槽与 Esc 关闭",()=>{
  const onClose=vi.fn();
  const {container}=render(<Lightbox label="图片预览" onClose={onClose} actions={<button>保存</button>}><img alt="图" src="/x.png"/></Lightbox>);
  expect(container.querySelector(".lightbox-actions button")).not.toBeNull();
  fireEvent.keyDown(document,{key:"Escape"});
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("Toast：状态提示且默认不吃事件",()=>{
  const {container}=render(<Toast>已复制</Toast>);
  expect(container.querySelector(".toast")?.getAttribute("role")).toBe("status");
});

test("ModalSheet：Esc 只关最上面那层，不连带关掉背后的面板",()=>{
  const outer=vi.fn();
  const inner=vi.fn();
  render(<ModalSheet open onClose={outer} label="任务面板"><ModalSheet open onClose={inner} label="依赖选择"><p>内层</p></ModalSheet></ModalSheet>);
  fireEvent.keyDown(document,{key:"Escape"});
  expect(inner).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});

test("ChoiceSheet / DateSheet：选中后先挂退场类，到点才通知调用方卸载",()=>{
  vi.useFakeTimers();
  const picked=vi.fn();
  const closed=vi.fn();
  const choice=render(<ChoiceSheet title="服务商" value="" options={[{value:"a",label:"A"}]} onPick={picked} onClose={closed}/>);
  fireEvent.click(choice.getByText("A"));
  expect(picked).toHaveBeenCalledWith("a");
  // 退场交给底座：closing 先挂上，卸载留给调用方在动画结束后做。
  expect(choice.container.querySelector(".overlay")?.classList.contains("closing")).toBe(true);
  expect(choice.container.querySelector(".term-panel")?.classList.contains("closing")).toBe(true);
  expect(closed).not.toHaveBeenCalled();
  act(()=>{vi.advanceTimersByTime(260);});
  expect(closed).toHaveBeenCalledTimes(1);
  choice.unmount();
  const pickedDay=vi.fn();
  const closedDay=vi.fn();
  const date=render(<DateSheet title="开始日期" value="2026-12-15" onPick={pickedDay} onClose={closedDay}/>);
  fireEvent.click(date.getByRole("button",{name:"2026-12-15"}));
  expect(pickedDay).toHaveBeenCalledWith("2026-12-15");
  expect(date.container.querySelector(".overlay")?.classList.contains("closing")).toBe(true);
  act(()=>{vi.advanceTimersByTime(260);});
  expect(closedDay).toHaveBeenCalledTimes(1);
  date.unmount();
  vi.useRealTimers();
});