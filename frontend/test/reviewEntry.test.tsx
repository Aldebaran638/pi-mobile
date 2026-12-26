// 待审计划入口：任务模式行里的文档图标，待审时亮点，点击发 plan-review；无待审且任务模式关闭时整行不渲染。
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const sent: unknown[] = [];
vi.mock("../src/store/runtime", () => ({
	send: (message: unknown) => { sent.push(message); return true; },
}));

const { TaskModeBar } = await import("../src/components/chat/TaskModeBar");

const board = (mode: string) => ({
	revision: "r1", mode, plan: undefined, run: undefined, project: [],
	pending: [], blocked: [], done: [], groups: [],
}) as never;

function setup(mode: string, reviewPending?: boolean) {
	return render(<TaskModeBar board={board(mode)} sessionFile="/tmp/s.jsonl" reviewPending={reviewPending} open={() => {}} />).container;
}

beforeEach(() => { sent.length = 0; });
afterEach(cleanup);

describe("审阅入口", () => {
	test("任务模式关且无待审时整行不渲染", () => {
		const c = setup("off", false);
		expect(c.querySelector(".task-mode-bar")).toBeNull();
	});
	test("无待审但任务模式开时图标常驻、无红点", () => {
		const c = setup("on", false);
		const btn = c.querySelector(".tmb-review");
		expect(btn).not.toBeNull();
		expect(btn!.querySelector(".review-dot")).toBeNull();
	});
	test("待审时亮点，点击只发一次 plan-review", () => {
		const c = setup("on", true);
		const btn = c.querySelector<HTMLButtonElement>(".tmb-review")!;
		expect(btn.querySelector(".review-dot")).not.toBeNull();
		fireEvent.click(btn);
		expect(sent).toEqual([{ type: "plan-review" }]);
	});
	test("仅待审（任务模式关）时行出现且只有审阅按钮", () => {
		const c = setup("off", true);
		expect(c.querySelector(".tmb-review")).not.toBeNull();
		expect(c.querySelector(".tmb-main")).toBeNull();
		expect(c.querySelector(".tmb-off")).toBeNull();
	});
	test("挂载后待审翻转不崩（条件 Hook 回归）", () => {
		const view = render(<TaskModeBar board={board("on")} sessionFile="/tmp/s.jsonl" reviewPending={false} open={() => {}} />);
		expect(view.container.querySelector(".review-dot")).toBeNull();
		act(() => { view.rerender(<TaskModeBar board={board("on")} sessionFile="/tmp/s.jsonl" reviewPending open={() => {}} />); });
		expect(view.container.querySelector(".review-dot")).not.toBeNull();
	});
});
