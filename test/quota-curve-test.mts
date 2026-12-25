// OpenCode 额度消耗曲线：只取当前窗口样本、按时间抽稀，并保留长周期历史。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {readQuotaView, recordCockpitSnapshot} from "../server/usage/quota-observe.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-quota-curve-"));
const quotaFile = path.join(root, "observations.json");
process.env.PI_MOBILE_QUOTA_FILE = quotaFile;
process.env.PI_MOBILE_USAGE_FILE = path.join(root, "usage.jsonl");
process.env.XDG_DATA_HOME = path.join(root, "xdg");
const T0 = Date.parse("2026-12-25T10:00:00.000Z");
const now = T0 + 3_600_000;
const limit = 1_200_000_000;
const history: Array<Record<string, unknown>> = [
	{at: T0 - 600_000, channel: "opencode-go", resource: "fiveHour", usedMicroCents: 60_000_000, weightedTokens: 0},
	{at: T0 - 40 * 24 * 3_600_000, channel: "opencode-go", resource: "fiveHour", usedMicroCents: 10_000_000, weightedTokens: 0},
];
for (let i = 0; i < 300; i++) {
	history.push({at: T0 + 10_000 + i * 10_000, channel: "opencode-go", resource: "fiveHour", usedMicroCents: 120_000_000 + i * 1_000_000, weightedTokens: i * 1000});
}
const snapshot = {
	signedIn: true,
	product: "go",
	resumability: "renewing",
	termEndsAt: "2027-01-23T05:21:36.000Z",
	cancelAtPeriodEnd: false,
	meters: [
		{key: "fiveHour", startsAt: new Date(T0).toISOString(), resetsAt: new Date(T0 + 5 * 3_600_000).toISOString(), limitMicroCents: limit, usedMicroCents: 420_000_000},
		{key: "week", startsAt: new Date(T0 - 4 * 24 * 3_600_000).toISOString(), resetsAt: new Date(T0 + 3 * 24 * 3_600_000).toISOString(), limitMicroCents: 3_000_000_000, usedMicroCents: 900_000_000},
		{key: "month", startsAt: null, resetsAt: new Date(T0 + 30 * 24 * 3_600_000).toISOString(), limitMicroCents: 6_000_000_000, usedMicroCents: 1_800_000_000},
	],
	activity: {startsAt: new Date(T0).toISOString(), daily: []},
	fetchedAt: new Date(now).toISOString(),
};
fs.writeFileSync(quotaFile, JSON.stringify({
	format: 1,
	opencode: {snapshot, observedAt: new Date(now).toISOString()},
	gates: {},
	history,
}));
try {
	const view = readQuotaView(now);
	const five = view.opencode.meters.find(meter => meter.key === "fiveHour")!;
	const curve = five.curve ?? [];
	assert.ok(curve.length >= 2 && curve.length <= 180, `expected a compact curve, got ${curve.length}`);
	assert.ok(curve.every(point => point.at >= T0), "points before the current window must be excluded");
	assert.ok(curve.at(-1)!.at === now, "current observed snapshot is the final point");
	assert.equal(curve.at(-1)!.usedPercent, 35, "final point uses the current snapshot percentage");
	const first = curve[0]!;
	assert.equal(first.at, T0, "curve starts at the meter window start");
	assert.equal(first.usedPercent, 0, "window starts at zero used percent");
	const week = view.opencode.meters.find(meter => meter.key === "week")!;
	assert.equal(week.curve?.[0]?.at, T0 - 4 * 24 * 3_600_000);
	assert.equal(week.curve?.[0]?.usedPercent, 0);
	assert.equal(week.curve?.at(-1)?.at, now, "curve ends at the current read time");
	assert.ok((week.curve?.length ?? 0) >= 2, "each meter gets its own curve");

	recordCockpitSnapshot({running: true, accounts: []}, now + 1000);
	const saved = JSON.parse(fs.readFileSync(quotaFile, "utf8")) as {history: Array<{at: number}>};
	assert.ok(saved.history.every(row => row.at >= now - 32 * 24 * 3_600_000), "history older than retention is dropped");
	console.log("PASS quota curves: window filtering, downsampling and long history retention");
} finally {
	fs.rmSync(root, {recursive: true, force: true});
}
