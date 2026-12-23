import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import type {LabAttempt, LabBatch, LabBatchesState} from "../src/domain/apps";
import type {LabOutcome} from "../src/domain/labReport";

const apiMock = vi.hoisted(() => ({labPreviewTicket: vi.fn()}));
vi.mock("../src/store/runtime", () => ({api: apiMock, navigate: vi.fn()}));

const {LabBatchesPanel} = await import("../src/screens/LabBatches");

const attempt = (patch: Partial<LabAttempt> & {id: string}): LabAttempt => ({
  questionIndex: 0, sample: "bookmarks", repeatIndex: 0, startDirectory: "/lab/start",
  phase: "preparing", rating: {state: "unrated"}, ...patch,
});
const batch = (id: string, status: LabBatch["status"], attempts: LabAttempt[], extra: Partial<LabBatch> = {}): LabBatch => ({
  format: 1, labRoot: "/lab", batchId: id, owner: "owner", mode: "mock",
  limits: {maxRequests: 20, maxTokens: 1000000, timeoutMs: 120000},
  questions: [{sample: "bookmarks", repeats: 1, startDirectory: "/lab/start"}],
  attempts, status, transitions: [], createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z", ...extra,
});

const outcome: LabOutcome = {attemptId: "t-check", sample: "bookmarks", repeatIndex: 0, stage: "started", delivered: true, qualified: false, reason: "check-failed", reasonLabel: "必检未通过"};

function fixture(): LabBatchesState {
  return {
    batches: [
      batch("run-1", "running", [attempt({id: "r1", phase: "running", trialId: "trial-r1", claimedAt: new Date().toISOString(), live: {requests: 3, tokens: 1200, stage: "工具 bash", events: [{at: Date.now(), type: "tool_call", text: "调用 bash"}]}})], {transitions: [{at: new Date().toISOString(), attempt: "r1", phase: "running"}]}),
      batch("src-1", "complete", [
        attempt({id: "e1", phase: "done", trialId: "t-check"}),
        attempt({id: "e2", phase: "failed", sample: "signup", questionIndex: 1, repeatIndex: 1, stopReason: "timeout", trialId: "trial-e2"}),
        attempt({id: "e3", phase: "failed", repeatIndex: 2, stopReason: "request-limit"}),
        attempt({id: "e4", phase: "failed", repeatIndex: 3, stopReason: "token-limit"}),
        attempt({id: "e5", phase: "failed", repeatIndex: 4, stopReason: "error"}),
      ], {sourceBatchId: undefined}),
      batch("old-1", "stopped", [attempt({id: "o1", phase: "cancelled"})]),
    ],
    storage: {totalBytes: 4096, batches: {count: 3, bytes: 1200}, trials: {count: 2, bytes: 2000, frozenBytes: 1500}, otherBytes: 896},
  };
}

function props(overrides: Partial<Parameters<typeof LabBatchesPanel>[0]> = {}): Parameters<typeof LabBatchesPanel>[0] {
  return {
    batches: fixture(), error: "", notice: "", online: true, busy: false, filter: "all", onFilter: vi.fn(), onRefresh: vi.fn(),
    outcomesByBatch: {"src-1": {"t-check": outcome}},
    onRate: vi.fn(), onCopy: vi.fn(), onCleanup: vi.fn(), onReview: vi.fn(), onReport: vi.fn(), onStop: vi.fn(), ...overrides,
  };
}

beforeEach(() => {
  apiMock.labPreviewTicket.mockReset().mockImplementation(async (trialId: string) => ({
    ticket: `ticket-${trialId}`, url: `/api/apps/lab/preview/ticket-${trialId}/index.html`, expiresAt: "2099-01-01T00:00:00.000Z",
  }));
});
afterEach(cleanup);

test("批次视图：筛选与失败细分标签，已交付必检未过单列，进行中无评价入口", () => {
  const onFilter = vi.fn();
  const {rerender} = render(<LabBatchesPanel {...props({onFilter})}/>);
  const article = screen.getByText("src-1").closest("article") as HTMLElement;
  expect(within(article).getAllByText("失败 · 超时").length).toBeGreaterThan(0);
  expect(within(article).getAllByText("失败 · 超请求").length).toBeGreaterThan(0);
  expect(within(article).getAllByText("失败 · 超 Token").length).toBeGreaterThan(0);
  expect(within(article).getAllByText("失败 · 报错").length).toBeGreaterThan(0);
  expect(within(article).getByText("必检未过")).toBeTruthy();
  expect(within(article).getAllByText("完成").length).toBeGreaterThan(0);
  const running = screen.getByText("run-1").closest("article") as HTMLElement;
  expect(within(running).queryByRole("button", {name: "标可评"})).toBeNull();

  fireEvent.click(screen.getByRole("button", {name: /已结束/}));
  expect(onFilter).toHaveBeenCalledWith("ended");
  rerender(<LabBatchesPanel {...props({filter: "ended"})}/>);
  expect(screen.queryByText("run-1")).toBeNull();
  expect(screen.getByText("src-1")).toBeTruthy();
  expect(screen.getByText("old-1")).toBeTruthy();
  expect(screen.getByRole("button", {name: /已结束/}).getAttribute("aria-pressed")).toBe("true");
});

