import {codexView} from "./codex.mts";
// 多渠道额度观测：默认只读本地快照；显式同步受冷却、Dirty Flag 与失败熔断约束。
// OpenCode 燃速/ETA 按各窗口起点至今的累计均值推演；Token 折算沿用相邻有效快照差分，缺失时明确留空。
import fs from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { CockpitSnapshot } from "../../frontend/src/domain/apps.ts";
import type { QuotaView } from "../../frontend/src/domain/quota.ts";
import { OpenCodeGoError, opencodeGoSnapshot, type OpenCodeGoMeter, type OpenCodeGoSnapshot } from "./opencode-go.mts";

const WEIGHTS = { input: 1, output: 3, cacheRead: 0.1, cacheWrite: 1.25 };
const METER_LABEL = { fiveHour: "5 小时", week: "本周", month: "本月" } as const;
const OPENCODE_PROVIDER = /opencode/i;
const COCKPIT_PROVIDER = /cockpit|codex|openai|gpt/i;

type UsageRecord = { t: number; provider: string; model: string; usage?: { input: number; output: number; cacheRead: number; cacheWrite: number } };
type HistorySample = {
	at: number;
	channel: "opencode-go" | "cockpit";
	resource: string;
	usedMicroCents?: number;
	remainingPercent?: number;
	weightedTokens: number;
};
type Gate = { lastAttemptAt?: number; lastSuccessAt?: number; seenUsageAt?: number; breakerUntil?: number; failures: number; lastError?: string; credentialStamp?: number };
type AutoState = {
	enabled?: boolean;
	stopped?: boolean;
	reason?: string;
	message?: string;
	stoppedAt?: number;
	lastAttemptAt?: number;
	lastSuccessAt?: number;
	consecutiveFailures?: number;
	lastError?: string;
	credentialStamp?: number;
};
type CockpitStored = { running: boolean; accounts: CockpitSnapshot["accounts"] };
type StoredState = {
	format: 1;
	opencode?: { snapshot: OpenCodeGoSnapshot; observedAt: string };
	cockpit?: { snapshot: CockpitStored; observedAt: string };
	gates: Record<string, Gate>;
	history: HistorySample[];
	auto?: AutoState;
};

