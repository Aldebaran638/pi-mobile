// 思考强度档位：按模型过滤要显示的档，并在乐观更新失败时回退。
import {describe,expect,it,vi} from "vitest";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true),api:{fileUrl:()=>""}}));

const {clampLevel,permittedLevels}=await import("../src/components/composer/ThinkPicker");

describe("permittedLevels", () => {
  it("模型未知（还没加载）时给默认档位，不因为缺字段就当成不能思考", () => {
    expect(permittedLevels(undefined)).toEqual(["off","minimal","low","medium","high"]);
    expect(permittedLevels(null)).toEqual(["off","minimal","low","medium","high"]);
  });

  it("本地 provider 的模型常常没有 reasoning 字段，缺字段按能思考处理", () => {
    expect(permittedLevels({provider:"qwen-token-plan-individual-cn",id:"deepseek-v4.1-flash-1017",name:"DeepSeek V4.1 Flash 1017"}))
      .toEqual(["off","minimal","low","medium","high"]);
  });

  it("非推理模型只有关闭", () => {
    expect(permittedLevels({provider:"p",id:"m",name:"M",reasoning:false})).toEqual(["off"]);
  });

  it("推理模型默认可选到 high，xhigh/max 要显式映射才出现", () => {
    expect(permittedLevels({provider:"p",id:"m",name:"M",reasoning:true}))
      .toEqual(["off","minimal","low","medium","high"]);
    expect(permittedLevels({provider:"p",id:"m",name:"M",reasoning:true,thinkingLevelMap:{max:"max"}}))
      .toEqual(["off","minimal","low","medium","high","max"]);
  });

  it("thinkingLevelMap 里为 null 的档位被剔除", () => {
    expect(permittedLevels({provider:"p",id:"m",name:"M",reasoning:true,thinkingLevelMap:{low:null,minimal:null,medium:null}}))
      .toEqual(["off","high"]);
  });
});

describe("clampLevel", () => {
  it("当前档位不被支持时退到最近的可用档", () => {
    expect(clampLevel("high",{provider:"p",id:"m",name:"M",reasoning:false})).toBe("off");
    // 缺 reasoning 字段时保留原来的档位，不再被砍成"关闭"
    expect(clampLevel("high",{provider:"p",id:"m",name:"M"})).toBe("high");
    expect(clampLevel("max",{provider:"p",id:"m",name:"M",reasoning:true})).toBe("high");
    expect(clampLevel("low",{provider:"p",id:"m",name:"M",reasoning:true})).toBe("low");
  });
});
