// Codex 额度与 Token 的关系：Token 分非缓存输入、缓存读、缓存写、输出（含推理，不重复计）。
// 由同类单模型额度变化区间做非负最小二乘：Δ额度 = β输入·Δ输入 + β其他·Δ其他；
// 相对权重 = β其他 / β输入，输入恒为 1。样本不足或类别间无法区分时保留未知，不套用单价。
export type TokenUsage = { input: number; cacheRead: number; cacheWrite: number; output: number; reasoning: number };
export type WindowSample = { at: number; reset: number; duration: number; used: number; models: Record<string, TokenUsage> };
export type ModelWeight = { input: 1; cacheRead: number | null; cacheWrite: number | null; output: number | null };
export type ModelEstimate = {
	model: string;
	total: number;
	tokens: TokenUsage;
	samples: number;
	weights: ModelWeight | null;
	perPoint: number | null;
};
export type CurvePoint = { at: number; usedPercent: number };
export type WindowEstimate = {
	duration: number;
	reset: number;
	used: number;
	rate: number;
	eta: number | null;
	curve: CurvePoint[];
	models: ModelEstimate[];
};
type Observation = { points: number; delta: TokenUsage };
const CATS = ["input", "cacheRead", "cacheWrite", "output"] as const;
type Cat = (typeof CATS)[number];
const WINDOW_JITTER = 120000;

export const zeroTokens = (): TokenUsage => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0 });
export const totalTokens = (u: TokenUsage) => u.input + u.cacheRead + u.cacheWrite + u.output;
export const sameWindow = (a: { duration: number; reset: number }, b: { duration: number; reset: number }) =>
	a.duration === b.duration && Math.abs(a.reset - b.reset) <= WINDOW_JITTER;

function solve(A: number[][], b: number[]): number[] | null {
	const n = A.length;
	const m = A.map((row, i) => [...row, b[i]]);
	for (let col = 0; col < n; col++) {
		let pivot = col;
		for (let row = col + 1; row < n; row++) if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
		if (Math.abs(m[pivot][col]) < 1e-12) return null;
		if (pivot !== col) [m[pivot], m[col]] = [m[col], m[pivot]];
		const d = m[col][col];
		for (let j = col; j <= n; j++) m[col][j] /= d;
		for (let row = 0; row < n; row++) {
			if (row === col) continue;
			const f = m[row][col];
			if (!f) continue;
			for (let j = col; j <= n; j++) m[row][j] -= f * m[col][j];
		}
	}
	return m.map((row) => row[n]);
}

function determinant(A: number[][]) {
	const n = A.length;
	const m = A.map((row) => [...row]);
	let det = 1;
	for (let col = 0; col < n; col++) {
		let pivot = col;
		for (let row = col + 1; row < n; row++) if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
		if (Math.abs(m[pivot][col]) < 1e-12) return 0;
		if (pivot !== col) {
			[pivot, col] = [col, pivot];
			[m[pivot], m[col]] = [m[col], m[pivot]];
			det = -det;
		}
		det *= m[col][col];
		for (let row = col + 1; row < n; row++) {
			const f = m[row][col] / m[col][col];
			for (let j = col; j < n; j++) m[row][j] -= f * m[col][j];
		}
	}
	return det;
}

