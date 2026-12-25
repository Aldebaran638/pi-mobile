// 供应商识别：provider 分组只认 provider 自己；模型图标跟着模型家族走。
import {describe,expect,test} from "vitest";
import {resolveModelVendor,resolveVendor,vendorNames,type Vendor} from "../src/domain/modelVendor";
import {DEFAULT_THEME} from "../src/theme/defaultTheme";

describe("resolveVendor", () => {
  test("provider 自己的名字优先，只看 provider", () => {
    expect(resolveVendor("qwen-token-plan-individual-cn")).toBe("qwen");
    expect(resolveVendor("intranet")).toBe("intranet");
    expect(resolveVendor("qwen-lan")).toBe("intranet");
    expect(resolveVendor("deepseek")).toBe("deepseek");
    expect(resolveVendor("github-copilot")).toBe("openai");
    expect(resolveVendor("anthropic-official")).toBe("anthropic");
    expect(resolveVendor("Cockpit-GPT")).toBe("openai");
    expect(resolveVendor("opencode")).toBe("opencode");
    expect(resolveVendor("opencode-go")).toBe("opencode");
    expect(resolveVendor("xai")).toBe("xai");
  });

  test("不再拿首个模型名冒充 provider，未知 provider 交给默认图标", () => {
    expect(resolveVendor("local")).toBeUndefined();
    expect(resolveVendor("proxy")).toBeUndefined();
    expect(resolveVendor("my-local-llm")).toBeUndefined();
    expect(resolveVendor("")).toBeUndefined();
  });

  test("认不出的 provider 不会错借其他厂商", () => {
    expect(resolveVendor("openrouter")).toBeUndefined();
  });

  test("每家都有显示名，且基座图标表里都有内联 SVG", () => {
    const vendors:Vendor[]=["openai","anthropic","google","deepseek","kimi","qwen","glm","minimax","hunyuan","meta","nvidia","perplexity","opencode","xai","mimo","longcat","stepfun","intranet"];
    for(const vendor of vendors){
      expect(vendorNames[vendor].length).toBeGreaterThan(0);
      expect(DEFAULT_THEME.icons.models[vendor]?.startsWith("<")).toBe(true);
      expect(DEFAULT_THEME.icons.models[vendor]).not.toMatch(/fill:none/);
    }
  });

  test("更新与补齐的 11 枚图标确实在位", () => {
    const icons=DEFAULT_THEME.icons.models;
    expect(icons.opencode).toContain("M16 18H8V10H16V18Z");
    expect(icons.anthropic).toContain("M6.91 1.25");
    expect(icons.glm).toContain("M3.2 4.2h9.4");
    expect(icons.kimi).toContain("M2.4 16.46");
    expect(icons.google).toContain("M12 1.2c.45 0");
    expect(icons.meta).toContain("M2.56 8.45");
    expect(icons.hunyuan).toContain("M4.47 5.39");
    expect(icons.xai).toContain("M16.97 5.38");
    expect(icons.longcat).toContain("M13.23 13.62");
    expect(icons.mimo).toContain("M4.35 3.28");
    expect(icons.stepfun).toContain("M12 0a12 12 0 1 0 0 24a12 12 0 0 0 0-24Z");
    expect(icons.stepfun).toContain("fill-rule=\"evenodd\"");
    expect(icons.stepfun).toContain("M15.221 4.386h4.386v4.386h-4.386V4.386Z");
  });
});

describe("resolveModelVendor（图标跟着模型走）", () => {
  test("代理供应商下的别家模型用模型自己的图标", () => {
    expect(resolveModelVendor({provider:"qwen-token-plan-individual-cn",name:"DeepSeek V4.1 Flash 1017",id:"deepseek-v4.1-flash-1017"})).toBe("deepseek");
    expect(resolveModelVendor({provider:"qwen-token-plan-individual-cn",name:"GLM-5.3",id:"glm-5.3"})).toBe("glm");
    expect(resolveModelVendor({provider:"intranet",name:"Muse-Glimmer 1.5 30B 内网",id:"Muse-Glimmer-1.5-30B"})).toBe("meta");
    expect(resolveModelVendor({provider:"local",name:"GPT-6.3 Astra (Cockpit)",id:"gpt-6.3-astra"})).toBe("openai");
    expect(resolveModelVendor({provider:"proxy",name:"claude-sonnet-4"})).toBe("anthropic");
    expect(resolveModelVendor({provider:"proxy",name:"gemini-2.5-pro"})).toBe("google");
  });

  test("内网 provider 分组显示内网图标，但内网 Muse 模型用 Muse 图标", () => {
    expect(resolveVendor("intranet")).toBe("intranet");
    expect(resolveVendor("qwen-lan")).toBe("intranet");
    expect(DEFAULT_THEME.icons.models.meta).not.toBe(DEFAULT_THEME.icons.models.intranet);
  });

  test("OpenCode 分组里的模型按模型家族取图标；未知模型退回 OpenCode 自己", () => {
    expect(resolveModelVendor({provider:"opencode-go",name:"Claude Haiku 5.5",id:"claude-haiku-5.5"})).toBe("anthropic");
    expect(resolveModelVendor({provider:"opencode-go",name:"某未知模型"})).toBe("opencode");
    expect(resolveModelVendor({provider:"opencode",name:"某未知模型"})).toBe("opencode");
  });

  test("补齐与修正的模型家族归属", () => {
    expect(resolveModelVendor({provider:"opencode-go",name:"Hy4 Flash",id:"hy4-flash"})).toBe("hunyuan");
    expect(resolveModelVendor({provider:"opencode-go",name:"Hy4",id:"hy4"})).toBe("hunyuan");
    expect(resolveModelVendor({provider:"opencode-go",name:"Muse Ember 1.1",id:"muse-ember-1.1"})).toBe("meta");
    expect(resolveModelVendor({provider:"xai",name:"Grok 4.7"})).toBe("xai");
    expect(resolveModelVendor({provider:"xiaomi",name:"MiMo-V2.6-Pro"})).toBe("mimo");
    expect(resolveModelVendor({provider:"meituan",name:"LongCat-2.5"})).toBe("longcat");
    expect(resolveModelVendor({provider:"step",name:"Step 5"})).toBe("stepfun");
  });

  test("无固定品牌的匿名模型保留默认芯片图标", () => {
    for(const name of ["Beam Contributor","Iceman Contributor Free","SubQ Savant 1.4 Free"]){
      expect(resolveModelVendor({provider:"anonymous",name})).toBeUndefined();
    }
  });

  test("模型名认不出来才退回 provider", () => {
    expect(resolveModelVendor({provider:"deepseek",name:"某未知模型",id:"mystery-1"})).toBe("deepseek");
    expect(resolveModelVendor({provider:"local",name:"某未知模型"})).toBeUndefined();
  });
});
