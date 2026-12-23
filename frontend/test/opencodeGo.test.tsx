import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import OpenCodeGo from "../src/screens/OpenCodeGo";
import {parseRoute} from "../src/domain/sessionRouter";
import {quotaFixture} from "./quotaFixture";

const snapshot={signedIn:true,product:"go",termEndsAt:"2027-01-23T05:21:36.000Z",cancelAtPeriodEnd:false,resumability:"renewing",fetchedAt:"2026-12-23T06:30:00.000Z",
  meters:[
    {key:"fiveHour",startsAt:"2026-12-23T06:00:00.000Z",resetsAt:"2026-12-23T11:00:00.000Z",limitMicroCents:1200000000,usedMicroCents:300000000},
    {key:"week",startsAt:"2026-12-21T00:00:00.000Z",resetsAt:"2026-12-28T00:00:00.000Z",limitMicroCents:3000000000,usedMicroCents:0},
    {key:"month",startsAt:null,resetsAt:"2027-01-23T05:21:36.000Z",limitMicroCents:6000000000,usedMicroCents:1500000000},
  ],
  activity:{startsAt:"2026-12-23T05:21:36.000Z",daily:[
    {date:"2026-12-23",costMicroCents:45000000,tokens:12345,requests:7},
  ]}};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

test("读取缓存快照并在手动同步后重读，不再自动轮询",async()=>{
  const calls:string[]=[];
  vi.stubGlobal("fetch",async(url:string)=>{
    calls.push(url);
    if(url==="/api/apps/quota/refresh")return Response.json({quota:quotaFixture(),result:{status:"refreshed",message:"已同步 OpenCode 额度"}});
    return Response.json(snapshot);
  });
  const {container}=render(<OpenCodeGo/>);
  await screen.findByText("OpenCode Go");
  expect(container.querySelector("progress")).toBeNull();
  expect(screen.getByText("自动续费中")).toBeTruthy();
  const fiveHour=within(screen.getByLabelText("5 小时额度"));
  expect(fiveHour.getByText("75%")).toBeTruthy();
  expect(fiveHour.getByText("剩余")).toBeTruthy();
  expect(screen.getByText("已用 $3.00 / $12.00 额度")).toBeTruthy();
  expect(screen.getByText("已用 $0.00 / $30.00 额度")).toBeTruthy();
  expect(screen.getByText("2026-12-23")).toBeTruthy();
  expect(screen.getByText("7 次 · 12k Token")).toBeTruthy();
  expect(calls).toEqual(["/api/apps/opencode-go"]);
  fireEvent.click(screen.getByRole("button",{name:"同步额度"}));
  await waitFor(()=>expect(calls).toContain("/api/apps/quota/refresh"));
  await screen.findByText("已同步 OpenCode 额度");
  await waitFor(()=>expect(calls.filter(url=>url==="/api/apps/opencode-go")).toHaveLength(2));
});

test("signed out and failed requests have clear states",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({signedIn:false,reason:"missing",error:"还没登录 OpenCode Console。",meters:[],fetchedAt:"2026-12-23T06:30:00.000Z"}));
  render(<OpenCodeGo/>);
  await screen.findByText("未登录");
  expect(screen.getByText(/npx @opencode\/console@latest login/)).toBeTruthy();
  cleanup();
  let fail=true;
  vi.stubGlobal("fetch",async()=>{if(fail)throw Error("offline");return Response.json(snapshot);});
  render(<OpenCodeGo/>);
  await screen.findByRole("alert");
  fail=false;
  fireEvent.click(screen.getByRole("button",{name:"重试"}));
  await screen.findByText("OpenCode Go");
});

test("route and hourly/unknown meters do not fake a percentage",async()=>{
  expect(parseRoute(new URL("https://example.test/#/opencode-go"))).toEqual({screen:"opencode-go"});
  vi.stubGlobal("fetch",async()=>Response.json({...snapshot,meters:[{key:"fiveHour",startsAt:null,resetsAt:null,limitMicroCents:0,usedMicroCents:0}]}));
  render(<OpenCodeGo/>);
  const meter=within(await screen.findByLabelText("5 小时额度"));
  expect(meter.queryByText(/%$/)).toBeNull();
  expect(meter.getByText("未知")).toBeTruthy();
});
