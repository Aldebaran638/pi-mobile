// 消息操作条：复制 / 重试 / 详情（结构化请求账单，按需挂载）。
import {cleanup,fireEvent,render,waitFor,within} from "@testing-library/react";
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

  test("平时不渲染账单；展开显示状态、时间、模型、Token、命中率与费用来源，收起后卸载", async () => {
    const timestamp=Date.parse("2026-01-02T03:04:00Z");
    const usage={input:50,output:30,cacheRead:50,cacheWrite:0,reasoning:4,totalTokens:130,
      cost:{input:0.1,output:0.06,cacheRead:0.004,cacheWrite:0,total:0.164,totalFromProvider:false}};
    const {getByLabelText,container}=render(<MessageActions text="正文" timestamp={timestamp} meta={{model:"deepseek-v4",provider:"qwen",stopReason:"stop",usage}}/>);
    const detail=container.querySelector(".msg-detail")!;
    expect(detail.getAttribute("data-open")).toBeNull();
    expect(container.querySelector(".request-bill")).toBeNull();
    expect(container.textContent).not.toContain("未记录用量");
    expect(container.textContent).not.toContain("费用");
    fireEvent.click(getByLabelText("消息详情"));
    expect(detail.getAttribute("data-open")).toBe("");
    const bill=container.querySelector(".request-bill") as HTMLElement;
    expect(bill.getAttribute("aria-label")).toBe("请求账单");
    expect(within(bill).getByText("正常")).toBeTruthy();
    expect(within(bill).getByText(/时间/).parentElement?.textContent).toContain("2026");
    expect(within(bill).getByText(/模型/).parentElement?.textContent).toContain("deepseek-v4 · qwen");
    const cells=[...bill.querySelectorAll(".request-bill-cell")].map(cell=>cell.textContent);
    expect(cells).toEqual(["输入50","输出30","缓存读50","缓存写0","推理4","合计130"]);
    expect(within(bill).getByText("缓存命中率").parentElement?.textContent).toContain("50%");
    expect(within(bill).getByText("费用").parentElement?.textContent).toContain("目录价估算 ≈$0.164");
    fireEvent.click(getByLabelText("消息详情"));
    expect(detail.getAttribute("data-open")).toBeNull();
    await waitFor(()=>expect(container.querySelector(".request-bill")).toBeNull(),{timeout:1200});
  });

  test("服务商账单与失败状态；错误和缺失用量直接说明而不补 0", () => {
    const usage={input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,
      cost:{input:1,output:2,cacheRead:0,cacheWrite:0,total:3,totalFromProvider:true}};
    const first=render(<MessageActions text="正文" meta={{model:"m",provider:"p",stopReason:"error",errorMessage:"上游 500",usage}}/>);
    fireEvent.click(first.getByLabelText("消息详情"));
    const bill=first.container.querySelector(".request-bill") as HTMLElement;
    expect(within(bill).getByText("失败")).toBeTruthy();
    expect(within(bill).getByText("服务商账单 $3")).toBeTruthy();
    expect(within(bill).getByText("错误：上游 500")).toBeTruthy();
    first.unmount();

    const missing=render(<MessageActions text="正文" meta={{model:"m",provider:"p"}}/>);
    fireEvent.click(missing.getByLabelText("消息详情"));
    const missingBill=missing.container.querySelector(".request-bill") as HTMLElement;
    expect(within(missingBill).getByText("未记录")).toBeTruthy();
    expect(within(missingBill).getByText("未记录用量")).toBeTruthy();
    expect(within(missingBill).getByText("费用").parentElement?.textContent).toContain("费用未知");
    expect(within(missingBill).getByText("缓存命中率").parentElement?.textContent).toContain("—");
  });

  test("没有 meta 时退回当前会话模型；缺少分母时命中率显示破折号", () => {
    const {getByLabelText,container}=render(<MessageActions text="正文" timestamp={Date.now()} meta={{usage:{input:10,output:2,cacheRead:null,cacheWrite:0,totalTokens:12}}}/>);
    fireEvent.click(getByLabelText("消息详情"));
    const bill=container.querySelector(".request-bill") as HTMLElement;
    expect(bill.textContent).toContain("某模型 · qwen");
    expect(within(bill).getByText("缓存命中率").parentElement?.textContent).toContain("—");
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

  test("没有来源输入时不显示重试按钮；detailOnly 没有复制和重试", () => {
    const {queryByLabelText}=render(<MessageActions text="回答"/>);
    expect(queryByLabelText("重试这一轮")).toBeNull();
    cleanup();
    const detailOnly=render(<MessageActions detailOnly meta={{model:"m"}} id="a:detail"/>);
    expect(detailOnly.container.querySelector("#a\\:detail")).toBeTruthy();
    expect(detailOnly.queryByLabelText("复制这条消息")).toBeNull();
    expect(detailOnly.queryByLabelText("重试这一轮")).toBeNull();
    expect(detailOnly.getByLabelText("消息详情")).toBeTruthy();
  });
});
