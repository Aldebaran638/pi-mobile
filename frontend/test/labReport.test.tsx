import {useState} from "react";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import type {LabBatch, LabBatchActionState} from "../src/domain/apps";
import type {LabReportState} from "../src/domain/labReport";

const mocks = vi.hoisted(() => ({api: {labReport: vi.fn(), labBatchAction: vi.fn()}, navigate: vi.fn()}));
vi.mock("../src/store/runtime", () => ({api: mocks.api, navigate: mocks.navigate}));

const {useAuthStore} = await import("../src/store/stores");
const {LabReportBody, default: LabReport} = await import("../src/screens/LabReport");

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
      failedCalls: 0, retryCalls: 1, blockedRequests: 0, compactionEvents: 0, totalTokensKnown: 10000,
      inputTokensKnown: 6200, outputTokensKnown: 3800, cacheReadTokensKnown: 700, cacheWriteTokensKnown: 50,
      reasoningTokensKnown: 100, failedTokensKnown: 0, durationMsKnown: 490, durationKnownCalls: 2,
      incomplete: false, incompleteReasons: [],
      tokensPerQualified: {value: 5000, qualified: 2, incomplete: false, note: "按已知 Token 总量除以独立合格数。"},
      note: "只统计已知用量。",
      calls: [
        {trialId: "trial-a", requestId: "http-1", attempt: 1, model: "Muse-Glimmer-1.5-30B", provider: "intranet", status: 200, confirmed: true, failed: false, usageKnown: true, inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, totalTokens: 1500, durationMs: 120, retry: false},
        {trialId: "trial-b", requestId: "http-2", attempt: 2, model: "Muse-Glimmer-1.5-30B", provider: "intranet", status: 200, confirmed: true, failed: false, usageKnown: true, inputTokens: 2500, outputTokens: 1500, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, totalTokens: 4000, durationMs: 370, retry: true, retriedFrom: "http-1"},
      ],
    },
    byQuestion: [
      {sample: "signup", title: "报名名额与撤销", planned: 1, notStarted: 0, prepareFailed: 0, started: 1, independentQualified: 0, rate: 0, program: program(0, 1, 0, 0, 1), human: human(0, 1, 0, 0, 1), reasons: [{code: "human-dissatisfied", label: "人工判断不满意", count: 1}]},
      {sample: "bookmarks", title: "书签筛选与空态", planned: 3, notStarted: 0, prepareFailed: 0, started: 3, independentQualified: 2, rate: 2 / 3, program: program(2, 1, 0, 0, 3), human: human(2, 1, 0, 0, 3), reasons: [{code: "check-failed", label: "必检未通过", count: 1}]},
    ],
    crossQuestion: {questionCount: 2, startedQuestions: 2, qualifiedQuestions: 1, qualifiedQuestionRate: 0.5, maxRepeats: 3, note: "单题多次重复只反映该题的稳定性。"},
    reasons: [{code: "human-dissatisfied", label: "人工判断不满意", count: 1}, {code: "check-failed", label: "必检未通过", count: 1}],
    outcomes: [
      {attemptId: "trial-a", sample: "bookmarks", repeatIndex: 0, stage: "started", delivered: true, qualified: true},
      {attemptId: "trial-b", sample: "bookmarks", repeatIndex: 1, stage: "started", delivered: true, qualified: false, reason: "check-failed", reasonLabel: "必检未通过"},
      {attemptId: "trial-c", sample: "bookmarks", repeatIndex: 2, stage: "started", delivered: true, qualified: false, reason: "human-dissatisfied", reasonLabel: "人工判断不满意"},
      {attemptId: "trial-d", sample: "signup", repeatIndex: 0, stage: "started", delivered: false, qualified: false, reason: "timeout", reasonLabel: "超过独立限时"},
      {attemptId: "trial-e", sample: "bookmarks", repeatIndex: 0, stage: "not-started", delivered: false, qualified: false},
    ],
    rules: {
      version: "lab-report-v1", checkScope: "通用检查与人工盲评",
      independentQualified: "限额内自主交付 + 必检通过 + 人工满意", programPass: "程序通过 ÷ 已明确判定", humanSatisfaction: "人工满意 ÷ 已明确判定", cost: "总消耗 ÷ 独立合格数",
    },
    definition: "独立合格 = 限额内自主交付且必检通过且人工满意。", note: "独立合格率按实际交付保守计算。",
    ...overrides,
  };
}

const batch = (batchId: string): LabBatch => ({
  format: 1, labRoot: "/lab", batchId, owner: "o", mode: "real",
  limits: {maxRequests: 20, maxTokens: 1000000, timeoutMs: 120000}, questions: [],
  attempts: [], status: "complete", transitions: [], createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z",
});

let report: LabReportState;
const actionCalls: Record<string, unknown>[] = [];
beforeEach(() => {
  report = fixture(); actionCalls.length = 0; mocks.navigate.mockReset();
  useAuthStore.setState({connection: "online"});
  mocks.api.labReport.mockReset().mockImplementation(async (batchId: string) => ({...structuredClone(report), batchId}));
  mocks.api.labBatchAction.mockReset().mockImplementation(async (payload: Record<string, unknown>) => {
    actionCalls.push(payload);
    return {batches: [], storage: {totalBytes: 0, batches: {count: 0, bytes: 0}, trials: {count: 0, bytes: 0, frozenBytes: 0}, otherBytes: 0}, batch: batch("copy-1")} as LabBatchActionState;
  });
});
afterEach(cleanup);

