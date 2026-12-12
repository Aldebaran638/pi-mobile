// 思考强度档位：按模型过滤要显示的档，并在乐观更新失败时回退。
import {describe,expect,it,vi} from "vitest";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true),api:{fileUrl:()=>""}}));

const {clampLevel,permittedLevels}=await import("../src/components/composer/ThinkPicker");

describe("permittedLevels", () => {
  it("模型未知时只给关闭，不猜它能思考", () => {
    expect(permittedLevels(undefined)).toEqual(["off"]);
    expect(permittedLevels(null)).toEqual(["off"]);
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
  it("当前档位不被支持时退到第一个可用档", () => {
    expect(clampLevel("high",{provider:"p",id:"m",name:"M",reasoning:false})).toBe("off");
    expect(clampLevel("max",{provider:"p",id:"m",name:"M",reasoning:true})).toBe("high");
    expect(clampLevel("low",{provider:"p",id:"m",name:"M",reasoning:true})).toBe("low");
  });
});
