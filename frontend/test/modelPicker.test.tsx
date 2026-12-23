// 模型弹层：分组用 Disclosure 做展开/收起动画，模型行仍能选。
import {act,cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({send:(message:unknown)=>{sent.push(message);return true;},api:{fileUrl:()=>""}}));

const {ModelPicker}=await import("../src/components/composer/ModelPicker");
const {useChatStore}=await import("../src/store/stores");
const {DEFAULT_THEME}=await import("../src/theme/defaultTheme");

const model=(provider:string,id:string,name:string)=>({provider,id,name});
const models=[
  model("qwen-token-plan-individual-cn","qwen3.7-max","Qwen3.7 Max"),
  model("qwen-token-plan-individual-cn","deepseek-v4.1-flash-1017","DeepSeek V4.1 Flash 1017"),
  model("openai-codex","gpt-6.3-astra","GPT-6.3 Astra"),
];

beforeEach(()=>{
  sent.length=0;
  useChatStore.setState({models,session:{open:true,sessionTitle:"t",streaming:false,compacting:false,model:models[1]!,permissionMode:"ask",contextUsage:null,drift:false}});
});
afterEach(()=>{cleanup();vi.useRealTimers();});

describe("模型弹层", () => {
  test("分组默认只展开当前供应商，收起走 Disclosure 的 0fr 过渡", () => {
    vi.useFakeTimers();
    const {container}=render(<ModelPicker/>);
    const groups=[...container.querySelectorAll<HTMLDetailsElement>(".model-group")];
    expect(groups.map(group=>group.hasAttribute("open"))).toEqual([true,false]);
    expect(groups[0]?.querySelector(".disclosure-body")).not.toBeNull();
    fireEvent.click(groups[0]!.querySelector("summary")!);
    expect(groups[0]?.hasAttribute("data-collapsed")).toBe(true);
    act(()=>{vi.advanceTimersByTime(300);});
    expect(groups[0]?.hasAttribute("open")).toBe(false);
  });

  // 回归：目录里后加进来的模型只能排在末尾，按厂家聚拢后新模型要落回自己那一族。
  test("同供应商下按厂家聚拢，新模型落到同族旁边", () => {
    useChatStore.setState({models:[
      {provider:"qwen-token-plan-individual-cn",id:"glm-5.2",name:"GLM-5.2"},
      {provider:"qwen-token-plan-individual-cn",id:"qwen3.8-flash",name:"Qwen3.8 Flash"},
      {provider:"qwen-token-plan-individual-cn",id:"deepseek-v4.1-flash",name:"DeepSeek V4.1 Flash"},
      {provider:"qwen-token-plan-individual-cn",id:"glm-5.4",name:"GLM-5.4"},
    ],session:{...useChatStore.getState().session!,model:{provider:"qwen-token-plan-individual-cn",id:"glm-5.2",name:"GLM-5.2"}}});
    const {container}=render(<ModelPicker/>);
    const rows=[...container.querySelectorAll(".model-group[open] .model-row")].map(row=>row.textContent);
    expect(rows).toEqual(["DeepSeek V4.1 Flash","GLM-5.2","GLM-5.4","Qwen3.8 Flash"]);
  });

  test("模型行按供应商分组列出，点一行发选择指令", () => {
    const {container}=render(<ModelPicker/>);
    // 收起的分组内容仍在 DOM 里（details 语义），只看展开的那个
    const rows=[...container.querySelectorAll<HTMLButtonElement>(".model-group[open] .model-row")];
    // 同一供应商下按厂家聚拢：DeepSeek 在前、Qwen 在后
    expect(rows.map(row=>row.textContent)).toEqual(["DeepSeek V4.1 Flash 1017","Qwen3.7 Max"]);
    expect(rows[0]?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(rows[1]!);
    expect(sent).toContainEqual({type:"model",provider:"qwen-token-plan-individual-cn",id:"qwen3.7-max"});
  });

  test("模型行图标用内联 SVG，不再有 PNG 遮罩", () => {
    const {container}=render(<ModelPicker/>);
    expect(container.querySelector(".vendor-mark")).toBeNull();
    expect(container.querySelectorAll(".model-group[open] .model-row svg.model-mark").length).toBe(2);
  });

  // 回归：Glyph 默认按线稿图标画（fill:none + stroke），厂家 logo 是实心路径，
  // 不挂 .vendor-svg 就会被描成空心粗线框。GLM 自带行内 style，本来就该保持线框。
  test("厂家 logo 走 vendor-svg 实心画法", () => {
    const {container}=render(<ModelPicker/>);
    const marks=[...container.querySelectorAll<SVGElement>(".model-row svg.model-mark, .model-group > summary svg.model-mark")];
    expect(marks.length).toBeGreaterThan(0);
    for(const mark of marks)expect(mark.classList.contains("vendor-svg")).toBe(true);
  });

  test("OpenCode 分组标题用 OpenCode 图标，不错借组内首个模型的图标", () => {
    for(const provider of ["opencode-go","opencode"]){
      useChatStore.setState({models:[
        {provider,id:"claude-haiku-5-5",name:"Claude Haiku 5.5"},
        {provider,id:"glm-5.3",name:"GLM-5.3"},
      ],session:{...useChatStore.getState().session!,model:{provider,id:"claude-haiku-5-5",name:"Claude Haiku 5.5"}}});
      const {container,unmount}=render(<ModelPicker/>);
      const summary=container.querySelector(".model-group > summary")!;
      expect(summary.innerHTML).toContain("M16 18H8V10H16V18Z");
      expect(summary.innerHTML).not.toContain("M6.91 1.25");
      expect(summary.innerHTML).not.toContain("M23.748 4.651");
      unmount();
    }
  });
});

describe("厂家图标画法", () => {
  test("所有内置厂家图标都用实心路径（GLM 已改为纯分体 Z）", () => {
    const themed=DEFAULT_THEME.icons.models;
    expect(themed.openai).not.toMatch(/fill:none/);
    expect(themed.deepseek).not.toMatch(/fill:none/);
    expect(themed.glm).not.toMatch(/fill:none/);
    expect(themed.glm).not.toMatch(/stroke:currentColor/);
  });
});
