// 模型弹层：分组用 Disclosure 做展开/收起动画，模型行仍能选。
import {act,cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({send:(message:unknown)=>{sent.push(message);return true;},api:{fileUrl:()=>""}}));

const {ModelPicker}=await import("../src/components/composer/ModelPicker");
const {useChatStore}=await import("../src/store/stores");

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

  test("模型行按供应商分组列出，点一行发选择指令", () => {
    const {container}=render(<ModelPicker/>);
    // 收起的分组内容仍在 DOM 里（details 语义），只看展开的那个
    const rows=[...container.querySelectorAll<HTMLButtonElement>(".model-group[open] .model-row")];
    expect(rows.map(row=>row.textContent)).toEqual(["Qwen3.7 Max","DeepSeek V4.1 Flash 1017"]);
    expect(rows[1]?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(rows[0]!);
    expect(sent).toContainEqual({type:"model",provider:"qwen-token-plan-individual-cn",id:"qwen3.7-max"});
  });

  test("模型行图标用内联 SVG，不再有 PNG 遮罩", () => {
    const {container}=render(<ModelPicker/>);
    expect(container.querySelector(".vendor-mark")).toBeNull();
    expect(container.querySelectorAll(".model-group[open] .model-row svg.model-mark").length).toBe(2);
  });
});