const emptyState = (): StoredState => ({ format: 1, gates: {}, history: [] });
const quotaRoot = () => process.env.PI_MOBILE_QUOTA_DIR ?? path.join(homedir(), ".pi-mobile", "quota");
const stateFile = () => process.env.PI_MOBILE_QUOTA_FILE ?? path.join(quotaRoot(), "observations.json");
const usageFile = () => process.env.PI_MOBILE_USAGE_FILE ?? path.join(homedir(), ".pi-mobile", "usage", "records.jsonl");
const numberEnv = (name: string, fallback: number) => {
	const value = Number(process.env[name]);
	return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const cooldownMs = () => numberEnv("PI_MOBILE_QUOTA_COOLDOWN_MS", 5 * 60_000);
const backoffMs = () => numberEnv("PI_MOBILE_QUOTA_BACKOFF_MS", 15 * 60_000);
const HISTORY_RETENTION_MS = 32 * 24 * 3_600_000;
// Keep recent samples raw so burn math stays sharp, then thin older samples by age for long curves.
const HISTORY_BUCKETS = [
	{maxAge: 3_600_000, size: 0},
	{maxAge: 6 * 3_600_000, size: 5 * 60_000},
	{maxAge: 7 * 24 * 3_600_000, size: 3_600_000},
	{maxAge: HISTORY_RETENTION_MS, size: 6 * 3_600_000},
] as const;
const CURVE_MAX_POINTS = 180;
export const openCodeAutoIntervalMs = () => {
	const value = Number(process.env.PI_MOBILE_OPENCODE_AUTO_MS);
	return Number.isFinite(value) && value > 0 ? value : 30_000;
};
// 按年龄分桶保留 32 天：近 1 小时原始样本 + 每小时/6 小时抽稀，曲线不把状态文件撑爆。
function trimHistory(rows: HistorySample[]): HistorySample[] {
	if (!rows.length) return [];
	const newest = rows.reduce((max, row) => row.at > max ? row.at : max, 0);
	const groups = new Map<string, HistorySample[]>();
	for (const row of rows) {
		if (newest - row.at > HISTORY_RETENTION_MS) continue;
		const key = `${row.channel}\u0000${row.resource}`;
		const list = groups.get(key) ?? [];
		list.push(row);
		groups.set(key, list);
	}
	const keptRows: HistorySample[] = [];
	for (const list of groups.values()) {
		list.sort((a, b) => a.at - b.at);
		const kept: HistorySample[] = [];
		let lastBucket = "";
		for (const row of list) {
			const age = newest - row.at;
			const bucket = HISTORY_BUCKETS.find(item => age <= item.maxAge) ?? HISTORY_BUCKETS[HISTORY_BUCKETS.length - 1];
			if (bucket.size === 0) { kept.push(row); lastBucket = ""; continue; }
			const bucketKey = `${bucket.size}:${Math.floor(row.at / bucket.size)}`;
			if (bucketKey === lastBucket) kept[kept.length - 1] = row;
			else { kept.push(row); lastBucket = bucketKey; }
		}
		keptRows.push(...kept);
	}
	return keptRows.sort((a, b) => a.at - b.at);
}

function downsampleCurve(points: {at: number; usedPercent: number}[]) {
	if (points.length <= CURVE_MAX_POINTS) return points;
	const result: {at: number; usedPercent: number}[] = [];
	const last = points.length - 1;
	for (let i = 0; i < CURVE_MAX_POINTS; i++) result.push(points[Math.round(i * last / (CURVE_MAX_POINTS - 1))]);
	return result;
}

// OpenCode 的每日 activity 能补回应用保存前的历史；按当前窗口用量等比例折算，保持日内形状。
function activityCurve(snapshot: OpenCodeGoSnapshot, key: string, limitMicroCents: number, usedMicroCents: number, startMs: number | null, cutoff: number, now: number) {
	if (key === "fiveHour" || !(limitMicroCents > 0)) return [] as {at: number; usedPercent: number}[];
	const daily = (snapshot.activity?.daily ?? [])
		.map(day => ({...day, start: Date.parse(`${day.date}T00:00:00.000Z`)}))
		.filter(day => Number.isFinite(day.start) && day.costMicroCents > 0)
		.sort((a, b) => a.start - b.start);
	const inWindow = daily.filter(day => day.start + 86_400_000 > (startMs ?? 0) && day.start <= cutoff);
	const total = inWindow.reduce((sum, day) => sum + day.costMicroCents, 0);
	if (!(total > 0)) return [];
	let cumulative = 0;
	const points: {at: number; usedPercent: number}[] = [];
	for (const day of inWindow) {
		cumulative += day.costMicroCents;
		const at = Math.min(day.start + 86_400_000 - 1, cutoff);
		if (at < (startMs ?? 0)) continue;
		const used = (cumulative / total) * usedMicroCents;
		points.push({at, usedPercent: round(Math.max(0, Math.min(100, (used / limitMicroCents) * 100)), 2)});
	}
	if (points.length && points[points.length - 1]!.at > now) points[points.length - 1] = {...points[points.length - 1]!, at: now};
	return points;
}

function meterCurve(state: StoredState, snapshot: OpenCodeGoSnapshot, key: string, limitMicroCents: number, usedMicroCents: number, startMs: number | null, resetsAtMs: number | null, now: number, observedAt: number | null) {
	if (!(limitMicroCents > 0)) return [];
	const cutoff = resetsAtMs !== null && now >= resetsAtMs ? resetsAtMs : now;
	const clamp = (value: number) => round(Math.max(0, Math.min(100, (value / limitMicroCents) * 100)), 2);
	// 周按 2 小时、月按天抽点；5 小时窗口保留细粒度后统一降到 180 点内。
	const bucketMs = key === "week" ? 2 * 3_600_000 : key === "month" ? 24 * 3_600_000 : 0;
	const points = new Map<number, {at: number; usedPercent: number}>();
	const bucketed = new Map<number, {at: number; usedPercent: number}>();
	if (bucketMs > 0) {
		for (const point of activityCurve(snapshot, key, limitMicroCents, usedMicroCents, startMs, cutoff, now)) points.set(point.at, point);
	}
	for (const row of state.history) {
		if (row.channel !== "opencode-go" || row.resource !== key || typeof row.usedMicroCents !== "number") continue;
		if (row.at > cutoff || (startMs !== null && row.at < startMs)) continue;
		const point = {at: row.at, usedPercent: clamp(row.usedMicroCents)};
		if (bucketMs > 0) {
			const bucket = Math.floor(row.at / bucketMs);
			const previous = bucketed.get(bucket);
			if (!previous || row.at >= previous.at) bucketed.set(bucket, point);
		} else points.set(row.at, point);
	}
	for (const point of bucketed.values()) points.set(point.at, point);
	// 横轴固定为窗口起点到现在：起点补 0，终点补当前读取时间，不能让旧历史只剩一两小时。
	if (startMs !== null && startMs <= cutoff && !points.has(startMs)) points.set(startMs, {at: startMs, usedPercent: 0});
	if (observedAt !== null && observedAt <= cutoff) points.set(observedAt, {at: observedAt, usedPercent: clamp(usedMicroCents)});
	if (cutoff === now) points.set(now, {at: now, usedPercent: clamp(usedMicroCents)});
	return downsampleCurve([...points.values()].sort((a, b) => a.at - b.at));
}
function autoView(state: StoredState) {
	const auto = state.auto ?? {};
	return {
		enabled: auto.enabled !== false,
		stopped: auto.stopped === true,
		intervalMs: openCodeAutoIntervalMs(),
		...(auto.reason ? { reason: auto.reason } : {}),
		...(auto.message ? { message: auto.message } : {}),
		stoppedAt: iso(auto.stoppedAt),
		lastAttemptAt: iso(auto.lastAttemptAt),
		lastSuccessAt: iso(auto.lastSuccessAt),
		consecutiveFailures: auto.consecutiveFailures ?? 0,
		lastError: auto.lastError ?? null,
		...(auto.credentialStamp ? { credentialStamp: auto.credentialStamp } : {}),
	};
}
const iso = (ms: number | undefined) => (ms === undefined ? null : new Date(ms).toISOString());
const num = (value: unknown): number | undefined => {
	const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
};
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

function readState(): StoredState {
	try {
		const raw = JSON.parse(fs.readFileSync(stateFile(), "utf8")) as Partial<StoredState>;
		if (!raw || raw.format !== 1) return emptyState();
		return {
			format: 1,
			...(raw.opencode && typeof raw.opencode === "object" ? { opencode: raw.opencode } : {}),
			...(raw.cockpit && typeof raw.cockpit === "object" ? { cockpit: raw.cockpit } : {}),
			gates: raw.gates && typeof raw.gates === "object" ? raw.gates : {},
			history: trimHistory(Array.isArray(raw.history) ? raw.history.filter((row): row is HistorySample => !!row && typeof row === "object") : []),
			...(raw.auto && typeof raw.auto === "object" ? { auto: raw.auto } : {}),
		};
	} catch {
		return emptyState();
	}
}

function writeState(state: StoredState) {
	const file = stateFile();
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
	state.history = trimHistory(state.history);
	try {
		fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
		fs.renameSync(tmp, file);
	} finally {
		fs.rmSync(tmp, { force: true });
	}
}

function readUsage(): UsageRecord[] {
	try {
		const out: UsageRecord[] = [];
		for (const line of fs.readFileSync(usageFile(), "utf8").split("\n")) {
			if (!line) continue;
			try {
				const row = JSON.parse(line) as UsageRecord;
				if (row && typeof row.t === "number" && typeof row.provider === "string") out.push(row);
			} catch { /* 坏行跳过 */ }
		}
		return out;
	} catch {
		return [];
	}
}

function weighted(usage: NonNullable<UsageRecord["usage"]>) {
	return usage.input * WEIGHTS.input + usage.output * WEIGHTS.output + usage.cacheRead * WEIGHTS.cacheRead + usage.cacheWrite * WEIGHTS.cacheWrite;
}
function groupWeighted(records: UsageRecord[], pattern: RegExp, until = Infinity) {
	let total = 0;
	for (const row of records) if (row.t <= until && row.usage && pattern.test(row.provider)) total += weighted(row.usage);
	return total;
}
function latestUsageAt(records: UsageRecord[], pattern: RegExp) {
	let latest = 0;
	for (const row of records) if (pattern.test(row.provider) && row.t > latest) latest = row.t;
	return latest;
}

function credentialStamp() {
	const dataHome = process.env.XDG_DATA_HOME?.trim() || path.join(homedir(), ".local", "share");
	try { return fs.statSync(path.join(dataHome, "opencode-console", "credential.json")).mtimeMs; }
	catch { return 0; }
}

function gateFor(state: StoredState, key: string, pattern: RegExp, now: number, options: { needsPriorSuccess: () => boolean; credentialChanged?: boolean }) {
	const gate = state.gates[key];
	if (gate?.breakerUntil && gate.breakerUntil > now && !options.credentialChanged)
		return { ok: false as const, reason: "circuit-open", retryAt: gate.breakerUntil, message: "上游失败熔断中，先读缓存" };
	if (gate?.lastAttemptAt && now - gate.lastAttemptAt < cooldownMs() && !options.credentialChanged)
		return { ok: false as const, reason: "cooldown", retryAt: gate.lastAttemptAt + cooldownMs(), message: "冷却中，先读缓存" };
	const records = readUsage();
	const latest = latestUsageAt(records, pattern);
	if (options.needsPriorSuccess() && !(latest > (gate?.seenUsageAt ?? 0)))
		return { ok: false as const, reason: "no-new-usage", message: "本端没有新消耗，不查上游" };
	return { ok: true as const, latestUsageAt: latest, records };
}

function burnFromHistory(samples: HistorySample[], kind: "opencode-go" | "cockpit") {
	if (samples.length < 2) return { burn: null, microCentsPerWeighted: null, latest: samples.at(-1) };
	const latest = samples[samples.length - 1]!;
	const previous = samples[samples.length - 2]!;
	const hours = (latest.at - previous.at) / 3_600_000;
	if (!(hours > 0)) return { burn: null, microCentsPerWeighted: null, latest };
	const weightedDelta = latest.weightedTokens - previous.weightedTokens;
	if (kind === "opencode-go") {
		const usedDelta = (latest.usedMicroCents ?? 0) - (previous.usedMicroCents ?? 0);
		if (usedDelta < 0) return { burn: null, microCentsPerWeighted: null, latest };
		const burn = usedDelta === 0 ? 0 : usedDelta / hours;
		const microCentsPerWeighted = usedDelta > 0 && weightedDelta > 0 ? usedDelta / weightedDelta : null;
		return { burn, microCentsPerWeighted, latest };
	}
	const remainingDelta = (previous.remainingPercent ?? 0) - (latest.remainingPercent ?? 0);
	if (remainingDelta < 0) return { burn: null, microCentsPerWeighted: null, latest };
	const burn = remainingDelta === 0 ? 0 : remainingDelta / hours;
	return { burn, microCentsPerWeighted: null, latest };
}

function parseTime(value: string | null | undefined): number | null {
	if (!value) return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
}

// 月度窗口没有 startsAt 时，用同一周期的活动起点，或从下次重置回推一个自然月。
function previousUtcMonth(ms: number): number {
	const date = new Date(ms);
	const day = date.getUTCDate();
	date.setUTCDate(1);
	date.setUTCMonth(date.getUTCMonth() - 1);
	const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
	date.setUTCDate(Math.min(day, lastDay));
	return date.getTime();
}

function meterStart(meter: OpenCodeGoMeter, snapshot: OpenCodeGoSnapshot): number | null {
	const explicit = parseTime(meter.startsAt);
	if (explicit !== null) return explicit;
	const reset = parseTime(meter.resetsAt);
	if (meter.key === "month") {
		const activity = parseTime(snapshot.activity?.startsAt);
		if (activity !== null && (reset === null || activity < reset)) return activity;
	}
	if (reset === null) return null;
	if (meter.key === "fiveHour") return reset - 5 * 3_600_000;
	if (meter.key === "week") return reset - 7 * 24 * 3_600_000;
	return previousUtcMonth(reset);
}

function buildOpenCode(state: StoredState, records: UsageRecord[], now: number) {
	const stored = state.opencode;
	const gate = state.gates["opencode-go"];
	const snapshot = stored?.snapshot;
	if (!stored || !snapshot) {
		return {
			channel: "opencode-go" as const, status: "never" as const, observedAt: null, fetchedAt: null,
			meters: [], dirty: latestUsageAt(records, OPENCODE_PROVIDER) > 0, nextAllowedAt: null, breakerUntil: null, sampleCount: 0,
			auto: autoView(state),
		};
	}
	const dirty = latestUsageAt(records, OPENCODE_PROVIDER) > (gate?.seenUsageAt ?? 0);
	let meters = [] as QuotaView["opencode"]["meters"];
	if (snapshot.signedIn) {
		const currentWeighted = groupWeighted(records, OPENCODE_PROVIDER);
		const observedAtMs = parseTime(stored.observedAt);
		meters = snapshot.meters.map((meter) => {
			const samples = state.history.filter(row => row.channel === "opencode-go" && row.resource === meter.key);
			const derived = burnFromHistory(samples, "opencode-go");
			const latestWeighted = derived.latest?.weightedTokens ?? groupWeighted(records, OPENCODE_PROVIDER, stored ? Date.parse(stored.observedAt) : now);
			const extraWeighted = Math.max(0, currentWeighted - latestWeighted);
			const projectedExtra = derived.microCentsPerWeighted !== null && extraWeighted > 0 ? extraWeighted * derived.microCentsPerWeighted : 0;
			const effectiveUsed = meter.usedMicroCents + projectedExtra;
			const remainingRaw = meter.limitMicroCents - effectiveUsed;
			const remaining = meter.limitMicroCents > 0 ? Math.max(0, remainingRaw) : null;
			const remainingPercent = remaining === null ? null : Math.max(0, Math.min(100, (remaining / meter.limitMicroCents) * 100));
			// 燃速改按窗口起点至今的累计平均，不再只看相邻两次快照的瞬时差分。
			const startMs = meterStart(meter, snapshot);
			const resetsAtMs = parseTime(meter.resetsAt);
			const resetPassed = resetsAtMs !== null && now >= resetsAtMs;
			const elapsedHours = startMs !== null && now > startMs && !resetPassed ? (now - startMs) / 3_600_000 : null;
			const burn = elapsedHours !== null && elapsedHours > 0 ? effectiveUsed / elapsedHours : null;
			const etaHours = burn !== null && remaining !== null ? (remaining <= 0 ? 0 : burn > 0 ? remaining / burn : null) : null;
			const hoursToReset = resetsAtMs !== null && !resetPassed ? (resetsAtMs - now) / 3_600_000 : null;
			let risk: QuotaView["opencode"]["meters"][number]["risk"] = "unknown";
			let riskLabel = "待校准";
			if (resetPassed) { risk = "unknown"; riskLabel = "快照已过重置"; }
			else if (remaining !== null && remaining <= 0) { risk = "exhausted"; riskLabel = "已耗尽"; }
			else if (startMs === null) { risk = "unknown"; riskLabel = "起始未知"; }
			else if (burn === 0 && remaining !== null) { risk = "ok"; riskLabel = "暂无消耗"; }
			else if (etaHours !== null && hoursToReset !== null && hoursToReset > 0 && etaHours < hoursToReset) { risk = "warn"; riskLabel = "按均速提前耗尽"; }
			else if (etaHours !== null && hoursToReset !== null) { risk = "ok"; riskLabel = "按均速重置前够用"; }
			else if (etaHours !== null) { risk = "unknown"; riskLabel = "重置时间未知"; }
			return {
				key: meter.key, label: METER_LABEL[meter.key], limitMicroCents: meter.limitMicroCents, usedMicroCents: meter.usedMicroCents,
				projectedExtraMicroCents: Math.max(0, projectedExtra), remainingMicroCents: remaining, remainingPercent,
				startsAt: startMs === null ? null : iso(startMs), resetsAt: meter.resetsAt, elapsedHours: elapsedHours === null ? null : round(elapsedHours, 3),
				burnMicroCentsPerHour: burn === null ? null : round(burn, 2), etaHours: etaHours === null ? null : round(etaHours, 3), hoursToReset: hoursToReset === null ? null : round(hoursToReset, 3), risk, riskLabel,
				costPerMillionWeightedUsd: derived.microCentsPerWeighted === null ? null : round((derived.microCentsPerWeighted * 1_000_000) / 100_000_000, 4),
				projected: projectedExtra > 0,
				curve: meterCurve(state, snapshot, meter.key, meter.limitMicroCents, meter.usedMicroCents, startMs, resetsAtMs, now, observedAtMs),
			};
		});
	}
	const status = snapshot.signedIn ? "ok" : snapshot.reason === "unauthorized" || snapshot.reason === "expired" || snapshot.reason === "missing" || snapshot.reason === "invalid" ? "signed-out" : "error";
	const nextAllowedAt = gate?.lastAttemptAt && gate.lastAttemptAt + cooldownMs() > now ? iso(gate.lastAttemptAt + cooldownMs()) : null;
	return {
		channel: "opencode-go" as const, status, ...(snapshot.error ? { message: snapshot.error } : {}),
		observedAt: stored.observedAt, fetchedAt: snapshot.fetchedAt,
		...(snapshot.product !== undefined ? { product: snapshot.product } : {}),
		...(snapshot.resumability !== undefined ? { resumability: snapshot.resumability } : {}),
		...(snapshot.termEndsAt !== undefined ? { termEndsAt: snapshot.termEndsAt } : {}),
		...(snapshot.cancelAtPeriodEnd !== undefined ? { cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd } : {}),
		meters, dirty, nextAllowedAt, breakerUntil: iso(gate?.breakerUntil && gate.breakerUntil > now ? gate.breakerUntil : undefined),
		sampleCount: new Set(state.history.filter(row => row.channel === "opencode-go").map(row => row.at)).size,
		auto: autoView(state),
	};
}

function buildCockpit(state: StoredState, now: number) {
	const stored = state.cockpit;
	if (!stored) return { channel: "cockpit" as const, status: "never" as const, observedAt: null, accounts: [] };
	const accounts = stored.snapshot.accounts.map((account) => {
		const key = `cockpit:${account.id}`;
		const gate = state.gates[key];
		const burnFor = (window: "hourly" | "weekly") => {
			const samples = state.history.filter(row => row.channel === "cockpit" && row.resource === `${key}:${window}`);
			const burn = burnFromHistory(samples, "cockpit").burn;
			return burn === null ? null : round(burn, 3);
		};
		const hourlyBurn = burnFor("hourly");
		const weeklyBurn = burnFor("weekly");
		const eta = (remaining: number | null, burn: number | null) => remaining === null || burn === null ? null : remaining <= 0 ? 0 : burn > 0 ? round(remaining / burn, 2) : null;
		return {
			id: account.id, plan: account.plan, membership: account.membership, requiresReauth: account.requiresReauth, quotaFailed: account.quotaFailed,
			hourlyPercent: account.hourlyPercent, weeklyPercent: account.weeklyPercent,
			hourlyBurnPerHour: hourlyBurn, weeklyBurnPerHour: weeklyBurn,
			hourlyEtaHours: eta(account.hourlyPercent, hourlyBurn), weeklyEtaHours: eta(account.weeklyPercent, weeklyBurn),
			nextAllowedAt: gate?.lastAttemptAt && gate.lastAttemptAt + cooldownMs() > now ? iso(gate.lastAttemptAt + cooldownMs()) : null,
			breakerUntil: iso(gate?.breakerUntil && gate.breakerUntil > now ? gate.breakerUntil : undefined),
		};
	});
	return { channel: "cockpit" as const, status: "ok" as const, observedAt: stored.observedAt, accounts };
}

export function readQuotaView(now = Date.now()): QuotaView {
	const state = readState();
	const records = readUsage();
	let totalTokensKnown = 0, weightedTokens = 0, requests = 0, todayTokens = 0, todayWeightedTokens = 0, lastAt = 0;
	const today = new Date(now);
	const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
	for (const row of records) {
		requests++;
		lastAt = Math.max(lastAt, row.t);
		if (!row.usage) continue;
		const total = row.usage.input + row.usage.output + row.usage.cacheRead + row.usage.cacheWrite;
		const weight = weighted(row.usage);
		totalTokensKnown += total;
		weightedTokens += weight;
		if (row.t >= dayStart) { todayTokens += total; todayWeightedTokens += weight; }
	}
	const opencode = buildOpenCode(state, records, now);
	const cockpit = buildCockpit(state, now);
	const local = {
		totalTokensKnown, weightedTokens: round(weightedTokens, 2), requests, todayTokens, todayWeightedTokens: round(todayWeightedTokens, 2),
		lastAt: lastAt > 0 ? iso(lastAt) : null, weights: WEIGHTS,
	};
	const channels: QuotaView["channels"] = [
		{ key: "opencode-go", label: "OpenCode Go", kind: "metered", status: opencode.auto.stopped ? "自动已停" : opencode.status === "never" ? "未同步" : opencode.status === "ok" ? (opencode.breakerUntil ? "熔断" : opencode.dirty ? "有新用量" : "缓存") : "需登录", ...(opencode.message ? { detail: opencode.message } : {}) },
		{ key: "cockpit", label: "Cockpit GPT / Codex", kind: "metered", status: cockpit.status === "never" ? "未同步" : "缓存", detail: cockpit.status === "ok" ? `${cockpit.accounts.length} 个账号` : undefined },
		{ key: "local", label: "本地 intranet", kind: "unlimited", status: "无限额", detail: `今日 ${Math.round(todayTokens)} Token` },
		{ key: "openrouter", label: "OpenRouter", kind: "reserved", status: "预留", detail: "未接入" },
	];
	return { codex: codexView(), generatedAt: iso(now)!, local, opencode, cockpit, channels };
}

export function readCachedOpenCodeSnapshot(): OpenCodeGoSnapshot {
	const state = readState();
	return state.opencode?.snapshot ?? { signedIn: false, reason: "never-observed", error: "尚未同步额度", meters: [], fetchedAt: new Date().toISOString() };
}

export type RefreshResult = { status: "refreshed" | "skipped" | "failed"; reason?: string; message: string; autoStopped?: boolean };
const inFlight = new Set<string>();

export async function refreshOpenCodeQuota(now = Date.now()): Promise<RefreshResult> {
	const key = "opencode-go";
	if (inFlight.has(key)) return { status: "skipped", reason: "busy", message: "同步进行中" };
	const state = readState();
	const stamp = credentialStamp();
	const autoStopped = state.auto?.stopped === true;
	const credentialChanged = !!state.gates[key]?.credentialStamp && state.gates[key]!.credentialStamp !== stamp;
	// 自动刷新因 429/403/登录失效停下后，手动同步是一次明确的人工恢复尝试，不再被冷却/无新消耗挡住。
	const gate = autoStopped
		? { ok: true as const, latestUsageAt: latestUsageAt(readUsage(), OPENCODE_PROVIDER), records: readUsage() }
		: gateFor(state, key, OPENCODE_PROVIDER, now, {
			needsPriorSuccess: () => state.opencode?.snapshot?.signedIn === true,
			credentialChanged,
		});
	if (!gate.ok) return { status: "skipped", reason: gate.reason, message: gate.message };
	const previousGate = state.gates[key] ?? { failures: 0 };
	state.gates[key] = { ...previousGate, lastAttemptAt: now, credentialStamp: stamp, ...(credentialChanged ? { breakerUntil: undefined, failures: 0, lastError: undefined } : {}) };
	writeState(state);
	inFlight.add(key);
	try {
		const snapshot = await opencodeGoSnapshot();
		const next = readState();
		const gateNow = next.gates[key] ?? { failures: 0, lastAttemptAt: now };
		if (snapshot.signedIn) {
			const observedAt = iso(now)!;
			next.opencode = { snapshot, observedAt };
			const records = readUsage();
			const weightedAt = round(groupWeighted(records, OPENCODE_PROVIDER, now), 2);
			for (const meter of snapshot.meters) {
				next.history.push({ at: now, channel: "opencode-go", resource: meter.key, usedMicroCents: meter.usedMicroCents, weightedTokens: weightedAt });
			}
			next.history = trimHistory(next.history);
			next.gates[key] = { lastAttemptAt: now, lastSuccessAt: now, seenUsageAt: latestUsageAt(records, OPENCODE_PROVIDER), failures: 0, credentialStamp: stamp };
			next.auto = { ...(next.auto ?? {}), enabled: true, stopped: false, reason: undefined, message: undefined, stoppedAt: undefined,
				lastAttemptAt: now, lastSuccessAt: now, consecutiveFailures: 0, lastError: undefined, credentialStamp: stamp };
			writeState(next);
			return { status: "refreshed", message: "已同步 OpenCode 额度" };
		}
		next.opencode = { snapshot, observedAt: iso(now)! };
		const blocked = snapshot.reason === "unauthorized" || snapshot.reason === "expired" || snapshot.reason === "invalid";
		next.gates[key] = blocked
			? { ...gateNow, failures: (gateNow.failures ?? 0) + 1, breakerUntil: now + backoffMs(), lastError: snapshot.error ?? "登录失效", credentialStamp: stamp }
			: { ...gateNow, failures: gateNow.failures ?? 0, lastError: snapshot.error, credentialStamp: stamp };
		const autoMessage = `自动刷新已停止：${snapshot.error ?? "OpenCode 需要重新登录"}`;
		next.auto = { ...(next.auto ?? {}), enabled: true, stopped: true, reason: snapshot.reason ?? "signed-out", message: autoMessage,
			stoppedAt: now, lastAttemptAt: now, lastError: snapshot.error, consecutiveFailures: (next.auto?.consecutiveFailures ?? 0) + 1, credentialStamp: stamp };
		writeState(next);
		return blocked
			? { status: "failed", reason: snapshot.reason ?? "signed-out", message: snapshot.error ?? "OpenCode 登录失效，已暂停自动同步", autoStopped: true }
			: { status: "failed", reason: snapshot.reason ?? "signed-out", message: snapshot.error ?? "尚未登录 OpenCode Console", autoStopped: true };
	} catch (error) {
		const next = readState();
		const gateNow = next.gates[key] ?? { failures: 0, lastAttemptAt: now };
		const message = error instanceof Error ? error.message : "OpenCode 额度同步失败";
		const status = error instanceof OpenCodeGoError ? error.status : 0;
		const risk = status === 429 || status === 403;
		next.gates[key] = { ...gateNow, lastAttemptAt: now, failures: (gateNow.failures ?? 0) + 1, breakerUntil: now + backoffMs(), lastError: message, credentialStamp: stamp };
		if (risk) {
			const reason = status === 429 ? "rate-limit" : "risk-control";
			const autoMessage = `自动刷新已停止：${message}`;
			next.auto = { ...(next.auto ?? {}), enabled: true, stopped: true, reason, message: autoMessage,
				stoppedAt: now, lastAttemptAt: now, lastError: message, consecutiveFailures: (next.auto?.consecutiveFailures ?? 0) + 1, credentialStamp: stamp };
			writeState(next);
			return { status: "failed", reason, message: autoMessage, autoStopped: true };
		}
		writeState(next);
		return { status: "failed", reason: "upstream-error", message };
	} finally {
		inFlight.delete(key);
	}
}

/** 30 秒自动刷新：绕开手动冷却/Dirty 闸门；429/403/登录失效立即停，5xx/网络类 502 只记错下轮重试。 */
export async function refreshOpenCodeQuotaAuto(now = Date.now()): Promise<RefreshResult> {
	const key = "opencode-go";
	if (inFlight.has(key)) return { status: "skipped", reason: "busy", message: "同步进行中" };
	let state = readState();
	let auto = state.auto ?? {};
	if (auto.enabled === false) return { status: "skipped", reason: "disabled", message: "自动刷新已关闭" };
	const stamp = credentialStamp();
	if (auto.stopped) {
		const authOrAuthz = ["rate-limit", "risk-control", "auth", "missing", "invalid", "expired", "unauthorized", "signed-out"].includes(auto.reason ?? "");
		const credentialChanged = typeof auto.credentialStamp === "number" && auto.credentialStamp !== stamp;
		if (!(authOrAuthz && credentialChanged)) return { status: "skipped", reason: "auto-stopped", message: auto.message ?? "自动刷新已停止", autoStopped: true };
		state = { ...state, auto: { ...auto, stopped: false, reason: undefined, message: undefined, stoppedAt: undefined, consecutiveFailures: 0, lastError: undefined } };
		writeState(state);
	}
	inFlight.add(key);
	const baseAuto = readState().auto ?? {};
	try {
		const snapshot = await opencodeGoSnapshot();
		const next = readState();
		const currentAuto = next.auto ?? baseAuto;
		if (snapshot.signedIn) {
			const observedAt = iso(now)!;
			next.opencode = { snapshot, observedAt };
			const records = readUsage();
			const weightedAt = round(groupWeighted(records, OPENCODE_PROVIDER, now), 2);
			for (const meter of snapshot.meters) {
				next.history.push({ at: now, channel: "opencode-go", resource: meter.key, usedMicroCents: meter.usedMicroCents, weightedTokens: weightedAt });
			}
			next.history = trimHistory(next.history);
			const previousGate = next.gates[key] ?? { failures: 0 };
			next.gates[key] = { ...previousGate, lastSuccessAt: now, seenUsageAt: latestUsageAt(records, OPENCODE_PROVIDER), failures: 0, lastError: undefined, breakerUntil: undefined, credentialStamp: stamp };
			next.auto = { ...currentAuto, enabled: true, stopped: false, reason: undefined, message: undefined, stoppedAt: undefined,
				lastAttemptAt: now, lastSuccessAt: now, consecutiveFailures: 0, lastError: undefined, credentialStamp: stamp };
			writeState(next);
			return { status: "refreshed", message: "已自动同步 OpenCode 额度" };
		}
		const message = `自动刷新已停止：${snapshot.error ?? "OpenCode 需要重新登录"}`;
		next.opencode = { snapshot, observedAt: iso(now)! };
		next.auto = { ...currentAuto, enabled: true, stopped: true, reason: snapshot.reason ?? "signed-out", message,
			stoppedAt: now, lastAttemptAt: now, lastError: snapshot.error, consecutiveFailures: (currentAuto.consecutiveFailures ?? 0) + 1, credentialStamp: stamp };
		writeState(next);
		return { status: "failed", reason: snapshot.reason ?? "signed-out", message, autoStopped: true };
	} catch (error) {
		const message = error instanceof Error ? error.message : "OpenCode 额度同步失败";
		const status = error instanceof OpenCodeGoError ? error.status : 0;
		const risk = status === 429 || status === 403;
		const next = readState();
		const currentAuto = next.auto ?? baseAuto;
		if (risk) {
			const reason = status === 429 ? "rate-limit" : "risk-control";
			const stoppedMessage = `自动刷新已停止：${message}`;
			next.auto = { ...currentAuto, enabled: true, stopped: true, reason, message: stoppedMessage,
				stoppedAt: now, lastAttemptAt: now, lastError: message, consecutiveFailures: (currentAuto.consecutiveFailures ?? 0) + 1, credentialStamp: stamp };
			writeState(next);
			return { status: "failed", reason, message: stoppedMessage, autoStopped: true };
		}
		// 502 / 5xx / 超时按一次意外失败处理：保留快照，下一轮 30 秒继续。
		next.auto = { ...currentAuto, enabled: true, lastAttemptAt: now, lastError: message, consecutiveFailures: (currentAuto.consecutiveFailures ?? 0) + 1 };
		writeState(next);
		return { status: "failed", reason: "transient", message };
	} finally {
		inFlight.delete(key);
	}
}

export function beginCockpitRefresh(accountId: string, now = Date.now()): { allowed: true } | { allowed: false; reason: string; retryAt?: number; message: string } {
	const state = readState();
	const key = `cockpit:${accountId}`;
	const gate = gateFor(state, key, COCKPIT_PROVIDER, now, { needsPriorSuccess: () => !!state.gates[key]?.lastSuccessAt });
	if (!gate.ok) return { allowed: false, reason: gate.reason, ...(gate.retryAt ? { retryAt: gate.retryAt } : {}), message: gate.message };
	const previous = state.gates[key] ?? { failures: 0 };
	state.gates[key] = { ...previous, lastAttemptAt: now };
	writeState(state);
	return { allowed: true };
}

export function finishCockpitRefresh(accountId: string, outcome: "ok" | "failed", now = Date.now(), message?: string) {
	const state = readState();
	const key = `cockpit:${accountId}`;
	const gate = state.gates[key] ?? { failures: 0, lastAttemptAt: now };
	if (outcome === "ok") {
		state.gates[key] = { lastAttemptAt: now, lastSuccessAt: now, seenUsageAt: latestUsageAt(readUsage(), COCKPIT_PROVIDER), failures: 0 };
	} else {
		state.gates[key] = { ...gate, lastAttemptAt: now, failures: (gate.failures ?? 0) + 1, breakerUntil: now + backoffMs(), lastError: message ?? "Cockpit 配额刷新失败" };
	}
	writeState(state);
}

/** Cockpit 页面读取快照时顺带落盘：不发起额外上游请求，只在数值变化时追加差分样本。 */
export function recordCockpitSnapshot(snapshot: CockpitSnapshot, now = Date.now()) {
	try {
		const accounts: CockpitStored["accounts"] = snapshot.accounts.map(account => ({
			id: account.id, email: account.email, plan: account.plan, membership: account.membership,
			requiresReauth: account.requiresReauth, hourlyPercent: account.hourlyPercent, weeklyPercent: account.weeklyPercent, quotaFailed: account.quotaFailed,
		}));
		const state = readState();
		const nextSnapshot: CockpitStored = { running: snapshot.running, accounts };
		const before = state.cockpit?.snapshot;
		const sameAccount = (a: CockpitStored["accounts"][number] | undefined, b: CockpitStored["accounts"][number]) => !!a &&
			a.id === b.id && a.email === b.email && a.plan === b.plan && a.membership === b.membership &&
			a.requiresReauth === b.requiresReauth && a.hourlyPercent === b.hourlyPercent && a.weeklyPercent === b.weeklyPercent && a.quotaFailed === b.quotaFailed;
		const changed = !before || before.running !== nextSnapshot.running || before.accounts.length !== accounts.length ||
			accounts.some((account, index) => !sameAccount(before.accounts[index], account));
		const records = readUsage();
		const weightedAt = round(groupWeighted(records, COCKPIT_PROVIDER, now), 2);
		if (changed) for (const account of accounts) {
			const key = `cockpit:${account.id}`;
			if (account.hourlyPercent !== null) state.history.push({ at: now, channel: "cockpit", resource: `${key}:hourly`, remainingPercent: account.hourlyPercent, weightedTokens: weightedAt });
			if (account.weeklyPercent !== null) state.history.push({ at: now, channel: "cockpit", resource: `${key}:weekly`, remainingPercent: account.weeklyPercent, weightedTokens: weightedAt });
		}
		state.cockpit = { snapshot: nextSnapshot, observedAt: iso(now)! };
		state.history = trimHistory(state.history);
		writeState(state);
	} catch { /* 观测落盘失败不影响 Cockpit 读取 */ }
}
