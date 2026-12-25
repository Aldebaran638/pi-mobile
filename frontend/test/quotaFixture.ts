import type {AiUsage} from "../src/domain/apps";
import type {QuotaView} from "../src/domain/quota";

export function quotaFixture(overrides: Partial<QuotaView> = {}): QuotaView {
	return {
		generatedAt: "2026-12-23T06:36:00.000Z",
		local: {
			totalTokensKnown: 1000, weightedTokens: 1200, requests: 5, todayTokens: 200, todayWeightedTokens: 240,
			lastAt: "2026-12-16T10:00:00.000Z", weights: {input: 1, output: 3, cacheRead: 0.1, cacheWrite: 1.25},
		},
		opencode: {
			channel: "opencode-go", status: "ok", observedAt: "2026-12-23T06:35:00.000Z", fetchedAt: "2026-12-23T06:30:00.000Z",
			product: "go", resumability: "renewing", termEndsAt: "2027-01-23T05:21:36.000Z", cancelAtPeriodEnd: false,
			dirty: true, nextAllowedAt: null, breakerUntil: null, sampleCount: 2,
			meters: [
				{key: "fiveHour", label: "5 小时", limitMicroCents: 1200000000, usedMicroCents: 300000000, projectedExtraMicroCents: 0, remainingMicroCents: 900000000, remainingPercent: 75, startsAt: "2026-12-23T06:00:00.000Z", resetsAt: "2026-12-23T11:00:00.000Z", elapsedHours: 0.6, burnMicroCentsPerHour: 30000000, etaHours: 30, hoursToReset: 4.4, risk: "ok", riskLabel: "按均速重置前够用", costPerMillionWeightedUsd: 0.12, projected: false},
				{key: "week", label: "本周", limitMicroCents: 3000000000, usedMicroCents: 0, projectedExtraMicroCents: 0, remainingMicroCents: 3000000000, remainingPercent: 100, startsAt: "2026-12-21T00:00:00.000Z", resetsAt: "2026-12-28T00:00:00.000Z", elapsedHours: 54.6, burnMicroCentsPerHour: 0, etaHours: null, hoursToReset: 100, risk: "ok", riskLabel: "暂无消耗", costPerMillionWeightedUsd: null, projected: false},
				{key: "month", label: "本月", limitMicroCents: 6000000000, usedMicroCents: 1500000000, projectedExtraMicroCents: 0, remainingMicroCents: 4500000000, remainingPercent: 75, startsAt: "2026-12-23T05:21:36.000Z", resetsAt: "2027-01-23T05:21:36.000Z", elapsedHours: 1.24, burnMicroCentsPerHour: null, etaHours: null, hoursToReset: 700, risk: "unknown", riskLabel: "待校准", costPerMillionWeightedUsd: null, projected: false},
			],
		},
		cockpit: {
			channel: "cockpit", status: "ok", observedAt: "2026-12-23T06:20:00.000Z",
			accounts: [{id: "acct-1", plan: "Team", membership: "active", requiresReauth: false, quotaFailed: false, hourlyPercent: 80, weeklyPercent: 32, hourlyBurnPerHour: 2, weeklyBurnPerHour: 0.5, hourlyEtaHours: 40, weeklyEtaHours: 64, nextAllowedAt: null, breakerUntil: null}],
		},
		channels: [
			{key: "opencode-go", label: "OpenCode Go", kind: "metered", status: "有新用量"},
			{key: "cockpit", label: "Cockpit GPT / Codex", kind: "metered", status: "缓存", detail: "1 个账号"},
			{key: "local", label: "本地 intranet", kind: "unlimited", status: "无限额", detail: "今日 200 Token"},
			{key: "openrouter", label: "OpenRouter", kind: "reserved", status: "预留", detail: "未接入"},
		],
		...overrides,
	};
}

export function usageFixture(overrides: Partial<AiUsage> = {}): AiUsage {
	return {
		coverage: {firstAt: "2026-12-15T00:00:00.000Z", lastAt: "2026-12-16T10:00:00.000Z"},
		days: [
			{date: "2026-12-15", requests: 3, input: 1500, output: 400, cacheRead: 100, cacheWrite: 0, total: 2000},
			{date: "2026-12-16", requests: 2, input: 500, output: 100, cacheRead: 0, cacheWrite: 0, total: 600},
		],
		hours: Array.from({length: 24}, (_, hour) => ({hour, requests: hour === 9 ? 5 : 0, total: hour === 9 ? 2600 : 0})),
		models: [
			{provider: "intranet", model: "M1", requests: 4, input: 1800, output: 450, cacheRead: 0, cacheWrite: 0, total: 2250},
			{provider: "openai", model: "M1", requests: 1, input: 200, output: 50, cacheRead: 0, cacheWrite: 0, total: 250},
		],
		purposes: {chat: {requests: 5, input: 2000, output: 500, cacheRead: 100, cacheWrite: 0, total: 2600}},
		unknown: {requests: 1, noUsage: 1, interrupted: 0},
		totalKnown: {requests: 5, input: 2000, output: 500, cacheRead: 100, cacheWrite: 0, total: 2600},
		records: {
			total: 5, page: 1, pageSize: 50, items: [{
				t: Date.parse("2026-12-16T10:00:00.000Z"), file: "/f", entry: "e1", provider: "intranet", model: "M1",
				purpose: "chat", status: "ok", usage: {input: 200, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0},
			}],
		},
		unattributed: {requests: 2, providers: ["openai"], firstAt: "2026-12-01T00:00:00.000Z", lastAt: "2026-12-02T00:00:00.000Z"},
		...overrides,
	};
}