export function fitWeights(observations: Observation[]): { weights: ModelWeight; perPoint: number } | null {
	if (observations.length < 4) return null;
	const selected: Cat[] = [];
	for (const cat of CATS) {
		const positives = observations.filter((o) => o.delta[cat] > 0).length;
		if (positives >= 2) selected.push(cat);
		if (cat === "input" && positives < 2) return null;
	}
	if (!selected.includes("input") || selected.length < 2) return null;
	const k = selected.length;
	if (observations.length < k + 2) return null;
	const X = observations.map((o) => selected.map((cat) => o.delta[cat]));
	const y = observations.map((o) => o.points);
	const norms = selected.map((_, j) => Math.sqrt(X.reduce((sum, row) => sum + row[j] ** 2, 0)));
	if (norms.some((n) => !(n > 0))) return null;
	const G = selected.map((_, j) =>
		selected.map((_, l) => X.reduce((sum, row) => sum + (row[j] / norms[j]) * (row[l] / norms[l]), 0)),
	);
	// 相关性矩阵接近奇异说明几类 token 总是一起同比例变化，无法拆出各自权重。
	if (k > 1 && !(determinant(G) > 0.005)) return null;
	const rhs = selected.map((_, j) => X.reduce((sum, row, i) => sum + (row[j] / norms[j]) * y[i], 0));
	let best: { sse: number; beta: number[] } | null = null;
	for (let mask = 1; mask < 1 << k; mask++) {
		const idx = selected.map((_, j) => j).filter((j) => mask & (1 << j));
		if (!idx.includes(0)) continue; // 输入必须参与，否则没有归一化基准
		const A = idx.map((j) => idx.map((l) => G[j][l]));
		const v = solve(
			A,
			idx.map((j) => rhs[j]),
		);
		if (!v || v.some((x) => x < -1e-7)) continue;
		const beta = new Array(k).fill(0);
		idx.forEach((j, i) => (beta[j] = Math.max(0, v[i]) / norms[j]));
		let sse = 0;
		for (let i = 0; i < observations.length; i++) {
			let predicted = 0;
			for (let j = 0; j < k; j++) predicted += beta[j] * X[i][j];
			sse += (predicted - y[i]) ** 2;
		}
		if (!best || sse < best.sse - 1e-9) best = { sse, beta };
	}
	if (!best || !(best.beta[0] > 0)) return null;
	const baseline = y.reduce((sum, point) => sum + point ** 2, 0);
	if (baseline > 0 && best.sse > baseline * 0.5) return null; // 拟合连一半的额度变化都解释不了。
	const weights: ModelWeight = { input: 1, cacheRead: null, cacheWrite: null, output: null };
	for (let j = 1; j < k; j++) {
		const cat = selected[j] as Exclude<Cat, "input">;
		weights[cat] = Number((best.beta[j] / best.beta[0]).toPrecision(4));
	}
	const perPoint = Math.round(1 / best.beta[0]);
	return Number.isSafeInteger(perPoint) && perPoint > 0 ? { weights, perPoint } : null;
}

function observationsFor(history: WindowSample[], s: WindowSample): Map<string, Observation[]> {
	const result = new Map<string, Observation[]>();
	const samples = history.filter((x) => x.at <= s.at && sameWindow(x, s)).sort((a, b) => a.at - b.at);
	if (!samples.some((x) => x.at === s.at)) samples.push(s);
	for (let i = 1; i < samples.length; i++) {
		const prev = samples[i - 1];
		const cur = samples[i];
		if (!(cur.used > prev.used) || !prev.models || !cur.models) continue;
		const names = new Set([...Object.keys(prev.models), ...Object.keys(cur.models)]);
		let changed: string | null = null;
		let delta: TokenUsage | null = null;
		let invalid = false;
		for (const model of names) {
			const before = prev.models[model] ?? zeroTokens();
			const after = cur.models[model] ?? zeroTokens();
			const d: TokenUsage = {
				input: after.input - before.input,
				cacheRead: after.cacheRead - before.cacheRead,
				cacheWrite: after.cacheWrite - before.cacheWrite,
				output: after.output - before.output,
				reasoning: after.reasoning - before.reasoning,
			};
			if (d.input < 0 || d.cacheRead < 0 || d.cacheWrite < 0 || d.output < 0) {
				invalid = true;
				break;
			}
			if (CATS.some((cat) => d[cat] !== 0)) {
				if (changed !== null) {
					changed = null;
					delta = null;
					break;
				}
				changed = model;
				delta = d;
			}
		}
		if (invalid || !changed || !delta || totalTokens(delta) <= 0) continue;
		const list = result.get(changed) ?? [];
		list.push({ points: cur.used - prev.used, delta });
		result.set(changed, list);
	}
	return result;
}

