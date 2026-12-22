import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import type {LabTrialState} from "../src/domain/labTrial";

vi.mock("../src/store/runtime", () => ({api: {labTrial: vi.fn(), labTrialStart: vi.fn()}, navigate: vi.fn()}));
const {api,navigate} = await import("../src/store/runtime");
const {useAuthStore} = await import("../src/store/stores");
const {default:LabTrial} = await import("../src/screens/LabTrial");

function fixture(patch: Partial<LabTrialState> = {}): LabTrialState {
  return {
    ready: true, problems: [],
    plan: {
      sample: "bookmarks", title: "书签筛选与空态", prompt: "按标题搜索书签", checkMode: "sample", repeats: 2, serial: true,
      model: {provider: "qwen-lan", id: "Qwen3.8-27B", thinking: "low"},
      skill: "minimalist-frontend-ui", constraints: ["frontend-rules.md"], image: "pi-mobile-lab:1",
      limits: {requests: 20, minutes: 10, tokens: 100000},
      total: {attempts: 2, requests: 40, minutes: 20, tokens: 200000},
    },
    lastRun: null, ...patch,
  };
}

beforeEach(() => {
  useAuthStore.setState({connection: "online"});
  vi.mocked(api.labTrial).mockReset().mockImplementation(async () => fixture());
  vi.mocked(api.labTrialStart).mockReset().mockImplementation(async () => ({started: true as const, batchId: "real-abc123"}));
  vi.mocked(navigate).mockReset();
});
afterEach(cleanup);

test("打开页面只读取设置：一题两次串行、预算与线路写明，不发起任何启动", async () => {
  render(<LabTrial/>);
  await screen.findByText(/题目：书签筛选与空态/);
  expect(screen.getByText(/最坏总计：2 次 · 40 请求 · 20 分钟 · 200000 Token · 只走 qwen-lan（Qwen3.8-27B，思考 low）/)).toBeTruthy();
  expect(screen.getByText(/1 题 × 2 次 · 串行/)).toBeTruthy();
  expect(screen.getByText(/Skill：minimalist-frontend-ui · 约束：frontend-rules.md/)).toBeTruthy();
  expect(api.labTrial).toHaveBeenCalledTimes(1);
  expect(api.labTrialStart).not.toHaveBeenCalled();
});

test("必须明确确认后才发起：取消不发请求，确认后提交一次并刷新", async () => {
  let release: ((value: {started: true; batchId: string}) => void) | undefined;
  vi.mocked(api.labTrialStart).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
  render(<LabTrial/>);
  const start = await screen.findByRole("button", {name: "开始真实试跑…"});
  fireEvent.click(start);
  expect(screen.getByText(/将实际向内网 qwen-lan（Qwen3.8-27B）发起请求/)).toBeTruthy();
  expect(api.labTrialStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name: "取消"}));
  expect(screen.queryByRole("button", {name: "确认开始真实试跑"})).toBeNull();
  expect(api.labTrialStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name: "开始真实试跑…"}));
  fireEvent.click(screen.getByRole("button", {name: "确认开始真实试跑"}));
  await waitFor(() => expect(api.labTrialStart).toHaveBeenCalledTimes(1));
  release?.({started: true, batchId: "real-abc123"});
  await screen.findByText(/已创建批次 real-abc123/);
  expect(api.labTrial).toHaveBeenCalledTimes(2);
});

test("未就绪时写明原因并禁用；最近一次的结果把实测与人工评价分开，未评照实显示", async () => {
  vi.mocked(api.labTrial).mockImplementation(async () => fixture({
    ready: false, problems: ["缺少 Skill：minimalist-frontend-ui（个人 Skill 目录）"],
    lastRun: {
      batchId: "real-1", mode: "real", status: "complete",
      measured: {started: 2, delivered: 1, failed: 1, cancelled: 0, pending: 0},
      human: {rated: 0, unrated: 2, reviewState: "none", judged: 0, later: 0, pending: 0},
    },
  }));
  render(<LabTrial/>);
  await screen.findByText(/缺少 Skill：minimalist-frontend-ui/);
  expect((screen.getByRole("button", {name: "开始真实试跑…"}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/实测：已启动 2\/2 · 交付 1 · 失败 1 · 取消 0 · 未启动 0/)).toBeTruthy();
  expect(screen.getByText(/人工评价（单列）：已评 0 · 未评 2 · 未封批/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: "逐件盲评"}));
  expect(navigate).toHaveBeenCalledWith({screen: "lab-review", batchId: "real-1"});
  fireEvent.click(screen.getByRole("button", {name: "成绩报告"}));
  expect(navigate).toHaveBeenCalledWith({screen: "lab-report", batchId: "real-1"});
});
