// 待审计划入口：固定图标常驻，待审时亮点，点击发 plan-review 切入审阅（不自动弹窗）。
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const sent: unknown[] = [];
vi.mock("../src/store/runtime", () => ({
	send: (message: unknown) => { sent.push(message); return true; },
	submitPrompt: () => {},
	refreshSession: () => {},
	api: { fileUrl: () => "" },
}));

const { Composer } = await import("../src/components/composer/Composer");
const { setDraft, useAuthStore, useChatStore, useNavigationStore } = await import("../src/store/stores");

const file = "/tmp/review-session.jsonl";
function setup(reviews: number) {
	setDraft(file, { text: "", files: [], bang: 0 });
	useChatStore.setState({
		session: { open: true, sessionTitle: "t", streaming: false, compacting: false, model: null, permissionMode: "ask", contextUsage: null, drift: false } as never,
		chat: { items: [], queue: { steering: [], followUp: [] }, streaming: false, serial: 0 } as never,
		pendingExecution: false,
	});
	useNavigationStore.setState({ statuses: { [file]: { phase: "ended", running: false, pending: { questions: 0, dialogs: 0, queue: 0, blocked: 0, reviews } } } });
	return render(<Composer sessionFile={file} />).container;
}

beforeEach(() => { sent.length = 0; useAuthStore.setState({ connection: "online" }); });
afterEach(() => { cleanup(); useNavigationStore.setState({ statuses: {} }); });

describe("审阅入口", () => {
	test("无待审时图标在固定槽位、无红点", () => {
		const c = setup(0);
		const btn = c.querySelector("#btn-review");
		expect(btn).not.toBeNull();
		expect(btn!.querySelector(".review-dot")).toBeNull();
		expect(c.querySelector("#btn-plan")).not.toBeNull();
	});
	test("待审时亮点，点击只发一次 plan-review", () => {
		const c = setup(1);
		const btn = c.querySelector<HTMLButtonElement>("#btn-review")!;
		expect(btn.querySelector(".review-dot")).not.toBeNull();
		fireEvent.click(btn);
		expect(sent).toEqual([{ type: "plan-review" }]);
	});
	test("挂载后待审状态翻转不崩（条件 Hook 回归）", () => {
		const c = setup(0);
		expect(c.querySelector(".review-dot")).toBeNull();
		act(() => {
			useNavigationStore.setState({ statuses: { [file]: { phase: "running", running: true, pending: { questions: 0, dialogs: 0, queue: 0, blocked: 0, reviews: 1 } } } });
		});
		expect(c.querySelector(".review-dot")).not.toBeNull();
		act(() => {
			useChatStore.setState({ pendingExecution: true });
			useNavigationStore.setState({ statuses: { [file]: { phase: "ended", running: false, pending: { questions: 0, dialogs: 0, queue: 0, blocked: 0, reviews: 0 } } } });
		});
		expect(c.querySelector(".review-dot")).not.toBeNull();
	});
	test("待审状态不改变计划开关的存在性", () => {
		const c = setup(1);
		expect(c.querySelector("#btn-plan")?.getAttribute("aria-label")).toBe("计划模式");
	});
});
