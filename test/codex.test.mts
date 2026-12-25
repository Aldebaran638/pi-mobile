import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const dir = await fs.mkdtemp(path.join(tmpdir(), "pi-meter-"));
process.env.PI_CODING_AGENT_DIR = dir;
process.env.PI_MOBILE_USAGE_FILE = path.join(dir, "worker");
const { records, estimate, migrateSamples } = await import("../server/usage/codex.mts");
const { fitWeights } = await import("../server/usage/codex-weights.mts");
test("Pi and Mobile overlap counted once, distinct calls added incrementally, token categories kept", async () => {
	try {
		const file = path.join(dir, "sessions", "project", "test.jsonl");
		await fs.mkdir(path.dirname(file), { recursive: true });
		const t = Date.now() - 1000;
		const row = {
			provider: "openai-codex",
			model: "A",
			usage: { input: 2, output: 3, cacheRead: 5, cacheWrite: 1, reasoning: 1 },
		};
		await fs.writeFile(process.env.PI_MOBILE_USAGE_FILE!, JSON.stringify({ ...row, t }) + "\n");
		const line = (timestamp: number, provider = row.provider) =>
			JSON.stringify({ message: { ...row, provider, timestamp, role: "assistant" } }) + "\n";
		await fs.writeFile(file, line(t) + line(t + 1, "openai") + line(t + 2).slice(0, 10));
		assert.deepEqual(await records(Date.now()), [{ model: "A", t, usage: row.usage }]);
		await fs.appendFile(file, line(t + 2).slice(10));
		assert.equal((await records(Date.now())).length, 2);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
});
const hour = 3600000;
const usage = (input: number, cr: number, cw: number, out: number) => ({
	input,
	cacheRead: cr,
	cacheWrite: cw,
	output: out,
	reasoning: 0,
});
const span = (used: number, models: Record<string, ReturnType<typeof usage>>, reset = 5 * hour, at = hour) => ({
	duration: 5 * hour,
	at,
	reset,
	used,
	models,
});
test("window mean, ahead of reset, on budget, zero and exhausted", () => {
	for (const hours of [5, 168]) {
		const duration = hours * hour;
		const make = (used: number, at: number) => ({ ...span(used, {}, duration, at), duration });
		const s = make(50, hour);
		assert.equal(estimate(s, []).eta, 2 * hour);
		assert.equal(estimate(make(50, duration / 2), []).eta, duration);
		assert.equal(estimate(make(0, hour), []).eta, null);
		assert.equal(estimate(make(100, hour), []).eta, hour);
	}
});
test("mixed models, old windows and proportional compositions do not invent coefficients", () => {
	const h = [
		span(0, { A: usage(0, 0, 0, 0) }),
		span(1, { A: usage(10, 0, 0, 0) }),
		span(2, { A: usage(10, 0, 0, 0), B: usage(10, 0, 0, 0) }),
		span(4, { A: usage(510, 0, 0, 0), B: usage(10, 0, 0, 0) }),
		span(6, { A: usage(1010, 0, 0, 0), B: usage(10, 0, 0, 0) }),
	];
	const out = estimate(h[4], h).models[0];
	assert.equal(out.samples, 3);
	assert.equal(out.weights, null);
	assert.equal(out.perPoint, null);
});
test("four token categories recover independent weights; legacy snapshots rebuild from matched totals", () => {
	const obs = [
		[9, [500, 1000, 0, 100]],
		[11, [100, 4000, 600, 100]],
		[22, [1000, 1000, 1000, 200]],
		[10, [0, 6000, 200, 100]],
		[19, [800, 2000, 0, 300]],
		[11, [200, 3000, 1200, 0]],
	];
	const fit = fitWeights(
		obs.map(([points, d]) => ({ points: points as number, delta: usage(...(d as [number, number, number, number])) })),
	);
	assert.deepEqual(fit?.weights, { input: 1, cacheRead: 0.1, cacheWrite: 0.5, output: 3 });
	const rows = [{ t: 20, model: "A", usage: usage(1000, 1000, 200, 100) }];
	const [migrated] = migrateSamples([{ at: 20, reset: 30, duration: 10, used: 2, totals: { A: 2300 } }], rows);
	assert.deepEqual(migrated.models.A, rows[0].usage);
	assert.equal(migrateSamples([{ at: 20, reset: 30, duration: 10, used: 2, totals: { A: 999 } }], rows).length, 0);
});
test("independent weights fit only with enough separable observations and handle reset jitter", () => {
	const obs = [
		[14, [1000, 1000, 0, 100]],
		[19, [1000, 3000, 0, 200]],
		[30, [2000, 1000, 0, 300]],
		[13, [500, 5000, 0, 100]],
		[29, [1500, 2000, 0, 400]],
	];
	const fit = fitWeights(
		obs.map(([points, d]) => ({ points: points as number, delta: usage(...(d as [number, number, number, number])) })),
	);
	assert.deepEqual(fit?.weights, { input: 1, cacheRead: 0.1, cacheWrite: null, output: 3 });
	assert.equal(fit?.perPoint, 100);
	assert.equal(
		fitWeights(
			obs
				.slice(0, 4)
				.map(([points, d]) => ({ points: points as number, delta: usage(...(d as [number, number, number, number])) })),
		),
		null,
	);
	let used = 0;
	const sum = [0, 0, 0, 0];
	const hist = [span(0, { A: usage(0, 0, 0, 0) }, 5 * hour, hour - 1)];
	for (const [index, [points, d]] of obs.entries()) {
		used += points as number;
		const delta = d as [number, number, number, number];
		for (let j = 0; j < 4; j++) sum[j] += delta[j];
		hist.push(span(used, { A: usage(...(sum as [number, number, number, number])) }, 5 * hour + (index % 2), hour + index));
	}
	assert.equal(estimate(hist.at(-1)!, hist).models[0].weights?.cacheRead, 0.1);
	assert.equal(estimate(hist.at(-1)!, hist).models[0].weights?.output, 3);
});
