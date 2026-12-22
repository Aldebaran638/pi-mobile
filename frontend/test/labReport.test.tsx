import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import type {LabReportState} from "../src/domain/labReport";

const actionCalls: Array<Record<string, unknown>> = [];
const navigate = vi.fn();
let report: LabReportState;
vi.mock("../src/store/runtime", () => ({
  navigate: (...args: unknown[]) => navigate(...args),
  api: {labReport: vi.fn(), labBatchAction: vi.fn()},
}));
const {api} = await import("../src/store/runtime");
const {useAuthStore} = await import("../src/store/stores");
const {default:LabReport} = await import("../src/screens/LabReport");

const program = (passed: number, failed: number, unknown: number, missing: number, total: number) => ({
  passed, failed, unknown, missing, judged: passed + failed,
  passRate: passed + failed > 0 ? passed / (passed + failed) : null,
  coverage: {judged: passed + failed, unknown, missing, totalStarted: total},
});
const human = (satisfied: number, dissatisfied: number, later: number, pending: number, total: number, revealed = true) => ({
  satisfied, dissatisfied, later, pending, judged: satisfied + dissatisfied,
  satisfactionRate: satisfied + dissatisfied > 0 ? satisfied / (satisfied + dissatisfied) : null,
  coverage: {judged: satisfied + dissatisfied, later, pending, totalStarted: total, revealed},
});
function fixture(overrides: Partial<LabReportState> = {}): LabReportState {
  return {
    format: 1, batchId: "b1", generatedAt: "2026-12-23T00:00:00.000Z", planned: 6, notStarted: 1, prepareFailed: 0,
    started: 5, independentQualified: 2,
    rates: {independentQualified: 2 / 5, denominator: 5, qualifiedQuestionRate: 1 / 2},
    program: program(3, 1, 0, 1, 5),
    human: human(3, 1, 0, 1, 5),
    cost: {
      actualCalls: 2, knownCalls: 2, missingCalls: 0, breakdownMissingCalls: 0, missingTraceTrials: 0,
      failedCalls: 0, retryCalls: 1, blockedRequests: 0, compactionEvents: 0,
      totalTokensKnown: 10000, inputTokensKnown: 6200, outputTokensKnown: 3800, cacheReadTokensKnown: 700,
      cacheWriteTokensKnown: 50, reasoningTokensKnown: 100, failedTokensKnown: 0, durationMsKnown: 490, durationKnownCalls: 2,
      incomplete: false, incompleteReasons: [],
      tokensPerQualified: {value: 5000, qualified: 2, incomplete: false, note: "全部实际调用均有已知用量；按已知 Token 总量除以独立合格数。"},
      note: "只统计模型响应或已保存轨迹中能确认的已知用量与耗时；缺失调用不以零补齐，也不推断订阅额度或套餐余额。",
      calls: [
        {trialId: "trial-a",requestId:"http-1",attempt:1,model:"Qwen3.8-27B",provider:"qwen-lan",status:200,confirmed:true,failed:false,usageKnown:true,inputTokens:1000,outputTokens:500,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0,totalTokens:1500,durationMs:120,retry:false},
        {trialId: "trial-b",requestId:"http-2",attempt:2,model:"Qwen3.8-27B",provider:"qwen-lan",status:200,confirmed:true,failed:false,usageKnown:true,inputTokens:2500,outputTokens:1500,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0,totalTokens:4000,durationMs:370,retry:true,retriedFrom:"http-1"},
      ],
    },
    byQuestion: [
      {sample:"bookmarks",title:"书签筛选与空态",planned:3,notStarted:0,prepareFailed:0,started:3,independentQualified:2,rate:2/3,program:program(2,1,0,0,3),human:human(2,1,0,0,3),reasons:[{code:"check-failed",label:"必检未通过",count:1}]},
      {sample:"signup",title:"报名名额与撤销",planned:1,notStarted:0,prepareFailed:0,started:1,independentQualified:0,rate:0,program:program(0,1,0,0,1),human:human(0,1,0,0,1),reasons:[{code:"check-failed",label:"必检未通过",count:1}]},
    ],
    crossQuestion: {questionCount:2,startedQuestions:2,qualifiedQuestions:1,qualifiedQuestionRate:0.5,maxRepeats:3,note:"单题多次重复只反映该题的稳定性；跨题合格率按有执行的题目数计算，不按重复次数放大。"},
    reasons: [{code:"human-dissatisfied",label:"人工判断不满意",count:1},{code:"check-failed",label:"必检未通过",count:1}],
    outcomes: [
      {attemptId:"trial-a",sample:"bookmarks",repeatIndex:0,stage:"started",delivered:true,qualified:true},
      {attemptId:"trial-b",sample:"bookmarks",repeatIndex:1,stage:"started",delivered:true,qualified:true},
      {attemptId:"trial-c",sample:"bookmarks",repeatIndex:2,stage:"started",delivered:true,qualified:false,reason:"check-failed",reasonLabel:"必检未通过"},
      {attemptId:"trial-d",sample:"signup",repeatIndex:0,stage:"started",delivered:true,qualified:false,reason:"check-failed",reasonLabel:"必检未通过"},
      {attemptId:"trial-e",sample:"bookmarks",repeatIndex:0,stage:"not-started",delivered:false,qualified:false},
    ],
    rules: {
      version:"lab-report-v1",checkScope:"通用检查（隔离构建、关键交互、320/390/768 可见性与横向溢出）与人工盲评；某题专属断言在题面修改后失效，只采用通用检查与人工判断。",
      independentQualified:"限额内自主交付 + 必检通过 + 人工满意；分母为全部开始执行的试做数",
      programPass:"程序通过 ÷ 已有明确程序结论（passed/failed）的试做数；unknown、missing 与覆盖另列",
      humanSatisfaction:"人工满意 ÷ 已有明确人工判定（满意/不满意）的试做数；稍后评、未评与覆盖另列",
      cost:"按实际模型调用 requestId 去重累加已知 Token/耗时，失败与重试调用计入；总生产消耗 ÷ 独立合格数，零合格不做除零，缺失只报已知部分且不推断订阅额度",
    },
    definition:"独立合格 = 限额内自主交付且必检通过且人工满意；分母为全部开始执行的试做数。",
    note:"独立合格率按实际交付保守计算：准备失败与未启动单独列出；已启动后出现故障、中止、求助、超限或结果未知都不计为成功，并单独列出原因。",
    ...overrides,
  };
}
beforeEach(() => {
  actionCalls.length = 0;navigate.mockReset();
  report = fixture();
  useAuthStore.setState({connection:"online"});
  vi.mocked(api.labReport).mockReset().mockImplementation(async () => structuredClone(report));
  vi.mocked(api.labBatchAction).mockReset().mockImplementation(async (payload: Record<string, unknown>) => {
    actionCalls.push(payload);
    return {batches:[],storage:{totalBytes:0,batches:{count:0,bytes:0},trials:{count:0,bytes:0,frozenBytes:0},otherBytes:0},batch:{batchId:"copy-1",status:"created"}} as never;
  });
});
afterEach(cleanup);

