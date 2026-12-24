import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {afterEach, expect, test, vi} from "vitest";
import AiUsageScreen from "../src/screens/AiUsage";
import {quotaFixture, usageFixture} from "./quotaFixture";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stubFetch(overrides: {quota?: unknown; refreshResult?: {status: string; message: string}} = {}) {
	const calls: {url: string; method: string; body?: unknown}[] = [];
	const usage = usageFixture();
	vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
		const url = String(input);
		const method = init.method ?? "GET";
		calls.push({url, method, ...(init.body ? {body: JSON.parse(String(init.body))} : {})});
		if (url === "/api/apps/quota") return Response.json(overrides.quota ?? quotaFixture());
		if (url === "/api/apps/quota/refresh") return Response.json({quota: quotaFixture(), result: {status: "refreshed", message: overrides.refreshResult?.message ?? "已同步 OpenCode 额度"}});
		if (url.startsWith("/api/apps/aiusage/backfill")) return Response.json({started: true});
		if (url.startsWith("/api/apps/aiusage")) {
			if (url.includes("from=2026-12-15&to=2026-12-15")) return Response.json(usage);
			return Response.json(usage);
		}
		throw new Error(`unexpected request ${url}`);
	});
	return calls;
}

test("默认进入额度观测：窗口起点起的累计均速/ETA、折算与手动同步；进页面不自动请求上游", async () => {
	const calls = stubFetch();
	render(<AiUsageScreen/>);
	await screen.findByRole("button", {name: /额度/});
	const fiveHour = await screen.findByLabelText("5 小时额度");
	expect(within(fiveHour).getByText("75%")).toBeTruthy();
	expect(within(fiveHour).getByText("按均速重置前够用")).toBeTruthy();
	expect(within(fiveHour).getByText(/本期起 12-23/)).toBeTruthy();
	expect(within(fiveHour).getByText(/已过 .* · 均速 \$0\.30\/h/)).toBeTruthy();
	expect(within(fiveHour).getByText(/按均速 ETA 30\.0h/)).toBeTruthy();
	expect(within(fiveHour).getByText(/≈ 0\.12 美元\/M 等效 Token/)).toBeTruthy();
	expect((await screen.findAllByText("Cockpit GPT / Codex")).length).toBeGreaterThan(0);
	expect(screen.getAllByText("无限额").length).toBeGreaterThan(0);
	expect(screen.getAllByText("预留").length).toBeGreaterThan(0);
	expect(screen.getByText("5 小时 80%")).toBeTruthy();
	expect(calls.some(call => call.url === "/api/apps/quota/refresh")).toBe(false);
	expect(calls.some(call => call.url === "/api/apps/opencode-go")).toBe(false);
	expect(calls.some(call => call.url === "/api/apps/cockpit")).toBe(false);

	fireEvent.click(screen.getByRole("button", {name: /同步额度/}));
	await waitFor(() => expect(calls.some(call => call.url === "/api/apps/quota/refresh" && call.method === "POST")).toBe(true));
	await screen.findByText("已同步 OpenCode 额度");
	expect(calls.find(call => call.url === "/api/apps/quota/refresh")?.body).toEqual({channel: "opencode-go"});
});

test("未同步和熔断状态有明确原因；无新消耗或冷却中禁用同步", async () => {
	const quota = quotaFixture({
		opencode: {...quotaFixture().opencode, status: "never", observedAt: null, fetchedAt: null, product: undefined, meters: [], dirty: false, nextAllowedAt: null, breakerUntil: null, sampleCount: 0},
	});
	stubFetch({quota});
	const {unmount} = render(<AiUsageScreen/>);
	await screen.findByText("尚未同步");
	expect((screen.getByRole("button", {name: /同步额度/}) as HTMLButtonElement).disabled).toBe(false);
	unmount();

	const cooled = quotaFixture({
		opencode: {...quotaFixture().opencode, dirty: true, nextAllowedAt: "2099-01-01T00:00:00.000Z"},
	});
	stubFetch({quota: cooled});
	render(<AiUsageScreen/>);
	await screen.findByLabelText("5 小时额度");
	await waitFor(() => expect((screen.getByRole("button", {name: /同步额度/}) as HTMLButtonElement).disabled).toBe(true));
});

