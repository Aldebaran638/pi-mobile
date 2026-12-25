import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import AiUsageScreen from "../src/screens/AiUsage";
import { quotaFixture, usageFixture } from "./quotaFixture";
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
const tokens = { input: 1000, cacheRead: 8000, cacheWrite: 0, output: 500, reasoning: 120 };
test("Plus in quota: categorized tokens, learning state and weighted refresh", async () => {
	const at = Date.now();
	let fresh = false;
	const snapshot = () =>
		quotaFixture({
			codex: {
				at,
				plan: "plus",
				meters: [18000000, 604800000].map((duration) => ({
					duration,
					reset: at + duration / 2,
					used: fresh ? 60 : 30,
					rate: 1,
					eta: at + duration * (fresh ? 0.25 : 0.8),
					models: [
						{
							model: "test-model",
							total: 9500,
							tokens,
							samples: fresh ? 5 : 1,
							weights: fresh ? { input: 1, cacheRead: 0.1, cacheWrite: null, output: 2.5 } : null,
							perPoint: fresh ? 120 : null,
						},
					],
				})),
			},
		});
	vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
		if (url.endsWith("/refresh")) {
			fresh = JSON.parse(String(init.body)).channel === "openai-codex";
			return Response.json({ quota: snapshot(), result: { status: "refreshed", message: "更新成功" } });
		}
		return Response.json(url.endsWith("/quota") ? snapshot() : usageFixture());
	});
	render(<AiUsageScreen />);
	const panel = within(await screen.findByLabelText("Pi Codex 额度"));
	expect(panel.getAllByText("预计够用")).toHaveLength(2);
	expect(panel.getAllByText(/权重学习中：已 1 组有效变化/)).toHaveLength(2);
	expect(panel.getAllByText(/缓存读 8,000/)).toHaveLength(2);
	expect(panel.getAllByText(/推理 120/)).toHaveLength(2);
	fireEvent.click(panel.getByRole("button", { name: "刷新 Codex" }));
	await waitFor(() => expect(panel.getAllByText("预计提前用完")).toHaveLength(2));
	expect(panel.getAllByText(/缓存读 0.1× · 写入 未知 · 输出 2.5×/)).toHaveLength(2);
	expect(panel.getAllByText(/每 1% ≈ 120 输入等效 token/)).toHaveLength(2);
});