const CURVE_MAX_POINTS = 180;
const CURVE_RETENTION_MS = 32 * 24 * 3_600_000;
function curvePoints(s: WindowSample, history: WindowSample[]): CurvePoint[] {
	const start = s.reset - s.duration;
	const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value * 100) / 100));
	const points = new Map<number, CurvePoint>();
	for (const item of history) {
		if (!sameWindow(item, s) || item.at > s.at || item.at < start) continue;
		points.set(item.at, {at: item.at, usedPercent: clamp(item.used)});
	}
	if (start <= s.at && !points.has(start)) points.set(start, {at: start, usedPercent: 0});
	points.set(s.at, {at: s.at, usedPercent: clamp(s.used)});
	const sorted = [...points.values()].sort((a, b) => a.at - b.at);
	if (sorted.length <= CURVE_MAX_POINTS) return sorted;
	const sampled: CurvePoint[] = [];
	const last = sorted.length - 1;
	for (let i = 0; i < CURVE_MAX_POINTS; i++) sampled.push(sorted[Math.round(i * last / (CURVE_MAX_POINTS - 1))]);
	return sampled;
}

/** Thin Codex sample history by age so long windows keep their shape without unbounded files. */
export function thinHistory(samples: WindowSample[], keepMs = CURVE_RETENTION_MS): WindowSample[] {
	if (!samples.length) return [];
	const newest = samples.reduce((max, item) => Math.max(max, item.at), 0);
	const groups = new Map<string, WindowSample[]>();
	for (const item of samples) {
		if (newest - item.at > keepMs) continue;
		const key = `${item.duration}:${Math.round(item.reset / 300000)}`;
		const list = groups.get(key) ?? [];
		list.push(item);
		groups.set(key, list);
	}
	const buckets = [
		{maxAge: 3_600_000, size: 0},
		{maxAge: 6 * 3_600_000, size: 5 * 60_000},
		{maxAge: 7 * 24 * 3_600_000, size: 3_600_000},
		{maxAge: keepMs, size: 6 * 3_600_000},
	] as const;
	const kept: WindowSample[] = [];
	for (const list of groups.values()) {
		list.sort((a, b) => a.at - b.at);
		let lastBucket = "";
		let current: WindowSample[] = [];
		for (const item of list) {
			const age = newest - item.at;
			const bucket = buckets.find(entry => age <= entry.maxAge) ?? buckets[buckets.length - 1];
			if (bucket.size === 0) { kept.push(item); current = []; lastBucket = ""; continue; }
			const key = `${bucket.size}:${Math.floor(item.at / bucket.size)}`;
			if (key === lastBucket && current.length) { kept[kept.length - 1] = item; current = [item]; }
			else { kept.push(item); current = [item]; lastBucket = key; }
		}
	}
	return kept.sort((a, b) => a.at - b.at);
}

export function estimate(s: WindowSample, history: WindowSample[]): WindowEstimate {
	const start = s.reset - s.duration;
	const elapsed = s.at - start;
	const rate = elapsed > 0 ? (s.used * 3600000) / elapsed : 0;
	const eta = s.used >= 100 ? s.at : rate > 0 ? s.at + ((100 - s.used) * 3600000) / rate : null;
	const curve = curvePoints(s, history);
	const observations = observationsFor(history, s);
	const models = Object.entries(s.models).map(([model, tokens]) => {
		const list = observations.get(model) ?? [];
		const fit = fitWeights(list);
		return {
			model,
			total: totalTokens(tokens),
			tokens,
			samples: list.length,
			weights: fit?.weights ?? null,
			perPoint: fit?.perPoint ?? null,
		};
	});
	return { duration: s.duration, reset: s.reset, used: s.used, rate, eta, curve, models };
}
