// 工具反馈页：顶部总开关默认关、按状态筛选、逐条采纳/忽略/重开/删除（二次确认），每次动作带修订号并重新拉取。
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import type {ToolFeedbackPool} from "../src/domain/apps";

let pool: ToolFeedbackPool = {
	revision: "r1",
	enabled: false,
	items: [
		{id: "a", text: "grep 缺上下文行数参数", status: "open", at: 1_700_000_000_000, tool: "grep", kind: "missing-param", cwd: "/repo/alpha"},
		{id: "b", text: "edit 的说明可以更短", status: "accepted", at: 1_700_000_100_000, tool: "edit", kind: "unclear-description"},
		{id: "c", text: "多一个多余步骤", status: "ignored", at: 1_700_000_200_000},
	],
};
const calls: {enabled?: boolean; action?: string; id?: string; revision?: string}[] = [];
vi.mock("../src/store/runtime", () => ({
	api: {
		toolFeedback: async () => structuredClone(pool),
		toolFeedbackSet: async (payload: {enabled?: boolean; action?: "accept" | "ignore" | "reopen" | "delete"; id?: string; revision?: string}) => {
			calls.push(payload);
			if (typeof payload.enabled === "boolean") pool = {...pool, enabled: payload.enabled, revision: `r${calls.length}`};
			else if (payload.action === "delete") pool = {...pool, items: pool.items.filter(item => item.id !== payload.id), revision: `r${calls.length}`};
			else if (payload.action === "accept" || payload.action === "ignore" || payload.action === "reopen") {
				const status = payload.action === "accept" ? "accepted" : payload.action === "ignore" ? "ignored" : "open";
				pool = {...pool, items: pool.items.map(item => item.id === payload.id ? {...item, status} : item), revision: `r${calls.length}`};
			}
			return structuredClone(pool);
		},
	},
}));
vi.mock("../src/store/stores", () => ({notify: vi.fn()}));

const {default: Feedback} = await import("../src/screens/Feedback");
const {notify} = await import("../src/store/stores");

afterEach(() => {
	cleanup();
	calls.length = 0;
	vi.clearAllMocks();
	pool = {
		revision: "r1",
		enabled: false,
		items: [
			{id: "a", text: "grep 缺上下文行数参数", status: "open", at: 1_700_000_000_000, tool: "grep", kind: "missing-param", cwd: "/repo/alpha"},
			{id: "b", text: "edit 的说明可以更短", status: "accepted", at: 1_700_000_100_000, tool: "edit", kind: "unclear-description"},
			{id: "c", text: "多一个多余步骤", status: "ignored", at: 1_700_000_200_000},
		],
	};
});

describe("工具反馈页", () => {
	test("默认关闭：开关显示关、说明写清两边都撤下，列表仍能看全部记录", async () => {
		render(<Feedback/>);
		await waitFor(() => expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy());
		const toggle = screen.getByRole("switch", {name: "允许 AI 提交工具反馈"});
		expect(toggle.getAttribute("aria-checked")).toBe("false");
		expect(screen.getByText(/已关闭：模型看不到提醒/)).toBeTruthy();
		// 三条都在（全局一份，不跟会话走）。
		expect(screen.getByText("edit 的说明可以更短")).toBeTruthy();
		expect(screen.getByText("多一个多余步骤")).toBeTruthy();
		// 状态画在行上：色点带可读标签，已处理的文字变淡。
		expect(screen.getByLabelText("待处理")).toBeTruthy();
		expect(screen.getAllByLabelText("已采纳").length).toBeGreaterThan(0);
	});

	test("点开关打开后立即生效并重新拉取，文案变成已打开", async () => {
		render(<Feedback/>);
		await waitFor(() => expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy());
		fireEvent.click(screen.getByRole("switch", {name: "允许 AI 提交工具反馈"}));
		await waitFor(() => expect(calls).toContainEqual({enabled: true}));
		await waitFor(() => expect(screen.getByText(/已打开：每轮提醒模型/)).toBeTruthy());
		expect(screen.getByRole("switch", {name: "允许 AI 提交工具反馈"}).getAttribute("aria-checked")).toBe("true");
	});

	test("筛选按状态收窄，计数都在", async () => {
		render(<Feedback/>);
		await waitFor(() => expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy());
		fireEvent.click(within(screen.getByRole("group", {name: "按状态筛选"})).getByRole("button", {name: /待处理/}));
		expect(screen.queryByText("edit 的说明可以更短")).toBeNull();
		expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy();
		fireEvent.click(within(screen.getByRole("group", {name: "按状态筛选"})).getByRole("button", {name: /已采纳/}));
		expect(screen.getByText("edit 的说明可以更短")).toBeTruthy();
		expect(screen.queryByText("grep 缺上下文行数参数")).toBeNull();
	});

	test("采纳/忽略/重开/删除各走一次动作：删除要二次确认，动作带当前修订号", async () => {
		render(<Feedback/>);
		await waitFor(() => expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy());
		const openRow = screen.getByText("grep 缺上下文行数参数").closest("li")!;
		fireEvent.click(within(openRow).getByRole("button", {name: "采纳"}));
		await waitFor(() => expect(calls).toContainEqual({action: "accept", id: "a", revision: "r1"}));

		// 采纳后该条已处理：接受操作换成「重开」。
		const acceptedRow = await waitFor(() => screen.getByText("grep 缺上下文行数参数").closest("li")!);
		await waitFor(() => expect(within(acceptedRow).getByRole("button", {name: "重开"})).toBeTruthy());
		fireEvent.click(within(acceptedRow).getByRole("button", {name: "重开"}));
		await waitFor(() => expect(calls.some(call => call.action === "reopen" && call.id === "a")).toBeTruthy());

		// 删除要确认：第一下只出确认与取消，不发请求；再点「确认删除」才发。
		const row = screen.getByText("edit 的说明可以更短").closest("li")!;
		await waitFor(() => expect(within(row).getByRole<HTMLButtonElement>("button", {name: "删除"}).disabled).toBe(false));
		fireEvent.click(within(row).getByRole("button", {name: "删除"}));
		expect(calls.some(call => call.action === "delete")).toBe(false);
		await waitFor(() => expect(within(row).getByRole("button", {name: "确认删除"})).toBeTruthy());
		fireEvent.click(within(row).getByRole("button", {name: "取消"}));
		expect(calls.some(call => call.action === "delete")).toBe(false);
		fireEvent.click(within(row).getByRole("button", {name: "删除"}));
		fireEvent.click(within(row).getByRole("button", {name: "确认删除"}));
		await waitFor(() => expect(calls.some(call => call.action === "delete" && call.id === "b")).toBeTruthy());
		await waitFor(() => expect(screen.queryByText("edit 的说明可以更短")).toBeNull());
	});

	test("动作失败给出可读提示，不清空列表", async () => {
		const {api} = await import("../src/store/runtime");
		const original = api.toolFeedbackSet;
		api.toolFeedbackSet = async () => { throw new Error("反馈已变化，请刷新后再试"); };
		try {
			render(<Feedback/>);
			await waitFor(() => expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy());
			fireEvent.click(within(screen.getByText("grep 缺上下文行数参数").closest("li")!).getByRole("button", {name: "忽略"}));
			await waitFor(() => expect(notify).toHaveBeenCalledWith("反馈已变化，请刷新后再试"));
			expect(screen.getByText("grep 缺上下文行数参数")).toBeTruthy();
		} finally {
			api.toolFeedbackSet = original;
		}
	});
});
