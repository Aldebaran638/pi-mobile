import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import type {LabAttempt, LabBatch, LabBatchesState} from "../src/domain/apps";
import type {LabReportState} from "../src/domain/labReport";
import type {LabConfig} from "../src/domain/labSamples";
import {labSamples} from "../src/domain/labSamples";
import type {LabTrialState} from "../src/domain/labTrial";

const mocks = vi.hoisted(() => ({
  api: {
    labRead: vi.fn(), labWrite: vi.fn(), labBatches: vi.fn(), labTrial: vi.fn(), labTrialStart: vi.fn(),
    labReport: vi.fn(), labBatchAction: vi.fn(), labPreviewTicket: vi.fn(), labReviewSeal: vi.fn(),
  },
  navigate: vi.fn(),
}));
vi.mock("../src/store/runtime", () => ({api: mocks.api, navigate: mocks.navigate}));

const {useAuthStore} = await import("../src/store/stores");
const {default: Lab} = await import("../src/screens/Lab");

const writes: {action: "check" | "save"; config: LabConfig}[] = [];
const actions: Record<string, unknown>[] = [];
const previewTickets: string[] = [];
let configData: LabConfig;
let trialData: LabTrialState;
let batchesData: LabBatchesState;
let trialStartError = "";
let reportData: LabReportState;

const attempt = (patch: Partial<LabAttempt> & {id: string}): LabAttempt => ({
  questionIndex: 0, sample: "bookmarks", repeatIndex: 0, startDirectory: "/lab/start",
  phase: "preparing", rating: {state: "unrated"}, ...patch,
});

function makeBatch(id: string, status: LabBatch["status"], attempts: LabAttempt[], extra: Partial<LabBatch> = {}): LabBatch {
  return {
    format: 1, labRoot: "/lab", batchId: id, owner: "owner", mode: "real",
    limits: {maxRequests: 20, maxTokens: 1000000, timeoutMs: 600000},
    questions: [{sample: "bookmarks", repeats: 1, startDirectory: "/lab/start"}],
    attempts, status, transitions: [], createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z", ...extra,
  };
}

function makeConfig(): LabConfig {
  return {
    revision: "rev-11111111", provider: "intranet", repeat: 1, minutes: 10, requests: 20, tokens: 100000,
    questions: labSamples.map((sample, index) => ({sample: sample.id, selected: index === 0, generic: false, prompt: sample.prompt})),
  };
}

