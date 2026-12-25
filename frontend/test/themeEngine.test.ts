// 主题插件回归：仓库里 6 套主题都要能通过 PiThemeEngine 校验并可选。
// 取代旧 web/ 的 theme-smoke-test（jsdom 里 eval 一遍 web/app.js 的那个）。
import {readFileSync} from "node:fs";
import path from "node:path";
import {beforeAll,describe,expect,test} from "vitest";
import {bootTheme,themeEngine,validate} from "../src/theme/themeEngine";
import {DEFAULT_THEME} from "../src/theme/defaultTheme";

const themeDir=path.resolve(process.cwd(),"..","themes");
const shipped=["emerald","amber","violet","tno-1962","tno-neural-1962","comic-atelier"];
// 这两套自己 validate + register；其余四套走 PI_THEME_PLUGINS_QUEUE。
const strict=["comic-atelier","tno-neural-1962"];

type Host=Window&{PiThemeEngine?:{register(plugin:unknown):boolean}};

// 载入一个主题文件，返回它交给引擎的插件对象。
function load(id:string){
  const engine=(window as Host).PiThemeEngine;
  if(!engine)throw new Error("PiThemeEngine 未就绪");
  const captured:unknown[]=[];
  const register=engine.register;
  engine.register=function(plugin){captured.push(plugin);return register.call(this,plugin);};
  try{
    new Function(readFileSync(path.join(themeDir,`${id}.js`),"utf8"))();
  }finally{
    engine.register=register;
  }
  expect(captured,`${id} 应注册一个插件`).toHaveLength(1);
  return captured[0];
}

beforeAll(()=>{bootTheme();});

describe("仓库内主题插件",()=>{
  test("六套主题 validate 零错误",()=>{
    for(const id of shipped)expect(validate(load(id)).errors,id).toEqual([]);
  });
  test("自注册主题 validate 零警告",()=>{
    for(const id of strict)expect(validate(load(id)).warnings,id).toEqual([]);
  });
  test("register 后可从列表选出，use 会应用令牌",()=>{
    const plugin=load("tno-neural-1962") as {tokens?:{dark?:Record<string,string>}};
    expect(themeEngine.list().map(item=>item.id)).toContain("tno-neural-1962");
    themeEngine.use("tno-neural-1962");
    expect(themeEngine.getActive().id).toBe("tno-neural-1962");
    const root=document.documentElement;
    expect(root.dataset.themePlugin).toBe("tno-neural-1962");
    expect(root.style.getPropertyValue("--accent")).toBe(plugin.tokens?.dark?.["--accent"]);
  });
  test("未知 id 回落到默认主题",()=>{
    themeEngine.use("no-such-theme");
    expect(themeEngine.getActive().id).toBe("deep-blue");
    expect(document.documentElement.dataset.themePlugin).toBe("deep-blue");
  });
  test("六套主题都有自己的侧栏应用图标，且与默认和其它主题不同",()=>{
    const slots=["lab","cockpit","container","usage","sources","skills","requests","feedback","network"] as const;
    const defaultUi=(DEFAULT_THEME.icons.ui as Record<string,string>);
    const seen:Record<string, Record<string,string>>={};
    for(const id of shipped){
      const plugin=load(id) as {icons?:{ui?:Record<string,string>}};
      const ui=plugin.icons?.ui ?? {};
      for(const slot of slots){
        const markup=ui[slot];
        expect(markup,`${id}.${slot} 应存在`).toBeTruthy();
        expect(markup,`${id}.${slot} 不应沿用默认`).not.toBe(defaultUi[slot]);
        const parsed=new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,"image/svg+xml");
        expect(parsed.querySelector("parsererror"),`${id}.${slot} 应是合法 SVG`).toBeNull();
      }
      expect(new Set(slots.map(slot=>ui[slot])).size,`${id} 的九个应用图标各不相同`).toBe(slots.length);
      for(const [other,otherUi] of Object.entries(seen))expect(ui,`${id} 的图标风格不应与 ${other} 相同`).not.toEqual(otherUi);
      seen[id]=Object.fromEntries(slots.map(slot=>[slot,ui[slot]!]));
    }
  });
  test("左右翻页图标成对存在且默认主题镜像对称",()=>{
    const ui=DEFAULT_THEME.icons.ui as Record<string,string>;
    expect(ui.arrowLeft).toContain("M19 12H5");
    expect(ui.arrowRight).toContain("M5 12h14");
    for(const id of shipped){
      const plugin=load(id) as {icons?:{ui?:Record<string,string>}};
      if(plugin.icons?.ui?.arrowLeft) expect(plugin.icons.ui.arrowRight,id).toBeTruthy();
    }
  });
});
describe("过程块图标动效槽", () => {
  test("默认挂 theme-default-process-motion，主题给了 processIconRunning 就不挂", () => {
    bootTheme();
    themeEngine.use("deep-blue",false);
    expect(document.documentElement.classList.contains("theme-default-process-motion")).toBe(true);
    expect(themeEngine.register({id:"motion-probe",name:"motion probe",icons:{},animations:{
      processIconRunning:".process-box.active .process-toggle .ic { animation: spin 1s linear infinite; }",
    }})).toBe(true);
    themeEngine.use("motion-probe",false);
    expect(document.documentElement.classList.contains("theme-default-process-motion")).toBe(false);
    expect(document.getElementById("pi-theme-runtime")?.textContent).toContain("spin 1s linear infinite");
  });

  test("processIconRunning 是已知槽位，不再被当成非标准动效", () => {
    const result=validate({id:"motion-warn",name:"motion warn",icons:{},animations:{processIconRunning:".x{opacity:1}"}});
    expect(result.valid).toBe(true);
    expect(result.warnings).toEqual([]);
  });
});