test("报告：独立合格/人工满意/自动通过/合格成本与分母，筛选只在本地不重发", async () => {
  render(<LabReportBody batchId="b1" online batches={[batch("b1"), batch("b2")]} onReview={vi.fn()}/>);
  await screen.findAllByText("2/5");
  expect(screen.getAllByText("3/4").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("5000 Token")).toBeTruthy();
  expect(screen.getByText("规则 lab-report-v1 · 计划 6 · 未启动 1 · 准备失败 0")).toBeTruthy();
  expect(screen.getByText(/跨题 1\/2 · 已知 Token 10000/)).toBeTruthy();
  expect(mocks.api.labReport).toHaveBeenCalledTimes(1);
  expect(actionCalls).toHaveLength(0);

  const outcomes = () => document.querySelector(".lab-outcomes") as HTMLElement;
  expect(within(outcomes()).getByText("独立合格")).toBeTruthy();
  expect(within(outcomes()).getByText("必检未过")).toBeTruthy();
  expect(within(outcomes()).getByText("人工未过")).toBeTruthy();
  expect(within(outcomes()).getByText("未交付 · 超时")).toBeTruthy();
  expect(within(outcomes()).getByText("未交付 · 未启动")).toBeTruthy();

  const sampleGroup = screen.getByRole("group", {name: "按题筛选"});
  fireEvent.click(within(sampleGroup).getByRole("button", {name: /报名名额与撤销/}));
  await waitFor(() => expect(screen.getAllByText("0/1").length).toBeGreaterThan(0));
  expect(mocks.api.labReport).toHaveBeenCalledTimes(1);
  expect(within(sampleGroup).getByRole("button", {name: /报名名额与撤销/}).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(within(sampleGroup).getByRole("button", {name: "全部"}));
  const outcomeGroup = screen.getByRole("group", {name: "结果筛选"});
  fireEvent.click(within(outcomeGroup).getByRole("button", {name: "独立合格"}));
  expect(within(outcomes()).getByText("独立合格")).toBeTruthy();
  expect(within(outcomes()).queryByText("必检未过")).toBeNull();
  fireEvent.click(within(outcomeGroup).getByRole("button", {name: "未合格"}));
  expect(within(outcomes()).queryByText("独立合格")).toBeNull();
  expect(within(outcomes()).getByText("未交付 · 超时")).toBeTruthy();
  expect(mocks.api.labReport).toHaveBeenCalledTimes(1);
});

test("再跑只复制批次不自动启动；调用明细默认折叠可平滑展开", async () => {
  const onCopied = vi.fn();
  render(<LabReportBody batchId="b1" online onReview={vi.fn()} onCopied={onCopied}/>);
  await screen.findAllByText("2/5");
  const toggle = screen.getByRole("button", {name: /调用明细（2）/});
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  const wrap = document.getElementById("lab-report-calls")!.closest(".collapse-wrap")!;
  expect(wrap.classList.contains("open")).toBe(false);
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
  expect(wrap.classList.contains("open")).toBe(true);
  expect(screen.getByText("http-1")).toBeTruthy();
  expect(screen.getByText(/4000 Token · 重试/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: "再跑"}));
  await waitFor(() => expect(actionCalls).toEqual([{action: "copy", batchId: "b1"}]));
  await screen.findByText(/已复制为 copy-1（未启动）/);
  expect(onCopied).toHaveBeenCalledTimes(1);
  expect(mocks.api.labReport).toHaveBeenCalledTimes(1);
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
  render(<LabReportBody batchId="b1" online onReview={vi.fn()}/>);
  await screen.findByText(/用量记录不完整：1 次实际调用缺少用量或响应/);
  expect(screen.getAllByText("不可计算").length).toBeGreaterThan(0);
  expect(mocks.api.labReport).toHaveBeenCalledTimes(1);
});

test("读取失败显示原因与重试；独立报告页保留返回与刷新", async () => {
  mocks.api.labReport.mockRejectedValueOnce(new Error("盲评揭晓后才能汇总成绩"));
  const {rerender} = render(<LabReportBody batchId="b1" online onReview={vi.fn()}/>);
  await screen.findByText("盲评揭晓后才能汇总成绩");
  fireEvent.click(screen.getByRole("button", {name: "重试"}));
  await screen.findAllByText("2/5");
  rerender(<LabReport batchId="b1"/>);
  await screen.findByText("实验报告");
  expect(screen.getByRole("button", {name: "返回批次"})).toBeTruthy();
});

test("盲评未揭晓读报告失败时仍可从顶部切换批次", async () => {
  mocks.api.labReport.mockImplementation(async (batchId: string) => {
    if (batchId === "sealed") throw new Error("盲评揭晓后才能汇总成绩");
    return {...structuredClone(fixture()), batchId};
  });
  function Harness(){
    const [batchId, setBatchId] = useState("sealed");
    return <LabReportBody batchId={batchId} online batches={[batch("sealed"), batch("b1")]} onSelectBatch={setBatchId} onReview={vi.fn()}/>;
  }
  render(<Harness/>);
  await screen.findByText("盲评揭晓后才能汇总成绩");
  const pills = screen.getByRole("group", {name: "切换批次"});
  fireEvent.click(within(pills).getByRole("button", {name: "b1"}));
  await screen.findAllByText("2/5");
  expect(within(screen.getByRole("group", {name: "切换批次"})).getByRole("button", {name: "b1"}).getAttribute("aria-pressed")).toBe("true");
});
