// 消息操作条：复制 / 重试 / 详情（时间、模型、停止原因）。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({send:(message:unknown)=>{sent.push(message);return true;},api:{fileUrl:()=>""}}));

const {MessageActions}=await import("../src/components/chat/MessageActions");
const {useAuthStore,useChatStore,useOverlayStore}=await import("../src/store/stores");

const session={open:true,sessionTitle:"t",streaming:false,compacting:false,model:{provider:"qwen",id:"m",name:"某模型"},permissionMode:"ask" as const,contextUsage:null,drift:false};

beforeEach(()=>{
  sent.length=0;
  useAuthStore.setState({connection:"online"});
  useChatStore.setState({session,bashRunning:false,chat:{items:[],serial:0,streaming:false,queue:{steering:[],followUp:[]}}});
  Object.assign(navigator,{clipboard:{writeText:vi.fn(()=>Promise.resolve())}});
});
afterEach(cleanup);

describe("消息操作", () => {
  test("复制把正文写进剪贴板并提示", async () => {
    const {getByLabelText}=render(<MessageActions text="要复制的内容" timestamp={Date.parse("2026-01-02T03:04:00Z")}/>);
    fireEvent.click(getByLabelText("复制这条消息"));
    await waitFor(()=>expect(navigator.clipboard.writeText).toHaveBeenCalledWith("要复制的内容"));
    await waitFor(()=>expect(useOverlayStore.getState().toast).toBe("已复制"));
  });

  test("详情展开后有时间和模型，不展示多余字段", () => {
    const {getByLabelText,container}=render(<MessageActions text="正文" timestamp={Date.parse("2026-01-02T03:04:00Z")} meta={{model:"deepseek-v4",provider:"qwen"}}/>);
    const detail=container.querySelector(".msg-detail")!;
    expect(detail.getAttribute("data-open")).toBeNull();
    fireEvent.click(getByLabelText("消息详情"));
    expect(detail.getAttribute("data-open")).toBe("");
    const rows=[...container.querySelectorAll(".msg-detail-row")].map(row=>row.textContent);
    expect(rows[0]).toContain("时间");
    expect(rows[1]).toBe("模型deepseek-v4 · qwen");
    expect(rows).toHaveLength(2);
  });

  test("没有 meta 时退回当前会话模型", () => {
    const {getByLabelText,container}=render(<MessageActions text="正文" timestamp={Date.now()}/>);
    fireEvent.click(getByLabelText("消息详情"));
    expect(container.textContent).toContain("某模型 · qwen");
  });

  test("重试把这轮的输入再发一次", () => {
    const {getByLabelText}=render(<MessageActions text="回答" retryFrom="原来的提问"/>);
    fireEvent.click(getByLabelText("重试这一轮"));
    expect(sent).toContainEqual({type:"prompt",text:"原来的提问"});
  });

  test("流式中重试按钮禁用", () => {
    useChatStore.setState(s=>({chat:{...s.chat,streaming:true}}));
    const {getByLabelText}=render(<MessageActions text="回答" retryFrom="提问"/>);
    expect(getByLabelText("重试这一轮").hasAttribute("disabled")).toBe(true);
  });

  test("没有来源输入时不显示重试按钮", () => {
    const {queryByLabelText}=render(<MessageActions text="回答"/>);
    expect(queryByLabelText("重试这一轮")).toBeNull();
  });
});