test("评价、再跑、盲评、报告各走各自回调；清理需二次确认", () => {
  const onRate = vi.fn(); const onCopy = vi.fn(); const onCleanup = vi.fn(); const onReview = vi.fn(); const onReport = vi.fn();
  render(<LabBatchesPanel {...props({onRate, onCopy, onCleanup, onReview, onReport})}/>);
  const article = () => screen.getByText("src-1").closest("article") as HTMLElement;
  fireEvent.click(within(article()).getAllByRole("button", {name: "标可评"})[0]!);
  expect(onRate).toHaveBeenCalledWith(expect.objectContaining({batchId: "src-1"}), expect.objectContaining({id: "e1"}));

  fireEvent.click(within(article()).getByRole("button", {name: "再跑"}));
  expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({batchId: "src-1"}));
  fireEvent.click(within(article()).getByRole("button", {name: "盲评"}));
  expect(onReview).toHaveBeenCalledWith(expect.objectContaining({batchId: "src-1"}));
  fireEvent.click(within(article()).getByRole("button", {name: "报告"}));
  expect(onReport).toHaveBeenCalledWith(expect.objectContaining({batchId: "src-1"}));

  fireEvent.click(within(article()).getByRole("button", {name: "清理"}));
  expect(onCleanup).not.toHaveBeenCalled();
  expect(within(article()).getByRole("button", {name: "确认清理"})).toBeTruthy();
  fireEvent.click(within(article()).getByRole("button", {name: "确认清理"}));
  expect(onCleanup).toHaveBeenCalledWith(expect.objectContaining({batchId: "src-1"}));
});

test("预览用统一弹窗与一次性票据：沙箱 allow-scripts、重置换帧、失败给出可读原因", async () => {
  const {container} = render(<LabBatchesPanel {...props()}/>);
  const article = screen.getByText("src-1").closest("article") as HTMLElement;
  const row = within(article).getByText("bookmarks #1").closest("li") as HTMLElement;
  fireEvent.click(within(row).getByRole("button", {name: "预览"}));
  await waitFor(() => expect(apiMock.labPreviewTicket).toHaveBeenCalledWith("t-check"));
  const dialog = await screen.findByRole("dialog", {name: "作品预览"});
  const frame = within(dialog).getByTitle("书签筛选与空态 · 第 1 次");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("src")).toBe("/api/apps/lab/preview/ticket-t-check/index.html");
  expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  fireEvent.click(within(dialog).getByRole("button", {name: "重置"}));
  const resetFrame = within(dialog).getByTitle("书签筛选与空态 · 第 1 次");
  expect(resetFrame).not.toBe(frame);
  expect(resetFrame.getAttribute("src")).toBe("/api/apps/lab/preview/ticket-t-check/index.html");
  fireEvent.click(within(dialog).getByRole("button", {name: "关闭"}));
  expect(screen.queryByRole("dialog", {name: "作品预览"})).toBeNull();
  expect(container.querySelector(".lab-batch-list")).toBeTruthy();

  apiMock.labPreviewTicket.mockRejectedValueOnce(new Error("无法预览：这个作品没有可预览的构建产物"));
  const rowAgain = within(article).getByText("bookmarks #1").closest("li") as HTMLElement;
  fireEvent.click(within(rowAgain).getByRole("button", {name: "预览"}));
  await screen.findByText(/无法预览：这个作品没有可预览的构建产物/);
  expect(screen.queryByRole("dialog", {name: "作品预览"})).toBeNull();
});

test("空状态与连接中断文案，加载中不误报为空", () => {
  render(<LabBatchesPanel {...props({batches: undefined})}/>);
  expect(screen.getByText("正在读取批次…")).toBeTruthy();
  expect(screen.queryByText("暂无匹配批次")).toBeNull();
  cleanup();
  render(<LabBatchesPanel {...props({batches: {batches: [], storage: fixture().storage}})}/>);
  expect(screen.getByText("暂无匹配批次")).toBeTruthy();
});

test("运行中批次：行内已用时/上限，展开阶段轨迹；停止需二次确认", () => {
  const onStop = vi.fn();
  render(<LabBatchesPanel {...props({onStop})}/>);
  const running = screen.getByText("run-1").closest("article") as HTMLElement;
  expect(within(running).getByText(/已用 \d+s · 请求 3\/20 · Token 1200\/1\.0M · 工具 bash/)).toBeTruthy();
  fireEvent.click(within(running).getByRole("button", {name: "bookmarks #1"}));
  expect(within(running).getByText(/阶段 运行/)).toBeTruthy();
  expect(within(running).getByText(/调用 bash/)).toBeTruthy();
  fireEvent.click(within(running).getByRole("button", {name: "停止"}));
  expect(onStop).not.toHaveBeenCalled();
  expect(within(running).getByRole("button", {name: "确认停止"})).toBeTruthy();
  fireEvent.click(within(running).getByRole("button", {name: "确认停止"}));
  expect(onStop).toHaveBeenCalledWith(expect.objectContaining({batchId: "run-1"}));
});