function makeTrial(extra: Partial<LabTrialState> = {}): LabTrialState {
  return {
    ready: true, problems: [], lastRun: null,
    plan: {
      sample: "bookmarks", title: "书签筛选与空态", prompt: labSamples[0]!.prompt, checkMode: "sample", repeats: 2, serial: true,
      model: {provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low"},
      skill: "minimalist-frontend-ui", constraints: ["frontend-rules.md"], image: "pi-mobile-lab:1",
      limits: {requests: 20, minutes: 10, tokens: 100000},
      total: {attempts: 2, requests: 40, minutes: 20, tokens: 200000},
    },
    ...extra,
  };
}

function makeReport(batchId: string): LabReportState {
  const program = {passed: 2, failed: 1, unknown: 0, missing: 4, judged: 3, passRate: 2 / 3, coverage: {judged: 3, unknown: 0, missing: 4, totalStarted: 7}};
  const human = {satisfied: 1, dissatisfied: 1, later: 0, pending: 5, judged: 2, satisfactionRate: 0.5, coverage: {judged: 2, later: 0, pending: 5, totalStarted: 7, revealed: true}};
  const call = (trialId: string, requestId: string, retry: boolean) => ({
    trialId, requestId, attempt: retry ? 2 : 1, model: "Muse-Glimmer-1.5-30B", provider: "intranet", status: 200, confirmed: true,
    failed: false, usageKnown: true, inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0,
    reasoningTokens: 0, totalTokens: 1500, durationMs: 120, retry, ...(retry ? {retriedFrom: "http-0"} : {}),
  });
  return {
    format: 1, batchId, generatedAt: "2026-12-23T00:00:00.000Z", planned: 7, notStarted: 0, prepareFailed: 0,
    started: 7, independentQualified: 1,
    rates: {independentQualified: 1 / 7, denominator: 7, qualifiedQuestionRate: 1},
    program, human,
    cost: {
      actualCalls: 2, knownCalls: 2, missingCalls: 0, breakdownMissingCalls: 0, missingTraceTrials: 0,
      failedCalls: 0, retryCalls: 1, blockedRequests: 0, compactionEvents: 0, totalTokensKnown: 3000,
      inputTokensKnown: 2000, outputTokensKnown: 1000, cacheReadTokensKnown: 0, cacheWriteTokensKnown: 0,
      reasoningTokensKnown: 0, failedTokensKnown: 0, durationMsKnown: 240, durationKnownCalls: 2,
      incomplete: false, incompleteReasons: [],
      tokensPerQualified: {value: 3000, qualified: 1, incomplete: false, note: "按已知 Token 总量除以独立合格数。"},
      note: "只统计能确认的已知用量。", calls: [call("t6", "http-1", false), call("t1", "http-2", true)],
    },
    byQuestion: [{
      sample: "bookmarks", title: "书签筛选与空态", planned: 7, notStarted: 0, prepareFailed: 0, started: 7,
      independentQualified: 1, rate: 1 / 7, program, human, reasons: [{code: "check-failed", label: "必检未通过", count: 1}],
    }],
    crossQuestion: {questionCount: 1, startedQuestions: 1, qualifiedQuestions: 1, qualifiedQuestionRate: 1, maxRepeats: 7, note: "单题重复只反映该题稳定性。"},
    reasons: [{code: "check-failed", label: "必检未通过", count: 1}, {code: "human-dissatisfied", label: "人工判断不满意", count: 1}],
    outcomes: [
      {attemptId: "t1", sample: "bookmarks", repeatIndex: 0, stage: "started", delivered: true, qualified: false, reason: "check-failed", reasonLabel: "必检未通过"},
      {attemptId: "a2", sample: "bookmarks", repeatIndex: 1, stage: "started", delivered: false, qualified: false, reason: "timeout", reasonLabel: "超过独立限时"},
      {attemptId: "a3", sample: "bookmarks", repeatIndex: 2, stage: "started", delivered: false, qualified: false, reason: "request-limit", reasonLabel: "超出请求次数上限"},
      {attemptId: "a4", sample: "bookmarks", repeatIndex: 3, stage: "started", delivered: false, qualified: false, reason: "token-limit", reasonLabel: "超出 Token 上限"},
      {attemptId: "a5", sample: "bookmarks", repeatIndex: 4, stage: "started", delivered: false, qualified: false, reason: "error", reasonLabel: "执行故障"},
      {attemptId: "t6", sample: "bookmarks", repeatIndex: 5, stage: "started", delivered: true, qualified: true},
      {attemptId: "t7", sample: "bookmarks", repeatIndex: 6, stage: "started", delivered: true, qualified: false, reason: "human-dissatisfied", reasonLabel: "人工判断不满意"},
    ],
    rules: {
      version: "lab-report-v1", checkScope: "通用检查与人工盲评",
      independentQualified: "限额内自主交付 + 必检通过 + 人工满意", programPass: "程序通过 ÷ 已明确判定", humanSatisfaction: "人工满意 ÷ 已明确判定", cost: "总消耗 ÷ 独立合格数",
    },
    definition: "独立合格定义", note: "独立合格率按实际交付保守计算。",
  };
}

function makeBatches(): LabBatchesState {
  const done = makeBatch("b-done", "complete", [
    attempt({id: "a1", repeatIndex: 0, phase: "done", trialId: "t1", rating: {state: "unrated"}}),
    attempt({id: "a2", repeatIndex: 1, phase: "failed", stopReason: "timeout"}),
    attempt({id: "a3", repeatIndex: 2, phase: "failed", stopReason: "request-limit"}),
    attempt({id: "a4", repeatIndex: 3, phase: "failed", stopReason: "token-limit"}),
    attempt({id: "a5", repeatIndex: 4, phase: "failed", stopReason: "error"}),
    attempt({id: "a6", repeatIndex: 5, phase: "done", trialId: "t6", rating: {state: "rated"}}),
    attempt({id: "a7", repeatIndex: 6, phase: "done", trialId: "t7", rating: {state: "unrated"}}),
  ]);
  const live = makeBatch("b-live", "running", [attempt({id: "b1", sample: "signup", questionIndex: 1, phase: "running"})]);
  return {
    batches: [done, live],
    storage: {totalBytes: 4096, batches: {count: 2, bytes: 1200}, trials: {count: 2, bytes: 2000, frozenBytes: 1500}, otherBytes: 896},
  };
}

beforeEach(() => {
  writes.length = 0; actions.length = 0; previewTickets.length = 0; trialStartError = "";
  configData = makeConfig(); trialData = makeTrial(); batchesData = makeBatches(); reportData = makeReport("b-done");
  useAuthStore.setState({connection: "online"});
  vi.mocked(mocks.navigate).mockReset();
  vi.mocked(mocks.api.labRead).mockReset().mockImplementation(async () => structuredClone(configData));
  vi.mocked(mocks.api.labWrite).mockReset().mockImplementation(async (action: "check" | "save", config: LabConfig) => {
    writes.push({action, config: structuredClone(config)});
    return action === "check" ? structuredClone(config) : {...structuredClone(config), revision: "saved-rev-2222"};
  });
  vi.mocked(mocks.api.labBatches).mockReset().mockImplementation(async () => structuredClone(batchesData));
  vi.mocked(mocks.api.labTrial).mockReset().mockImplementation(async () => structuredClone(trialData));
  vi.mocked(mocks.api.labTrialStart).mockReset().mockImplementation(async () => {
    if (trialStartError) throw new Error(trialStartError);
    return {started: true as const, batchId: "real-new-1"};
  });
  vi.mocked(mocks.api.labReport).mockReset().mockImplementation(async (batchId: string) => ({...structuredClone(reportData), batchId}));
  vi.mocked(mocks.api.labPreviewTicket).mockReset().mockImplementation(async (trialId: string) => {
    previewTickets.push(trialId);
    return {ticket: `ticket-${trialId}`, url: `/api/apps/lab/preview/ticket-${trialId}/index.html`, expiresAt: "2099-01-01T00:00:00.000Z"};
  });
  vi.mocked(mocks.api.labReviewSeal).mockReset().mockImplementation(async () => ({}) as never);
  vi.mocked(mocks.api.labBatchAction).mockReset().mockImplementation(async (payload: Record<string, unknown>) => {
    actions.push(payload);
    if (payload.action === "rate") {
      batchesData = {...batchesData, batches: batchesData.batches.map(row => row.batchId === payload.batchId ? {
        ...row, attempts: row.attempts.map(item => item.id === payload.attemptId ? {...item, rating: {state: payload.state === "rated" ? "rated" : "unrated"}} : item),
      } : row)};
      return {...structuredClone(batchesData), batch: batchesData.batches.find(row => row.batchId === payload.batchId)};
    }
    if (payload.action === "copy") {
      const copy = makeBatch("copy-1", "created", [attempt({id: "c1", phase: "preparing", sourceAttemptId: "a1"})], {sourceBatchId: String(payload.batchId)});
      batchesData = {...batchesData, batches: [copy, ...batchesData.batches]};
      return {...structuredClone(batchesData), batch: copy};
    }
    if (payload.action === "cleanup") {
      batchesData = {...batchesData, batches: batchesData.batches.filter(row => row.batchId !== payload.batchId)};
      return {...structuredClone(batchesData), cleanup: {removedBatch: String(payload.batchId), removedTrials: [], keptShared: ["trial-x"], freedBytes: 2048}};
    }
    throw new Error("unexpected action");
  });
});
afterEach(cleanup);

test("配置视图：限额与换算、题目默认折叠、题面改写后需确认通用检查、保存与恢复", async () => {
  const {container} = render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  expect(screen.getByRole("tab", {name: /配置/}).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByText("就绪 · 1/3 题 · MAX 1×")).toBeTruthy();
  expect((screen.getByRole("button", {name: "检查"}) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByRole("button", {name: "保存"})).toBeTruthy();
  expect(screen.getByRole("button", {name: "试跑"})).toBeTruthy();
  expect((screen.getByLabelText("Token") as HTMLInputElement).value).toBe("100000");
  expect(screen.getByText("100K")).toBeTruthy();
  expect(screen.getByText("rev rev-1111")).toBeTruthy();
  expect(container.querySelectorAll("article.lab-case")).toHaveLength(3);
  expect(screen.queryByLabelText("题面 书签筛选与空态")).toBeNull();

  fireEvent.click(screen.getByRole("button", {name: "模型渠道 intranet"}));
  expect(await screen.findByRole("dialog", {name: "模型渠道"})).toBeTruthy();
  expect(screen.getByText(/Muse-Glimmer-1\.5-30B · 思考 low/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: "模型渠道 intranet"}));

  fireEvent.click(screen.getByRole("button", {name: "约束 · 2"}));
  const constraints = await screen.findByRole("dialog", {name: "预设约束"});
  expect(within(constraints).getByText("minimalist-frontend-ui")).toBeTruthy();
  expect(within(constraints).getByText("frontend-rules.md")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", {name: "展开题目 书签筛选与空态"}));
  const prompt = screen.getByLabelText("题面 书签筛选与空态") as HTMLTextAreaElement;
  expect(prompt.value).toBe(labSamples[0]!.prompt);
  fireEvent.change(prompt, {target: {value: "只做书签标题搜索与空态"}});
  await waitFor(() => expect((screen.getByRole("button", {name: "保存"}) as HTMLButtonElement).disabled).toBe(true));
  expect(screen.getByRole("switch", {name: "确认通用检查 书签筛选与空态"}).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(screen.getByRole("switch", {name: "确认通用检查 书签筛选与空态"}));
  await waitFor(() => expect((screen.getByRole("button", {name: "保存"}) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.getByText("未保存 · 1/3 题 · MAX 1×")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: "保存"}));
  await waitFor(() => expect(writes.at(-1)?.action).toBe("save"));
  expect(writes.at(-1)?.config.questions[0]?.prompt).toBe("只做书签标题搜索与空态");
  await screen.findByText(/已保存 · rev saved-re/);

  fireEvent.click(screen.getByRole("button", {name: /题目菜单 书签筛选与空态/}));
  const menu = await screen.findByRole("menu", {name: "书签筛选与空态 操作"});
  fireEvent.click(within(menu).getByRole("menuitem", {name: "恢复题面"}));
  await waitFor(() => expect((screen.getByLabelText("题面 书签筛选与空态") as HTMLTextAreaElement).value).toBe(labSamples[0]!.prompt));

  fireEvent.change(screen.getByLabelText("次数"), {target: {value: "0"}});
  await screen.findByText("次数超出范围（1–20）");
  expect(screen.getByText("参数超出范围")).toBeTruthy();
  expect((screen.getByRole("button", {name: "检查"}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("次数"), {target: {value: "2"}});
  await screen.findByText("MAX 2× · 40 请求 · 20 分 · 200K Token");
});

test("题库筛选、全选、复制副本与删除副本；底部检查调用只读校验", async () => {
  render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  const bank = () => document.querySelector('section[aria-label="题库"]') as HTMLElement;
  const filters = within(screen.getByRole("group", {name: "难度筛选"}));
  fireEvent.click(filters.getByRole("button", {name: /L2/}));
  expect(document.querySelectorAll("article.lab-case")).toHaveLength(1);
  expect(screen.getByRole("button", {name: "展开题目 报名名额与撤销"})).toBeTruthy();
  fireEvent.click(filters.getByRole("button", {name: /全部/}));
  expect(document.querySelectorAll("article.lab-case")).toHaveLength(3);

  fireEvent.click(within(bank()).getByRole("button", {name: "全选"}));
  await screen.findByText("未保存 · 3/3 题 · MAX 3×");
  expect(screen.getAllByRole("checkbox").every(node => node.getAttribute("aria-checked") === "true")).toBe(true);
  fireEvent.click(within(bank()).getByRole("button", {name: "仅首题"}));
  await waitFor(() => expect(screen.getAllByRole("checkbox").filter(node => node.getAttribute("aria-checked") === "true")).toHaveLength(1));

  fireEvent.click(within(bank()).getByRole("button", {name: "复制题目"}));
  await screen.findByRole("button", {name: "展开题目 书签筛选与空态 · 副本 1"});
  expect(document.querySelectorAll("article.lab-case")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", {name: /题目菜单 书签筛选与空态 · 副本 1/}));
  const menu = await screen.findByRole("menu", {name: "书签筛选与空态 操作"});
  fireEvent.click(within(menu).getByRole("menuitem", {name: "删除副本"}));
  await waitFor(() => expect(document.querySelectorAll("article.lab-case")).toHaveLength(3));

  fireEvent.click(screen.getByRole("button", {name: "检查"}));
  await waitFor(() => expect(writes.at(-1)?.action).toBe("check"));
  await screen.findByText("参数有效，可保存");
  expect(actions).toHaveLength(0);
});

test("试跑确认：取消不发请求；底部试跑确认后只启动一次并切到批次并写提示", async () => {
  render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  fireEvent.click(screen.getByRole("tab", {name: /批次/}));
  const start = await screen.findByRole("button", {name: "开始试跑"});
  expect(screen.getByText("1 题 × 2 · 串行 · intranet")).toBeTruthy();
  fireEvent.click(start);
  const dialog = await screen.findByRole("dialog", {name: "确认真实试跑"});
  expect(within(dialog).getByText("目标题目")).toBeTruthy();
  expect(within(dialog).getByText("书签筛选与空态")).toBeTruthy();
  expect(within(dialog).getByText("模型线路")).toBeTruthy();
  expect(within(dialog).getByText("intranet · Muse-Glimmer-1.5-30B · 思考 low")).toBeTruthy();
  expect(within(dialog).getByText("预算上限")).toBeTruthy();
  expect(within(dialog).getByText("MAX 2× · 40 请求 · 20 分 · 200K Token")).toBeTruthy();
  expect(within(dialog).getByText("运行隔离")).toBeTruthy();
  expect(dialog.textContent).not.toMatch(/人工评价不会自动代填|未确认不会发起任何模型请求/);
  expect(mocks.api.labTrialStart).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", {name: "取消"}));
  await waitFor(() => expect(screen.queryByRole("dialog", {name: "确认真实试跑"})).toBeNull());
  expect(mocks.api.labTrialStart).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", {name: "试跑"}));
  const second = await screen.findByRole("dialog", {name: "确认真实试跑"});
  fireEvent.click(within(second).getByRole("button", {name: "确认开始真实试跑"}));
  await waitFor(() => expect(mocks.api.labTrialStart).toHaveBeenCalledTimes(1));
  await screen.findByText(/已创建批次 real-new-1/);
  expect(screen.queryByRole("dialog", {name: "确认真实试跑"})).toBeNull();
  expect(actions).toHaveLength(0);
});

test("试跑未就绪：写明原因并禁用两个开始入口", async () => {
  trialData = makeTrial({ready: false, problems: ["缺少 Skill：minimalist-frontend-ui（个人 Skill 目录）"]});
  render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  fireEvent.click(screen.getByRole("tab", {name: /批次/}));
  await screen.findByText(/缺少 Skill：minimalist-frontend-ui/);
  expect((screen.getByRole("button", {name: "开始试跑"}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", {name: "试跑"}) as HTMLButtonElement).disabled).toBe(true);
});

test("批次视图：失败细分标签、必检未过、筛选、预览沙箱、评价、再跑与清理二次确认", async () => {
  render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  fireEvent.click(screen.getByRole("tab", {name: /批次/}));
  const done = (await screen.findByText("b-done")).closest("article") as HTMLElement;
  for (const label of ["失败 · 超时", "失败 · 超请求", "失败 · 超 Token", "失败 · 报错", "必检未过"]) {
    expect(within(done).getAllByText(label).length).toBeGreaterThan(0);
  }
  const filterGroup = screen.getByRole("group", {name: "批次筛选"});
  fireEvent.click(within(filterGroup).getByRole("button", {name: /进行中/}));
  await waitFor(() => expect(screen.queryByText("b-done")).toBeNull());
  expect(screen.getByText("b-live")).toBeTruthy();
  fireEvent.click(within(filterGroup).getByRole("button", {name: /已结束/}));
  await waitFor(() => expect(screen.queryByText("b-live")).toBeNull());
  fireEvent.click(within(filterGroup).getByRole("button", {name: /^全部/}));
  await screen.findByText("b-live");

  const row = () => within(screen.getByText("b-done").closest("article") as HTMLElement).getByText("bookmarks #1").closest("li") as HTMLElement;
  fireEvent.click(within(row()).getByRole("button", {name: "预览"}));
  await waitFor(() => expect(previewTickets).toEqual(["t1"]));
  const dialog = await screen.findByRole("dialog", {name: "作品预览"});
  const frame = within(dialog).getByTitle("书签筛选与空态 · 第 1 次");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("src")).toBe("/api/apps/lab/preview/ticket-t1/index.html");
  fireEvent.click(within(dialog).getByRole("button", {name: "重置"}));
  const resetFrame = within(dialog).getByTitle("书签筛选与空态 · 第 1 次");
  expect(resetFrame).not.toBe(frame);
  fireEvent.click(within(dialog).getByRole("button", {name: "关闭"}));
  await waitFor(() => expect(screen.queryByRole("dialog", {name: "作品预览"})).toBeNull());

  fireEvent.click(within(row()).getByRole("button", {name: "标可评"}));
  await waitFor(() => expect(actions).toContainEqual({action: "rate", batchId: "b-done", attemptId: "a1", state: "rated"}));
  await screen.findByText("已标可评");
  expect(within(row()).getByRole("button", {name: "取消"})).toBeTruthy();

  const doneAgain = () => screen.getByText("b-done").closest("article") as HTMLElement;
  fireEvent.click(within(doneAgain()).getByRole("button", {name: "再跑"}));
  await waitFor(() => expect(actions).toContainEqual({action: "copy", batchId: "b-done"}));
  await screen.findByText(/已复制为 copy-1（未启动）/);

  fireEvent.click(within(doneAgain()).getByRole("button", {name: "清理"}));
  expect(within(doneAgain()).getByRole("button", {name: "确认清理"})).toBeTruthy();
  expect(actions.filter(action => action.action === "cleanup")).toHaveLength(0);
  fireEvent.click(within(doneAgain()).getByRole("button", {name: "确认清理"}));
  await waitFor(() => expect(actions).toContainEqual({action: "cleanup", batchId: "b-done", confirm: true}));
  await screen.findByText(/保留共享成果 1 项/);
  expect(screen.queryByText("b-done")).toBeNull();
});

test("报告视图：四格 KPI 可点、结果分类筛选、批次切换、调用明细默认折叠与复制不启动", async () => {
  render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  fireEvent.click(screen.getByRole("tab", {name: /报告/}));
  await screen.findAllByText("1/7");
  expect(screen.queryByRole("button", {name: "检查"})).toBeNull();
  expect(screen.queryByRole("button", {name: "保存"})).toBeNull();
  expect(screen.queryByRole("button", {name: "试跑"})).toBeNull();
  const outcomesList = () => document.querySelector(".lab-outcomes") as HTMLElement;
  expect(within(outcomesList()).getByText("独立合格")).toBeTruthy();
  expect(within(outcomesList()).getByText("必检未过")).toBeTruthy();
  expect(within(outcomesList()).getByText("人工未过")).toBeTruthy();
  expect(within(outcomesList()).getByText("未交付 · 超时")).toBeTruthy();
  expect(within(outcomesList()).getByText("未交付 · 超请求")).toBeTruthy();
  expect(within(outcomesList()).getByText("未交付 · 超 Token")).toBeTruthy();
  expect(within(outcomesList()).getByText("未交付 · 报错")).toBeTruthy();

  const kpis = document.querySelector(".lab-kpis") as HTMLElement;
  const kpiQual = within(kpis).getByRole("button", {name: /独立合格/});
  const kpiHuman = within(kpis).getByRole("button", {name: /人工满意/});
  const kpiProgram = within(kpis).getByRole("button", {name: /自动通过/});
  const kpiCost = within(kpis).getByRole("button", {name: /合格成本/});
  expect(screen.getByText("3000 Token")).toBeTruthy();
  fireEvent.click(kpiQual);
  await waitFor(() => expect(kpiQual.getAttribute("aria-pressed")).toBe("true"));
  expect(within(outcomesList()).queryByText("必检未过")).toBeNull();
  expect(within(outcomesList()).getAllByText("独立合格")).toHaveLength(1);
  fireEvent.click(kpiQual);
  await waitFor(() => expect(kpiQual.getAttribute("aria-pressed")).toBe("false"));
  expect(within(outcomesList()).getByText("必检未过")).toBeTruthy();

  fireEvent.click(kpiHuman);
  await waitFor(() => expect(within(outcomesList()).getAllByText("人工未过")).toHaveLength(1));
  expect(within(outcomesList()).queryByText("独立合格")).toBeNull();
  fireEvent.click(kpiHuman);
  fireEvent.click(kpiProgram);
  await waitFor(() => expect(kpiProgram.getAttribute("aria-pressed")).toBe("true"));
  expect(within(outcomesList()).getByText("独立合格")).toBeTruthy();
  expect(within(outcomesList()).getByText("人工未过")).toBeTruthy();
  expect(within(outcomesList()).queryByText("必检未过")).toBeNull();
  fireEvent.click(kpiProgram);

  const callsToggle = screen.getByRole("button", {name: /调用明细（2）/});
  expect(callsToggle.getAttribute("aria-expanded")).toBe("false");
  const callsWrap = document.getElementById("lab-report-calls")!.closest(".collapse-wrap")!;
  expect(callsWrap.classList.contains("open")).toBe(false);
  fireEvent.click(callsToggle);
  await waitFor(() => expect(callsToggle.getAttribute("aria-expanded")).toBe("true"));
  expect(callsWrap.classList.contains("open")).toBe(true);
  expect(screen.getByText("http-1")).toBeTruthy();
  expect(screen.getByText(/1500 Token · 重试/)).toBeTruthy();
  fireEvent.click(callsToggle);
  await waitFor(() => expect(callsToggle.getAttribute("aria-expanded")).toBe("false"));

  fireEvent.click(kpiCost);
  await waitFor(() => expect(kpiCost.getAttribute("aria-pressed")).toBe("true"));
  fireEvent.click(kpiCost);

  const batchGroup = screen.getByRole("group", {name: "切换批次"});
  fireEvent.click(within(batchGroup).getByRole("button", {name: "b-live"}));
  await waitFor(() => {
    const reportCalls = vi.mocked(mocks.api.labReport).mock.calls.map(args => args[0]);
    expect(reportCalls.at(-1)).toBe("b-live");
  });
  await waitFor(() => expect(within(screen.getByRole("group", {name: "切换批次"})).getByRole("button", {name: "b-live"}).getAttribute("aria-pressed")).toBe("true"));
  fireEvent.click(screen.getByRole("button", {name: "再跑"}));
  await waitFor(() => expect(actions).toContainEqual({action: "copy", batchId: "b-live"}));
  await screen.findByText(/已复制为 copy-1（未启动）/);
  expect(mocks.api.labTrialStart).not.toHaveBeenCalled();
});

test("重连恢复批次只读刷新：筛选与滚动保留，不触发任何写动作", async () => {
  const {container} = render(<Lab/>);
  await screen.findByText("MAX 1× · 20 请求 · 10 分 · 100K Token");
  fireEvent.click(screen.getByRole("tab", {name: /批次/}));
  await screen.findByText("b-done");
  const filterGroup = screen.getByRole("group", {name: "批次筛选"});
  fireEvent.click(within(filterGroup).getByRole("button", {name: /已结束/}));
  expect(screen.queryByText("b-live")).toBeNull();
  const list = container.querySelector<HTMLElement>(".lab-batch-list")!;
  list.scrollTop = 120;
  act(() => { useAuthStore.setState({connection: "offline"}); });
  act(() => { useAuthStore.setState({connection: "online"}); });
  await waitFor(() => expect(mocks.api.labBatches).toHaveBeenCalledTimes(2));
  await screen.findByText("b-done");
  expect(container.querySelector(".lab-batch-list")).toBe(list);
  expect(list.scrollTop).toBe(120);
  expect(within(filterGroup).getByRole("button", {name: /已结束/}).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("b-live")).toBeNull();
  expect(actions).toHaveLength(0);
  expect(writes).toHaveLength(0);
});
