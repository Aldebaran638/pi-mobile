import {expect,test} from "vitest";
import {buildRequestBill} from "../src/domain/requestBill";

const fullUsage = {
  input: 100, output: 30, cacheRead: 40, cacheWrite: 10, reasoning: 12, totalTokens: 180,
  cost: {input: 0.1, output: 0.06, cacheRead: 0.004, cacheWrite: 0.005, total: 0.169, totalFromProvider: false},
};

test("完整 usage 归一化 Token、费用、估算来源与缓存命中率",()=>{
  const bill=buildRequestBill(fullUsage,"stop");
  expect(bill.status).toBe("normal");
  expect(bill.tokens).toEqual({input:100,output:30,cacheRead:40,cacheWrite:10,reasoning:12,total:180});
  expect(bill.cost).toEqual({input:0.1,output:0.06,cacheRead:0.004,cacheWrite:0.005,total:0.169,source:"estimate"});
  expect(bill.cacheHitRate).toBeCloseTo(40/150,6);
});

test("服务商账单来源与状态映射",()=>{
  const provider=buildRequestBill({...fullUsage,cost:{...fullUsage.cost,totalFromProvider:true}},"stop");
  expect(provider.cost.source).toBe("provider");
  expect(buildRequestBill(fullUsage,"length").status).toBe("length");
  expect(buildRequestBill(fullUsage,"aborted").status).toBe("interrupted");
  expect(buildRequestBill(fullUsage,"error").status).toBe("failed");
  expect(buildRequestBill(fullUsage,"toolUse").status).toBe("normal");
  expect(buildRequestBill({input:1,output:1,cacheRead:0,cacheWrite:0}).status).toBe("normal");
  expect(buildRequestBill(undefined,undefined,undefined).status).toBe("unrecorded");
});

test("缺失字段留空不补 0；分母缺失或为 0 时命中率为空",()=>{
  const missing=buildRequestBill({},"stop");
  expect(missing.tokens).toEqual({input:null,output:null,cacheRead:null,cacheWrite:null,reasoning:null,total:null});
  expect(missing.cost).toEqual({input:null,output:null,cacheRead:null,cacheWrite:null,total:null,source:null});
  expect(missing.cacheHitRate).toBeNull();
  const partial=buildRequestBill({input:100},"error");
  expect(partial.status).toBe("failed");
  expect(partial.tokens).toEqual({input:100,output:null,cacheRead:null,cacheWrite:null,reasoning:null,total:null});
  expect(partial.cacheHitRate).toBeNull();
  const zero=buildRequestBill({input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0},"stop");
  expect(zero.tokens.input).toBe(0);
  expect(zero.tokens.total).toBe(0);
  expect(zero.cacheHitRate).toBeNull();
  const noReasoning=buildRequestBill({input:1,output:1,cacheRead:0,cacheWrite:0},"stop");
  expect(noReasoning.tokens.reasoning).toBeNull();
  expect(noReasoning.cacheHitRate).toBe(0);
});

test("合计缺失时只在四个分项齐全时相加；推理不重复计入；非法值按缺失处理",()=>{
  const bill=buildRequestBill({input:100,output:50,cacheRead:10,cacheWrite:5,reasoning:20,
    cost:{input:1,output:2,cacheRead:3,cacheWrite:4,totalFromProvider:false}},"stop");
  expect(bill.tokens.total).toBe(165);
  expect(bill.cost.total).toBe(10);
  expect(bill.cost.source).toBe("estimate");
  const illegal=buildRequestBill({input:-5,output:Number.NaN,cacheRead:Number.POSITIVE_INFINITY,cacheWrite:"12"},"stop");
  expect(illegal.tokens).toEqual({input:null,output:null,cacheRead:null,cacheWrite:null,reasoning:null,total:null});
  expect(illegal.cacheHitRate).toBeNull();
  expect(buildRequestBill({cost:{totalFromProvider:false}},"stop").cost.source).toBeNull();
  expect(buildRequestBill({},undefined,"上游错误").status).toBe("failed");
});
