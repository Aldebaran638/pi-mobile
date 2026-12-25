import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, expect, test, vi} from "vitest";
import type {LabTrialState} from "../src/domain/labTrial";
import {LabTrialConfirm, LabTrialStrip} from "../src/screens/LabTrial";

afterEach(cleanup);

function fixture(patch: Partial<LabTrialState> = {}): LabTrialState {
  return {
    ready: true, problems: [],
    plan: {
      sample: "bookmarks", title: "书签筛选与空态", prompt: "按标题搜索书签", checkMode: "sample", repeats: 2, serial: true,
      model: {provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low"},
      skill: "minimalist-frontend-ui", constraints: ["frontend-rules.md"], image: "pi-mobile-lab:1",
      limits: {requests: 20, minutes: 10, tokens: 100000},
      total: {attempts: 2, requests: 40, minutes: 20, tokens: 200000},
    },
    lastRun: null, ...patch,
  };
}

test("试跑条：一题两次串行、真实预算与最近批次，未确认不产生任何请求", () => {
  const onStart = vi.fn();
  render(<LabTrialStrip state={fixture({lastRun: {
    batchId: "real-1", mode: "real", status: "complete",
    measured: {started: 2, delivered: 1, failed: 1, cancelled: 0, pending: 0},
    human: {rated: 0, unrated: 2, reviewState: "none", judged: 0, later: 0, pending: 0},
  }})} error="" online busy={false} onStart={onStart}/>);
  expect(screen.getByText("1 题 × 2 · 串行 · intranet")).toBeTruthy();
  expect(screen.getByText("书签筛选与空态")).toBeTruthy();
  expect(screen.getByText("MAX 2× · 40 请求 · 200K Token")).toBeTruthy();
  expect(screen.getByText("最近 real-1 · 已完成")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: "开始试跑"}));
  expect(onStart).toHaveBeenCalledTimes(1);
});

test("未就绪时写明原因并禁用开始；连接中断显示等待", () => {
  const {rerender} = render(<LabTrialStrip state={fixture({ready: false, problems: ["缺少 Skill：minimalist-frontend-ui"]})}
    error="" online busy={false} onStart={vi.fn()}/>);
  expect(screen.getByText("缺少 Skill：minimalist-frontend-ui")).toBeTruthy();
  expect((screen.getByRole("button", {name: "开始试跑"}) as HTMLButtonElement).disabled).toBe(true);
  rerender(<LabTrialStrip state={undefined} error="" online={false} busy={false} onStart={vi.fn()}/>);
  expect(screen.getByText("连接中断，稍后自动重试")).toBeTruthy();
});

test("确认弹窗：写清目标、模型、最坏预算与不代填，取消与确认各走各的", () => {
  const onClose = vi.fn();
  const onConfirm = vi.fn();
  render(<LabTrialConfirm open plan={fixture().plan ?? undefined} busy={false} error="" onClose={onClose} onConfirm={onConfirm}/>);
  const dialog = screen.getByRole("dialog", {name: "确认真实试跑"});
  expect(within(dialog).getByText("目标题目")).toBeTruthy();
  expect(within(dialog).getByText("书签筛选与空态")).toBeTruthy();
  expect(within(dialog).getByText("intranet · Muse-Glimmer-1.5-30B · 思考 low")).toBeTruthy();
  expect(within(dialog).getByText("MAX 2× · 40 请求 · 20 分 · 200K Token")).toBeTruthy();
  expect(within(dialog).getByText("每次独立沙盒，交付即冻结")).toBeTruthy();
  expect(dialog.textContent).not.toMatch(/人工评价不会自动代填|未确认不会发起任何模型请求/);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", {name: "取消"}));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", {name: "确认开始真实试跑"}));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
