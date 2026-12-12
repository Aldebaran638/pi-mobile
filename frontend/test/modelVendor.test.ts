// 供应商识别：本地代理名（Cockpit-GPT / qwen-lan）也要落到对应厂家的图标。
import {describe,expect,test} from "vitest";
import {resolveModelVendor,resolveVendor,vendorNames,type Vendor} from "../src/domain/modelVendor";
import {DEFAULT_THEME} from "../src/theme/defaultTheme";

describe("resolveVendor", () => {
  test("provider 自己的名字优先", () => {
    expect(resolveVendor("qwen-token-plan-individual-cn")).toBe("qwen");
    expect(resolveVendor("deepseek")).toBe("deepseek");
    expect(resolveVendor("github-copilot")).toBe("openai");
    expect(resolveVendor("anthropic-official")).toBe("anthropic");
  });

  test("本地代理名靠模型名兜底", () => {
    expect(resolveVendor("qwen-lan","Qwen3.8-27B")).toBe("qwen");
    expect(resolveVendor("local","GPT-6.3 Astra (Cockpit)")).toBe("openai");
    expect(resolveVendor("proxy","claude-sonnet-4")).toBe("anthropic");
    expect(resolveVendor("proxy","gemini-2.5-pro")).toBe("google");
  });

  test("厂商名不在模型名里也能认（Cockpit-GPT / o 系列）", () => {
    expect(resolveVendor("Cockpit-GPT","GPT-6.3 Astra")).toBe("openai");
    expect(resolveVendor("router","o3-mini")).toBe("openai");
    expect(resolveVendor("router","glm-4.6")).toBe("glm");
    expect(resolveVendor("router","混元-t1")).toBe("hunyuan");
  });

  test("认不出来就返回 undefined，交给默认图标", () => {
    expect(resolveVendor("my-local-llm","some-unknown-model")).toBeUndefined();
    expect(resolveVendor("")).toBeUndefined();
  });

  test("每家都有显示名，且基座图标表里都有内联 SVG", () => {
    const vendors:Vendor[]=["openai","anthropic","google","deepseek","kimi","qwen","glm","minimax","hunyuan","meta","nvidia","perplexity"];
    for(const vendor of vendors){
      expect(vendorNames[vendor].length).toBeGreaterThan(0);
      expect(DEFAULT_THEME.icons.models[vendor]?.startsWith("<path") || DEFAULT_THEME.icons.models[vendor]?.startsWith("<")).toBe(true);
    }
  });
});

describe("resolveModelVendor（图标跟着模型走）", () => {
  test("代理供应商下的别家模型用模型自己的图标", () => {
    expect(resolveModelVendor({provider:"qwen-token-plan-individual-cn",name:"DeepSeek V4.1 Flash 1017",id:"deepseek-v4.1-flash-1017"})).toBe("deepseek");
    expect(resolveModelVendor({provider:"qwen-token-plan-individual-cn",name:"GLM-5.3",id:"glm-5.3"})).toBe("glm");
    expect(resolveModelVendor({provider:"qwen-lan",name:"Qwen3.8 27B 内网",id:"qwen3.8-27b"})).toBe("qwen");
  });

  test("Cockpit 这类代理名靠模型名定厂家", () => {
    expect(resolveModelVendor({provider:"Cockpit-GPT",name:"GPT-6.3 Astra (Cockpit)",id:"gpt-6.3-astra"})).toBe("openai");
  });

  test("模型名认不出来才退回 provider", () => {
    expect(resolveModelVendor({provider:"deepseek",name:"某未知模型",id:"mystery-1"})).toBe("deepseek");
    expect(resolveModelVendor({provider:"local",name:"某未知模型"})).toBeUndefined();
  });

  test("provider 维度的解析保持只看供应商名", () => {
    expect(resolveVendor("qwen-token-plan-individual-cn")).toBe("qwen");
  });
});
