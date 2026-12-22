import {cleanup,render,screen,within} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import AiUsageScreen from "../src/screens/AiUsage";

const usage={coverage:{firstAt:"2026-12-15T00:00:00.000Z",lastAt:"2026-12-16T10:00:00.000Z"},
  days:[{date:"2026-12-15",requests:3,input:1500,output:400,cacheRead:100,cacheWrite:0,total:2000},
    {date:"2026-12-16",requests:2,input:500,output:100,cacheRead:0,cacheWrite:0,total:600}],
  hours:Array.from({length:24},(_,h)=>({hour:h,requests:h===9?5:0,total:h===9?2600:0})),
  models:[{provider:"qwen-lan",model:"M1",requests:4,input:1800,output:450,cacheRead:0,cacheWrite:0,total:2250},
    {provider:"openai",model:"M1",requests:1,input:200,output:50,cacheRead:0,cacheWrite:0,total:250}],
  purposes:{chat:{requests:5,input:2000,output:500,cacheRead:100,cacheWrite:0,total:2600}},
  unknown:{requests:1,noUsage:1,interrupted:0},
  totalKnown:{requests:5,input:2000,output:500,cacheRead:100,cacheWrite:0,total:2600},
  records:{total:5,page:1,pageSize:50,items:[]},
  unattributed:{requests:2,providers:["openai"],firstAt:"2026-12-01T00:00:00.000Z",lastAt:"2026-12-02T00:00:00.000Z"}};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

test("合计、每天与按模型拆分，未知与未归类单列",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json(usage));
  render(<AiUsageScreen/>);
  await screen.findByText("12-15");
  const overview=within(screen.getByText("合计").closest(".cp-box")!);
  expect(overview.getAllByRole("definition").map(el=>el.textContent)).toEqual(["5","2k","500","100","0","3k"]);
  // 首屏四窗口汇总来自全量数据: 今天、近 7 天、近 30 天、累计。
  expect(await screen.findByText("今天")).toBeTruthy();
  expect(screen.getByText("近 7 天")).toBeTruthy();
  expect(screen.getByText("近 30 天")).toBeTruthy();
  expect(screen.getAllByText("3k").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("12-15")).toBeTruthy();
  expect(screen.getByText("qwen-lan/M1")).toBeTruthy();
  expect(screen.getByText("openai/M1")).toBeTruthy();
  expect(screen.getByText(/不计入合计/)).toBeTruthy();
  expect(screen.getByText(/不混入总数/)).toBeTruthy();
});

test("没有记录时不显示假数据",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({coverage:{firstAt:null,lastAt:null},days:[],hours:Array.from({length:24},(_,h)=>({hour:h,requests:0,total:0})),models:[],purposes:{},
    unknown:{requests:0,noUsage:0,interrupted:0},totalKnown:{requests:0,input:0,output:0,cacheRead:0,cacheWrite:0,total:0},
    records:{total:0,page:1,pageSize:50,items:[]},unattributed:{requests:0,providers:[],firstAt:null,lastAt:null}}));
  render(<AiUsageScreen/>);
  await screen.findByText("这段时间没有已记录的调用。");
  expect(screen.getByText("暂无记录")).toBeTruthy();
});

test("筛选控件不能被 label 包住，标签用 for 关联：包起来手机点一次会开又关",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json(usage));
  const {container}=render(<AiUsageScreen/>);
  await screen.findByText("12-15");
  for(const field of container.querySelectorAll(".usage-field")){
    const label=field.querySelector("label")!;
    const control=field.querySelector("input,select")!;
    expect(control.closest("label")).toBeNull();
    expect(label.getAttribute("for")).toBe(control.id);
  }
  const selects=[...container.querySelectorAll<HTMLSelectElement>(".usage-field select")];
  expect(selects).toHaveLength(2);
  expect(selects[0]?.tagName).toBe("SELECT");
});