test("用量分区：四窗口汇总、已知用量拆分、筛选与未上报/未归类单列", async () => {
	stubFetch();
	const {container} = render(<AiUsageScreen/>);
	await screen.findByLabelText("5 小时额度");
	fireEvent.click(screen.getByRole("button", {name: "用量"}));
	await screen.findByText("已知用量");
	expect(screen.getByText("今天")).toBeTruthy();
	expect(screen.getByText("近 7 天")).toBeTruthy();
	expect(screen.getByText("近 30 天")).toBeTruthy();
	const overview = within(document.querySelector('section[aria-label="已知用量汇总"]') as HTMLElement);
	expect(overview.getByText("3k")).toBeTruthy();
	expect(overview.getByText(/另有 1 次无 Token/)).toBeTruthy();
	expect(overview.getByText(/未归类 2 次/)).toBeTruthy();

	const picks = [...container.querySelectorAll<HTMLButtonElement>(".usage-pick")];
	expect(picks.map(button => button.getAttribute("aria-label"))).toEqual(["开始日期", "结束日期", "服务商", "模型"]);
	expect(container.querySelectorAll(".usage-field input, .usage-field select")).toHaveLength(0);
	fireEvent.click(picks[2]!);
	const providerSheet = await screen.findByRole("dialog", {name: "服务商"});
	fireEvent.click(within(providerSheet).getByText("qwen-lan"));
	await waitFor(() => expect(picks[2]!.textContent).toContain("qwen-lan"));
	fireEvent.click(picks[3]!);
	const modelSheet = await screen.findByRole("dialog", {name: "模型"});
	expect(modelSheet.querySelectorAll(".choice-row")).toHaveLength(2);
	fireEvent.click(within(modelSheet).getByText("M1"));
	await waitFor(() => expect(picks[3]!.textContent).toContain("M1"));
});

test("打卡分区：年度热力图、连续纪录与点某天打开详情弹窗", async () => {
	stubFetch();
	render(<AiUsageScreen/>);
	await screen.findByLabelText("5 小时额度");
	fireEvent.click(screen.getByRole("button", {name: "打卡"}));
	await screen.findByText("个人纪录");
	expect(screen.getByRole("grid", {name: "年度用量热力图"})).toBeTruthy();
	expect(screen.getAllByText(/当前连续/).length).toBeGreaterThan(0);
	fireEvent.click(screen.getByRole("gridcell", {name: /2026-12-15 用量/}));
	const dialog = await screen.findByRole("dialog", {name: "某天用量详情"});
	expect(within(dialog).getByText("2026-12-15 详情")).toBeTruthy();
	expect(within(dialog).getByText("09:00")).toBeTruthy();
	fireEvent.click(within(dialog).getByRole("button", {name: "关闭详情"}));
	await waitFor(() => expect(screen.queryByRole("dialog", {name: "某天用量详情"})).toBeNull());
});

test("明细分区：每天用量、模型排行与逐笔记录；空数据不伪造", async () => {
	stubFetch();
	render(<AiUsageScreen/>);
	await screen.findByLabelText("5 小时额度");
	fireEvent.click(screen.getByRole("button", {name: "明细"}));
	await screen.findByText("每天用量");
	expect(screen.getByText("12-15")).toBeTruthy();
	expect(screen.getAllByText("qwen-lan/M1").length).toBeGreaterThan(0);
	expect(screen.getByText("逐笔记录")).toBeTruthy();
	expect(screen.getByText("未上报用量")).toBeTruthy();
	expect(screen.getByText("未归类会话")).toBeTruthy();
	cleanup();

	const empty = usageFixture({
		coverage: {firstAt: null, lastAt: null}, days: [], models: [], hours: Array.from({length: 24}, (_, hour) => ({hour, requests: 0, total: 0})),
		records: {total: 0, page: 1, pageSize: 50, items: []}, unknown: {requests: 0, noUsage: 0, interrupted: 0},
		unattributed: {requests: 0, providers: [], firstAt: null, lastAt: null},
	});
	vi.stubGlobal("fetch", async (input: string) => {
		const url = String(input);
		if (url === "/api/apps/quota") return Response.json(quotaFixture());
		if (url.startsWith("/api/apps/aiusage")) return Response.json(empty);
		throw new Error("unexpected");
	});
	render(<AiUsageScreen/>);
	await screen.findByLabelText("5 小时额度");
	fireEvent.click(screen.getByRole("button", {name: "明细"}));
	await screen.findByText("这段时间没有已记录的调用。");
	expect(screen.queryByText("每天用量")).toBeNull();
});


test("OpenCode 自动刷新显示 30 秒节奏；遇到限流停止后说明原因并允许手动恢复", async () => {
	stubFetch({quota: quotaFixture({opencode: {...quotaFixture().opencode, auto: {enabled: true, stopped: false, intervalMs: 30000, lastAttemptAt: "2026-12-23T06:35:30.000Z", consecutiveFailures: 0}}})});
	const first = render(<AiUsageScreen/>);
	await screen.findByText(/每 30 秒自动刷新额度/);
	expect(screen.getByText(/最近尝试/)).toBeTruthy();
	first.unmount();
	stubFetch({quota: quotaFixture({opencode: {...quotaFixture().opencode, dirty: false, auto: {enabled: true, stopped: true, intervalMs: 30000, reason: "rate-limit", message: "自动刷新已停止：OpenCode Console 触发限流（429）", stoppedAt: "2026-12-23T06:36:00.000Z", lastAttemptAt: "2026-12-23T06:36:00.000Z", consecutiveFailures: 1}}})});
	render(<AiUsageScreen/>);
	const alert = await screen.findByText(/自动刷新已停止：OpenCode Console 触发限流/);
	expect(alert.getAttribute("role")).toBe("alert");
	expect((screen.getByRole("button", {name: /同步额度/}) as HTMLButtonElement).disabled).toBe(false);
});