describe("指令模式图标的配色", () => {
  test("TNO 的两个感叹号只吃主题色，不再用黄/红告警色", () => {
    const plugin=load("tno-neural-1962") as {icons?:{bang?:Record<string,string>}};
    for(const mode of ["m1","m2"]){
      const markup=plugin.icons?.bang?.[mode]??"";
      expect(markup,`${mode} 应该存在`).not.toBe("");
      expect(markup,`${mode} 不该写死告警色`).not.toMatch(/var\(--(yellow|red)\)/);
      expect(markup,`${mode} 应该跟随 currentColor`).toMatch(/currentColor/);
    }
  });
});

describe("聊天背景槽位", () => {
  // 单套矢量是硬约束：亮色只换填充与反色，不允许再养一套壁纸。
  test("TNO 激活 .theme-backdrop，暗亮共用同一套遮罩", () => {
    const css=(load("tno-neural-1962") as {css?:string}).css??"";
    expect(css).toMatch(/\.theme-backdrop\s*\{[^}]*display:\s*block/);
    const masks=css.match(/mask-image:\s*url\("data:image\/svg\+xml,[^"]*"\)/g)??[];
    expect(masks).toHaveLength(4); // 远/近两层，各写 -webkit- 与标准一次
    expect(new Set(masks.map(entry=>entry.slice(entry.indexOf("data:"))))).toHaveLength(2);
    expect(css).not.toMatch(/\[data-theme="light"\][^{]*\{[^}]*mask-image/);
    expect(css).toMatch(/\[data-theme="light"\][^{]*\.theme-bg-base[^{]*\{[^}]*invert\(1\) hue-rotate\(175deg\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.theme-bg-near[^{]*\{[^}]*animation:\s*none/);
    // 呼吸只许动 opacity：filter 会迫使压在上面的毛玻璃每帧重新采样
    expect(css).not.toMatch(/@keyframes tno-bg-breathe[^}]*filter:/);
    // 槽位靠 DOM 顺序压层，主题侧不得再写 z-index（负 z-index + isolation 会让输入区高度一变就整组重新合成）
    expect(css).not.toMatch(/\.theme-backdrop[^{]*\{[^}]*z-index/);
  });
});

describe("亮色档不留深色玻璃底", () => {
  // 深色档的半透明玻璃底（rgba 三通道都很低）落进亮色档案纸就会被压成灰块：
  // 工具行与输入框曾经就是这样。规则：每个深色半透明底都要有一条亮色对顶规则。
  const paint=/background[^;]*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/g;
  function missingLightOverrides(id:string){
    const plugin=load(id) as {css?:string;animations?:Record<string,string>};
    const text=[plugin.css,...Object.values(plugin.animations??{})].filter(Boolean).join("\n");
    const missing:string[]=[];
    for(const block of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
      const selector=(block[1] ?? "").replace(/\/\*[\s\S]*?\*\//g,"").trim();
      if(selector.includes(':not([data-theme="light"])'))continue;
      for(const match of (block[2] ?? "").matchAll(paint)){
        const rgb=[Number(match[1] ?? 0),Number(match[2] ?? 0),Number(match[3] ?? 0)],alpha=Number(match[4] ?? 0);
        if(Math.max(...rgb)>=30||alpha<=0.2)continue;
        for(const one of selector.split(",").map(part=>part.trim())){
          const tail=one.replace(/^\[data-theme-plugin="[^"]+"\]\s*/,"");
          if(!text.includes(`[data-theme="light"] ${tail}`))missing.push(`${id} ${one}`);
        }
      }
    }
    return missing;
  }
  test("TNO 两套主题的深色半透明底都有亮色对顶", () => {
    expect(missingLightOverrides("tno-1962")).toEqual([]);
    expect(missingLightOverrides("tno-neural-1962")).toEqual([]);
  });
  test("工具行与输入框在亮色里不是深色底", () => {
    const css=(load("tno-neural-1962") as {css?:string}).css??"";
    expect(css).toMatch(/\[data-theme="light"\] details\.tool-exec\.ok\s*\{[^}]*background:\s*rgba\(12, 109, 104/);
    expect(css).toMatch(/\[data-theme="light"\] \.composer-main textarea\s*\{[^}]*background:\s*var\(--surface-0\)/);
  });
});
