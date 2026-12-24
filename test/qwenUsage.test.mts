// Run with node --experimental-strip-types --test test/qwenUsage.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { qwenUsage } from "../server/usage/qwen-usage.mts";

const now = Date.parse("2026-12-16T12:00:00.000Z");
const line = (provider: string, model: string, at: string, input: number, output: number) =>
	JSON.stringify({ type: "message", timestamp: at, message: { role: "assistant", provider, model, timestamp: Date.parse(at), usage: { input, output, cacheRead: 0, cacheWrite: 0 } } });

test("aggregates only Qwen Token Plan assistant turns from local sessions", async t => {
	const root = await mkdtemp(join(tmpdir(), "qwen-usage-"));
	t.after(() => rm(root, { recursive: true }));
	await mkdir(join(root, "sessions", "a"), { recursive: true });
	await writeFile(join(root, "sessions", "a", "one.jsonl"), [
		line("qwen-token-plan-individual-cn", "deepseek-v4.1-flash", "2026-12-16T09:00:00.000Z", 1000, 200),
		line("qwen-token-plan-individual-cn", "deepseek-v4.1-flash", "2026-12-16T10:00:00.000Z", 500, 100),
		line("qwen-token-plan-individual-cn", "qwen4-max", "2026-12-14T20:00:00.000Z", 300, 50), // 本地时间 12-15
		line("openai-codex", "gpt-6.3-astra", "2026-12-16T11:00:00.000Z", 9000, 9000),
		JSON.stringify({ type: "message", timestamp: "2026-12-16T11:30:00.000Z", message: { role: "assistant", provider: "qwen-token-plan-cn", model: "x", usage: { input: 1, output: 1 } } }),
		"{not json",
	].join("\n"));
	const usage = qwenUsage(root, now);
	assert.deepEqual(usage.days.map(d => [d.date, d.requests, d.input, d.output, d.total]), [
		["2026-12-15", 1, 300, 50, 350],
		["2026-12-16", 2, 1500, 300, 1800],
	]);
	assert.deepEqual(usage.models.map(m => [m.model, m.requests, m.total]), [
		["deepseek-v4.1-flash", 2, 1800],
		["qwen4-max", 1, 350],
	]);
	assert.equal(usage.lastAt, "2026-12-16T10:00:00.000Z");
	assert.equal(usage.truncated, false);
	assert.ok(usage.scannedBytes > 0);
});

test("ignores sessions older than the window and missing directories", async t => {
	const root = await mkdtemp(join(tmpdir(), "qwen-usage-"));
	t.after(() => rm(root, { recursive: true }));
	assert.deepEqual(qwenUsage(root, now), { days: [], models: [], lastAt: null, scannedBytes: 0, truncated: false });
	await mkdir(join(root, "sessions"), { recursive: true });
	await writeFile(join(root, "sessions", "old.jsonl"), line("qwen-token-plan-cn", "old", "2026-11-01T00:00:00.000Z", 10, 10));
	const usage = qwenUsage(root, now);
	assert.deepEqual(usage.days, []);
	assert.equal(usage.lastAt, null);
});