test("报告展示独立合格/人工/程序分母与每份合格成本，筛选只在本地不重发请求", async () => {
  render(<LabReport batchId="b1"/>);
  await screen.findByText("2/5");
  expect(screen.getAllByText("3/4")).toHaveLength(2);
  expect(screen.getByText("5000 Token")).toBeTruthy();
  expect(screen.getByText(/已知 Token 10000/)).toBeTruthy();
  expect(screen.getByText(/跨题合格 1\/2 题/)).toBeTruthy();
  expect(screen.getByText(/规则 lab-report-v1/)).toBeTruthy();
  expect(vi.mocked(api.labReport)).toHaveBeenCalledTimes(1);
  expect(actionCalls).toHaveLength(0);

  fireEvent.click(screen.getByRole("button",{name:/报名名额与撤销：0\/1/}));
  await waitFor(() => expect(screen.getAllByText("0/1").length).toBeGreaterThan(0));
  expect(vi.mocked(api.labReport)).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button",{name:/报名名额与撤销：0\/1/}).getAttribute("aria-pressed")).toBe("true");
  const sampleGroup = screen.getByRole("group",{name:"按题筛选"});
  fireEvent.click(within(sampleGroup).getByRole("button",{name:/^全部/}));
  const outcomeGroup = screen.getByRole("group",{name:"结果筛选"});
  fireEvent.click(within(outcomeGroup).getByRole("button",{name:"独立合格"}));
  const rows = [...document.querySelectorAll(".lab-report-outcomes li")];
  expect(rows).toHaveLength(2);
  expect(rows.every(row => row.textContent?.includes("独立合格"))).toBe(true);
  expect(vi.mocked(api.labReport)).toHaveBeenCalledTimes(1);
});

test("复制再试只复制批次不自动启动，调用明细可展开查看", async () => {
  render(<LabReport batchId="b1"/>);
  await screen.findByText("2/5");
  fireEvent.click(screen.getByText(/调用明细（2）/));
  await screen.findByText("http-1");
  expect(screen.getByText(/4000 Token · 重试/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"复制再试"}));
  await screen.findByText(/已复制为 copy-1（未自动启动）/);
  expect(actionCalls).toEqual([{action:"copy",batchId:"b1"}]);
  expect(vi.mocked(api.labReport)).toHaveBeenCalledTimes(1);
});

test("缺失用量标不完整，零合格成本不可计算", async () => {
  report = fixture({
    independentQualified: 0,
    cost: {
      ...fixture().cost,
      incomplete: true, missingCalls: 1, knownCalls: 1, incompleteReasons: ["1 次实际调用缺少用量或响应"],
      tokensPerQualified: {value: null, qualified: 0, incomplete: true, note: "没有独立合格成果，每份合格成本不可计算（不做除零）。"},
    },
  });
  render(<LabReport batchId="b1"/>);
  await screen.findByText(/用量记录不完整：1 次实际调用缺少用量或响应/);
  expect(screen.getAllByText("不可计算").length).toBeGreaterThan(0);
  expect(vi.mocked(api.labReport)).toHaveBeenCalledTimes(1);
});
