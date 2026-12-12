// 主题插件回归：仓库里 6 套主题都要能通过 PiThemeEngine 校验并可选。
// 取代旧 web/ 的 theme-smoke-test（jsdom 里 eval 一遍 web/app.js 的那个）。
import {readFileSync} from "node:fs";
import path from "node:path";
import {beforeAll,describe,expect,test} from "vitest";
import {bootTheme,themeEngine,validate} from "../src/theme/themeEngine";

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
