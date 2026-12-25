// Codex 额度卡片里的消耗曲线：5 小时/7 天切换、统计摘要与折线。
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, expect, test, vi} from "vitest";
import AiUsageScreen from "../src/screens/AiUsage";
import {quotaFixture, usageFixture} from "./quotaFixture";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("Codex 卡片绘制消耗曲线并支持 5 小时 / 7 天切换", async () => {
	vi.useFakeTimers({toFake: ["Date"]});
	const now = Date.parse("2026-12-25T12:00:00.000Z");
	vi.setSystemTime(now);
	const codex = {
		at: now,
		plan: "plus",
		meters: [
			{
				duration: 18_000_000, reset: now + 2 * 3_600_000, used: 40, rate: 8, eta: now + 7 * 3_600_000,
				curve: [
					{at: now - 3 * 3_600_000, usedPercent: 0},
					{at: now - 3_600_000, usedPercent: 20},
					{at: now, usedPercent: 40},
				],
				models: [],
			},
			{
				duration: 604_800_000, reset: now + 3 * 24 * 3_600_000, used: 55, rate: 0.4, eta: now + 5 * 24 * 3_600_000,
				curve: [
					{at: now - 4 * 24 * 3_600_000, usedPercent: 0},
					{at: now - 2 * 24 * 3_600_000, usedPercent: 25},
					{at: now, usedPercent: 55},
				],
				models: [],
			},
		],
	};
	vi.stubGlobal("fetch", async (input: string) => {
		const url = String(input);
		if (url === "/api/apps/quota") return Response.json(quotaFixture({codex}));
		if (url.startsWith("/api/apps/aiusage")) return Response.json(usageFixture());
		throw new Error(`unexpected request ${url}`);
	});
	const {container} = render(<AiUsageScreen/>);
	const codexSection = await screen.findByLabelText("Pi Codex 额度");
	const chart = await within(codexSection).findByRole("img", {name: /5 小时消耗曲线：.*已用 0%.*已用 40%/});
	expect(chart.tagName.toLowerCase()).toBe("svg");
	const stats = within(codexSection).getByLabelText("5 小时消耗摘要");
	expect(within(stats).getByText("40%")).toBeTruthy();
	expect(within(stats).getByText("8.00%/h")).toBeTruthy();
	expect(within(stats).getByText("7.0h")).toBeTruthy();
	expect(within(codexSection).getByText("5 小时窗口 · 已用 40%")).toBeTruthy();
	expect(codexSection.querySelector(".quota-chart-line")?.getAttribute("d")).toContain("L100.00,60.00");

	fireEvent.click(within(codexSection).getByRole("button", {name: "7 天"}));
	expect(within(codexSection).getByText("7 天窗口 · 已用 55%")).toBeTruthy();
	expect(within(codexSection).getByRole("img", {name: /7 天消耗曲线：.*已用 0%.*已用 55%/})).toBeTruthy();
	expect(within(codexSection).getByText("现在")).toBeTruthy();
	vi.useRealTimers();
});
