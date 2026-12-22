// TNO 活体泰森多边形思考强度盘：校验插件契约、DOM 结构与 canvas 接线、单档锁定与清理；
// 细胞分裂与漂移的手感在真浏览器里验（jsdom 没有 canvas 2d 上下文与 PointerEvent 合成）。
import {readFileSync} from "node:fs";
import path from "node:path";
import {afterEach,beforeAll,describe,expect,test} from "vitest";
import {bootTheme,themeEngine} from "../src/theme/themeEngine";

type Ctx = {
  container: HTMLElement;
  levels: string[];
  initialIndex: number;
  colors: string[];
  icons: string[];
  onPreview: (index: number) => void;
  onCommit: (index: number) => void;
  onCancel: () => void;
};
type Handle = {update?(index: number): void; destroy(): void};
type Widget = {type: "custom"; render: (ctx: Ctx) => (() => void) | Handle};
type Plugin = {css?: string; widgets?: {thinkSelector?: Widget}};

const themeDir = path.resolve(process.cwd(), "..", "themes");
let plugin: Plugin;

function load(): Plugin {
  const engine = (window as unknown as {PiThemeEngine: {register(plugin: unknown): boolean}}).PiThemeEngine;
  const captured: unknown[] = [];
  const register = engine.register;
  engine.register = function (value: unknown) { captured.push(value); return register.call(this, value); };
  try { new Function(readFileSync(path.join(themeDir, "tno-neural-1962.js"), "utf8"))(); }
  finally { engine.register = register; }
  return captured[0] as Plugin;
}

function mount(levels: string[], initialIndex = 0) {
  const host = document.createElement("div");
  document.body.append(host);
  const previews: number[] = [], commits: number[] = [];
  const widget = plugin.widgets!.thinkSelector!;
  const returned = widget.render({
    container: host, levels, initialIndex,
    colors: ["#476867", "#2e7f7c", "#54dcd3", "#7ef0e8", "#c9b36b", "#f2c45a", "#eb6b76"].slice(0, levels.length),
    icons: levels.map(() => ""),
    onPreview: (index) => previews.push(index), onCommit: (index) => commits.push(index), onCancel: () => {},
  });
  // 新插件返回 {update, destroy}，老插件只返回 cleanup 函数，两种都认
  const handle: Handle = typeof returned === "function" ? {destroy: returned} : returned;
  return { host, previews, commits, handle, cleanup: () => handle.destroy() };
}

// 用例失败时也要把上一个用例挂上去的 DOM 清掉，否则后面的断言会读到残留
afterEach(() => { document.body.replaceChildren(); });

beforeAll(() => {
  bootTheme();
  plugin = load();
  themeEngine.use("tno-neural-1962");
});

describe("TNO 突触星网思考强度盘", () => {
  test("thinkSelector 换成自定义 render，不再是 vernier", () => {
    expect(plugin.widgets?.thinkSelector?.type).toBe("custom");
    expect(typeof plugin.widgets?.thinkSelector?.render).toBe("function");
  });

  test("七档：逐档一根短杠，画布接管绘制，HUD 与 aria 同步", () => {
    const view = mount(["off", "minimal", "low", "medium", "high", "xhigh", "max"], 3);
    const box = view.host.querySelector(".tno-syn")!;
    expect(view.host.querySelectorAll(".tno-syn-bar")).toHaveLength(7);
    expect(view.host.querySelectorAll(".tno-syn-dots i")).toHaveLength(7);
    // v4：绘制层是 canvas，不再有 SVG 节点图元
    expect(view.host.querySelectorAll("canvas.tno-syn-canvas")).toHaveLength(1);
    expect(view.host.querySelector(".tno-syn-svg")).toBeNull();
    expect(view.host.querySelectorAll(".tno-syn-node, .tno-syn-lit path, .tno-syn-net path")).toHaveLength(0);
    // 游丝 + 方角游标仍在，颜色由 --syn 驱动
    expect(view.host.querySelectorAll(".tno-syn-wire i")).toHaveLength(1);
    // 游标对准档位条中心：(i+0.5)/n，不是 0..100% 线性
    expect((view.host.querySelector(".tno-syn-wire i") as HTMLElement).style.left).toBe("calc(50% - 2.5px)");
    expect((box as HTMLElement).style.getPropertyValue("--syn")).not.toBe("");
    expect(view.host.querySelector(".tno-syn-stage")?.getAttribute("aria-valuenow")).toBe("3");
    expect(view.host.querySelector(".tno-syn-code")?.textContent).toBe("MED");
    view.cleanup();
    expect(view.host.querySelector(".tno-syn")).toBeNull();
  });

  test("五档：短杠与微点跟着档位数走，代号按真实档位", () => {
    const view = mount(["off", "minimal", "low", "medium", "high"], 4);
    expect(view.host.querySelectorAll(".tno-syn-bar")).toHaveLength(5);
    expect(view.host.querySelectorAll(".tno-syn-dots i")).toHaveLength(5);
    expect((view.host.querySelector(".tno-syn-wire i") as HTMLElement).style.left).toBe("calc(90% - 2.5px)");
    expect(view.host.querySelector(".tno-syn-code")?.textContent).toBe("HIGH");
    expect(view.host.querySelector(".tno-syn")?.classList.contains("max")).toBe(true);
    view.cleanup();
  });

  test("不支持 off/minimal 的模型（Cockpit astra）：最左档是 LOW，不是 OFF", () => {
    for (const [index, code] of ["LOW", "MED", "HIGH", "XHIGH", "MAX"].entries()) {
      const view = mount(["low", "medium", "high", "xhigh", "max"], index);
      expect(view.host.querySelector(".tno-syn-code")?.textContent).toBe(code);
      view.cleanup();
    }
  });

  test("只有一档时锁死：不挂滑轨、不报提交", () => {
    const view = mount(["off"], 0);
    expect(view.host.querySelector(".tno-syn")?.classList.contains("locked")).toBe(true);
    expect(view.host.querySelector(".tno-syn-stage")?.getAttribute("aria-disabled")).toBe("true");
    expect(view.host.querySelector(".tno-syn-stage")?.getAttribute("aria-valuemax")).toBe("0");
    expect(view.commits).toEqual([]);
    view.cleanup();
    expect(document.querySelector(".tno-syn")).toBeNull();
  });

  test("弹层外壳：隐藏中文标题、走玻璃令牌、尖角", () => {
    const css = plugin.css ?? "";
    expect(css).toMatch(/\.ct-pop-think\s+\.pop-title\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.ct-pop-think\s*\{[^}]*background:\s*var\(--glass-bg\)/);
    expect(css).toMatch(/\.ct-pop-think\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.tno-syn-bar\.on::before[^{]*\{[^}]*var\(--syn/);
    expect(css).toMatch(/\.tno-syn-canvas\s*\{\s*display:\s*block/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*?\.tno-syn[\s\S]*?animation:\s*none/);
  });
});
