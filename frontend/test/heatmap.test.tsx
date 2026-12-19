import {cleanup,render,screen} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import Heatmap,{buildRecords,buildYear} from "../src/components/usage/Heatmap";
import type {UsageDay} from "../src/domain/apps";

const pad=(n:number)=>String(n).padStart(2,"0");
afterEach(cleanup);
const key=(d:Date)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const day=(offset:number,total=100,requests=1):UsageDay=>{
  const d=new Date();d.setDate(d.getDate()-offset);
  return {date:key(d),requests,input:total-output(),output:output(),cacheRead:0,cacheWrite:0,total};
  function output(){return 40;}
};

test("buildYear 周一起始、53 周封顶、闰年与周一元旦",()=>{
  // 2026-01-01 是周四, 前导 3 天属于 2025 年。
  const weeks=buildYear(2026,[{date:"2026-12-31",requests:1,input:0,output:0,cacheRead:0,cacheWrite:0,total:5}],2026);
  expect(weeks.length).toBe(53);
  expect(weeks.flat().length).toBe(371);
  expect(weeks[0]?.[0]?.date).toBe("2025-12-29");
  const last=weeks.flat().find(c=>c.date==="2026-12-31");
  expect(last?.checked).toBe(true);
  expect(last?.total).toBe(5);
  // 2024 闰年且元旦周一: 同样 53 周封顶。
  expect(buildYear(2024,[],2024).length).toBe(53);
  expect(buildYear(2024,[],2024).flat().length).toBe(371);
  // 2029 平年且元旦周一: 年末落在新的周一, 仍是 53 周。
  expect(buildYear(2029,[],2029).flat().length).toBe(371);
});

describe("buildRecords",()=>{
  test("当前连续从今天数起, 昨天断今天有也算一天",()=>{
    const days=[day(0),day(1),day(2)];
    const r=buildRecords(days,[],[]);
    expect(r.currentStreak).toBe(3);
    expect(r.longestStreak).toBe(3);
    expect(r.activeDays).toBe(3);
  });
  test("今天没有时从昨天数, 空数据全零且无峰值",()=>{
    const days=[day(1),day(2)];
    const r=buildRecords(days,[],[]);
    expect(r.currentStreak).toBe(2);
    expect(r.longestStreak).toBe(2);
    const none=buildRecords([],[],[]);
    expect(none.currentStreak).toBe(0);
    expect(none.longestStreak).toBe(0);
    expect(none.peakDay).toBeNull();
    expect(none.topHour).toBeNull();
    expect(none.topModel).toBeNull();
  });
  test("峰值、常用时段与最常用模型取已知最大值",()=>{
    const days=[day(0,10),day(3,90),day(5,30)];
    const hours=[{hour:0,requests:1,total:10},{hour:9,requests:7,total:80},{hour:23,requests:2,total:5}];
    const models=[{provider:"a",model:"m",total:500,requests:9},{provider:"b",model:"m",total:20,requests:1}];
    const r=buildRecords(days,hours,models);
    expect(r.peakDay?.date).toBe(day(3).date);
    expect(r.topHour?.hour).toBe(9);
    expect(r.topModel?.model).toBe("m");
    expect(r.longestStreak).toBe(1);
  });
});

test("Heatmap 渲染格子并可选中",()=>{
  const weeks=buildYear(2029,[{date:"2029-06-01",requests:1,input:60,output:40,cacheRead:0,cacheWrite:0,total:100}],2029);
  const pick=vi.fn();
  render(<Heatmap weeks={weeks} metric="total" onPick={pick} selected={null}/>);
  const cells=screen.getAllByRole("gridcell");
  expect(cells).toHaveLength(371);
  const cell=screen.getByRole("gridcell",{name:"2029-06-01 用量 100"});
  expect(cell.className).toContain("lv");
  cell.click();
  expect(pick).toHaveBeenCalledTimes(1);
});
