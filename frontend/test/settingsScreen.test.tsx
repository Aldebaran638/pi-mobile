// 设置页快捷键板块：列出全部动作、录制改写绑定、冲突拒绝、恢复默认。
import {cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

vi.mock("../src/store/runtime",()=>({navigate:()=>{},send:()=>true,api:{fileUrl:()=>""}}));

const {SettingsScreen}=await import("../src/screens/SettingsScreen");
const {loadBindings}=await import("../src/domain/shortcuts");
const {defaultBindings}=await import("../src/domain/shortcuts");

const press=(target:Element|Node,key:string,mods:Record<string,unknown>={})=>fireEvent.keyDown(target,{key,...mods});

beforeEach(()=>{try{localStorage.clear();}catch{/* 存储不可用时忽略 */}});
afterEach(cleanup);

describe("快捷键设置", () => {
  test("每个动作一行，默认值都显示出来", () => {
    const {container}=render(<SettingsScreen/>);
    const rows=[...container.querySelectorAll(".shortcut-row")];
    expect(rows.map(row=>row.getAttribute("data-shortcut"))).toEqual([
      "abort","cyclePermission","togglePlan","refresh","queueSend","steerSend",
    ]);
    expect(container.querySelector('[data-shortcut="abort"] .shortcut-key')?.textContent).toBe("Escape");
    expect(container.querySelector('[data-shortcut="steerSend"] .shortcut-key')?.textContent).toBe("Ctrl+Shift+Enter");
  });

  test("录制后写入并持久化", () => {
    const {container}=render(<SettingsScreen/>);
    fireEvent.click(container.querySelector('[data-shortcut="togglePlan"] .shortcut-record')!);
    expect(container.querySelector('[data-shortcut="togglePlan"] .shortcut-key')?.textContent).toBe("按下组合键…");
    press(document.body,"k",{altKey:true});
    expect(container.querySelector('[data-shortcut="togglePlan"] .shortcut-key')?.textContent).toBe("Alt+K");
    expect(loadBindings().togglePlan).toBe("Alt+K");
  });

  test("撞到别的动作就拒绝，并提示被谁占用", () => {
    const {container}=render(<SettingsScreen/>);
    fireEvent.click(container.querySelector('[data-shortcut="togglePlan"] .shortcut-record')!);
    press(document.body,"r",{altKey:true});
    // 撞车时仍然停在录制态，方便接着试别的组合；只是不写进去
    expect(container.querySelector('[data-shortcut="togglePlan"] .shortcut-key')?.textContent).toBe("按下组合键…");
    expect(container.querySelector(".settings-warn")?.textContent).toContain("刷新会话状态");
    expect(loadBindings().togglePlan).toBe(defaultBindings.togglePlan);
  });

  test("Esc 取消录制，不写入", () => {
    const {container}=render(<SettingsScreen/>);
    fireEvent.click(container.querySelector('[data-shortcut="refresh"] .shortcut-record')!);
    press(document.body,"Escape");
    expect(container.querySelector('[data-shortcut="refresh"] .shortcut-key')?.textContent).toBe("Alt+R");
    expect(loadBindings().refresh).toBe(defaultBindings.refresh);
  });
});
