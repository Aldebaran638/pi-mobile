// Codex 额度曲线：窗口起点补 0、当前快照收尾，按时间排序并抽稀到 180 点以内。
import assert from "node:assert/strict";
import {estimate, thinHistory, type WindowSample} from "../server/usage/codex-weights.mts";

const T0 = Date.parse("2026-12-25T10:00:00.000Z");
const hour = 3_600_000;
const sample = (at: number, used: number, duration = 5 * hour, reset = T0 + duration): WindowSample => ({
	at, reset, duration, used, models: {},
});

const history = [sample(T0 + 10_000, 5), sample(T0 + 20_000, 12), sample(T0 + 30_000, 30)];
const result = estimate(sample(T0 + 30_000, 30), history);
assert.equal(result.curve[0]!.at, T0);
assert.equal(result.curve[0]!.usedPercent, 0);
assert.equal(result.curve.at(-1)!.at, T0 + 30_000);
assert.equal(result.curve.at(-1)!.usedPercent, 30);
assert.ok(result.curve.every((point, index) => index === 0 || point.at > result.curve[index - 1]!.at), "curve points are ordered");

const dense: WindowSample[] = Array.from({length: 400}, (_, index) => sample(T0 + index * 10_000, Math.min(100, index / 4)));
assert.equal(estimate(dense.at(-1)!, dense).curve.length, 180, "dense history is downsampled");

const old = sample(T0 - 40 * 24 * hour, 50);
const recent = sample(T0, 10);
const thinned = thinHistory([old, recent]);
assert.equal(thinned.length, 1);
assert.equal(thinned[0]!.at, T0, "samples older than retention are dropped");
console.log("PASS Codex quota curve: start zero, end snapshot, ordering, downsampling and retention");
