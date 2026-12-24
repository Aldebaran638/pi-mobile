// 请求检查页：只读列出当前会话捕获到的发送前请求，展示尝试、分块与边界，不提供任何改动入口。
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const snap=(over:Record<string,unknown>)=>({
  environment:"host",sessionFile:"/tmp/s.jsonl",at:"2026-01-01T00:00:00Z",requestId:"r1",
  attempt:0,kind:"pre-send",part:"params",text:"{}" as string,truncated:false,source:"chat",irreducible:false,...over,
});
const view={
  boundary:"pre-send",providerReceipt:"unknown",history:"captured-only",
  attemptBoundary:"payload-callback",hiddenTransportRetries:"unknown",
  unsent:"provider-side transport and auth fields added after onPayload are not observable",
  retention:"仅本次进程内存，重启后为空",
  capacity:400,
  snapshots:[
    // newest-first, like the server returns.
    snap({requestId:"c1",attempt:1,part:"params",source:"compaction",irreducible:true,at:"2026-01-01T00:00:12Z",text:"compaction boundary"}),
    snap({requestId:"r2",attempt:1,part:"params",at:"2026-01-01T00:00:10Z",text:"{\"model\":\"m\"}",replyId:"entry-2"}),
    snap({requestId:"r2",attempt:1,part:"system:preamble",at:"2026-01-01T00:00:10Z",text:"sys",truncated:true,irreducible:true}),
    snap({requestId:"r1",attempt:2,part:"params",at:"2026-01-01T00:00:05Z",text:"{\"model\":\"m\"}"}),
    snap({requestId:"r1",attempt:1,part:"params",at:"2026-01-01T00:00:00Z",text:"{\"model\":\"m\"}",replyId:"entry-1"}),
  ],
  occupancy:[
    {requestId:"r1",method:"chars/4 (coarse estimate)",estimate:true,parts:[{part:"params",chars:13,tokens:4}],attributedTokens:4,real:{input:120,output:10,cacheRead:0,cacheWrite:0,total:130},unattributedInput:116},
    {requestId:"r2",method:"chars/4 (coarse estimate)",estimate:true,parts:[{part:"params",chars:13,tokens:4},{part:"system:preamble",chars:3,tokens:1}],attributedTokens:5},
  ],
};
vi.mock("../src/store/runtime",()=>({
  navigate:()=>{},
  api:{sessionRequests:async()=>view,sessionTrace:async()=>({steps:[{
    at:"2026-01-01T00:00:00Z",boundary:"send",summary:"已清理的发送记录",incomplete:true,
  }]})},
}));

const {default:RequestInspect}=await import("../src/screens/RequestInspect");
const {useChatStore}=await import("../src/store/stores");

afterEach(()=>cleanup());

describe("request inspect screen",()=>{
  test("without an open session it asks for one",()=>{
    useChatStore.setState({session:undefined});
    const {getByText,queryByText}=render(<RequestInspect/>);
    expect(getByText(/先打开一个会话/)).toBeTruthy();
    expect(queryByText(/请求检查/)).toBeTruthy();
  });

  test("shows boundary notes and groups requests with attempts",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText,findAllByText}=render(<RequestInspect/>);
    await waitFor(()=>expect(findByText(/记录不完整/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button",{name:"页面说明"}));
    expect(getByText(/发送前观察/)).toBeTruthy();
    expect(await findByText(/记录不完整/)).toBeTruthy();
    expect(getByText("运行轨迹")).toBeTruthy();
    expect(getByText(/服务商是否收到/)).toBeTruthy();
    expect(getByText(/仅本次运行捕获/)).toBeTruthy();
    // unsent provider-side fields are marked as not observable
    expect(getByText(/未发送字段/)).toBeTruthy();
    // two distinct chat requests plus one compaction boundary, counted in the request list only
    const list=within(document.querySelector(".prompt-list") as HTMLElement);
    expect((await list.findAllByText(/请求 \d/)).length).toBe(3);
    expect(getByText(/压缩摘要边界/)).toBeTruthy();
    // the retried request shows two attempts
    expect(getByText(/2 次尝试/)).toBeTruthy();
    // parts are labelled
    expect((await findAllByText("请求参数")).length).toBeGreaterThan(0);
    expect(getByText("系统提示词 · 前导")).toBeTruthy();
    // truncation is surfaced (truncation also makes the part irreducible)
    expect(getByText(/已截断/)).toBeTruthy();
    // the compaction boundary is irreducible on its own, even when short
    expect(getByText("不可还原")).toBeTruthy();
    // reply association
    expect((await findAllByText("已关联回复")).length).toBe(2);
    // context occupancy: per-part estimate and the provider's real report are juxtaposed, estimate never mistaken for billing
    expect(getByText(/上下文占用/)).toBeTruthy();
    expect(getByText(/实测：输入 120/)).toBeTruthy();
    expect(getByText(/不可归属：116/)).toBeTruthy();
    expect(getByText(/逐段只是估算/)).toBeTruthy();
    // compare feature: two request selects and a per-source diff of the two newest requests
    expect(getByText(/比较差异/)).toBeTruthy();
    expect(document.querySelectorAll(".req-compare-selects select").length).toBe(2);
    // r2 (base) has a system:preamble part that the compaction boundary (target) lacks, so it is listed as removed
    expect(document.querySelector(".req-diff-block .req-diff-head em.removed")).toBeTruthy();
    // params text differs between the two, so a changed block with removed and added lines appears
    expect(document.querySelector(".req-diff-block .req-diff-removed")).toBeTruthy();
    expect(document.querySelector(".req-diff-block .req-diff-added")).toBeTruthy();
  });

  test("is read-only: only a refresh button, no mutation controls",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,queryByText}=render(<RequestInspect/>);
    await findByText(/记录不完整/);
    fireEvent.click(screen.getByRole("button",{name:"页面说明"}));
    expect(screen.getByText(/发送前观察/)).toBeTruthy();
    expect(queryByText("关闭")).toBeNull();
    expect(queryByText("开启")).toBeNull();
    expect(queryByText(/恢复/)).toBeNull();
  });
});
