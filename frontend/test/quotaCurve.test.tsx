// 额度卡片里的消耗曲线：窗口切换、已用百分比折线、统计摘要与缺样本提示。
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, expect, test, vi} from "vitest";
import AiUsageScreen from "../src/screens/AiUsage";
import {quotaFixture, usageFixture} from "./quotaFixture";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stubFetch(quota: ReturnType<typeof quotaFixture>) {
	vi.stubGlobal("fetch", async (input: string) => {
		const url = String(input);
		if (url === "/api/apps/quota") return Response.json(quota);
		if (url.startsWith("/api/apps/aiusage")) return Response.json(usageFixture());
		throw new Error(`unexpected request ${url}`);
	});
}

test("OpenCode 折线图带窗口切换、统计摘要和网格；样本不足显示积累中", async () => {
	vi.useFakeTimers({toFake: ["Date"]});
	vi.setSystemTime(Date.parse("2026-12-23T07:00:00.000Z"));
	const quota = quotaFixture();
	const five = quota.opencode.meters[0]!;
	quota.opencode.meters[0] = {
		...five,
		curve: [
			{at: Date.parse("2026-12-23T06:00:00.000Z"), usedPercent: 10},
			{at: Date.parse("2026-12-23T06:30:00.000Z"), usedPercent: 35},
			{at: Date.parse("2026-12-23T07:00:00.000Z"), usedPercent: 60},
		],
	};
	stubFetch(quota);
	const {container} = render(<AiUsageScreen/>);
	const chart = await screen.findByRole("img", {name: /5 小时消耗曲线：.*已用 10%.*已用 60%/});
	expect(chart.tagName.toLowerCase()).toBe("svg");
	expect(screen.getByText("5 小时窗口 · 已用 60%")).toBeTruthy();
	const stats = screen.getByLabelText("5 小时消耗摘要");
	expect(within(stats).getByText("窗口已用")).toBeTruthy();
	expect(within(stats).getByText("60%")).toBeTruthy();
	expect(within(stats).getByText("$0.30/h")).toBeTruthy();
	expect(within(stats).getByText("30.0h")).toBeTruthy();
	expect(container.querySelectorAll(".quota-chart-grid")).toHaveLength(10);
	for (const label of ["14:00", "14:15", "14:30", "14:45", "15:00"]) expect(screen.getByText(label)).toBeTruthy();
	const path = container.querySelector(".quota-chart-line")?.getAttribute("d") ?? "";
	expect(path.startsWith("M0.00,90.00")).toBe(true);
	expect(path.endsWith("L100.00,40.00")).toBe(true);
	expect(screen.getByText("3 个采样点")).toBeTruthy();

	fireEvent.click(screen.getByRole("button", {name: "本周"}));
	expect(screen.getByText("正在积累曲线样本")).toBeTruthy();
	vi.useRealTimers();
});
