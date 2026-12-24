// 多渠道额度观测: 默认读缓存、冷却/Dirty/熔断闸门、燃速/ETA/重置对比与本地 Token 折算。
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { readQuotaView, refreshOpenCodeQuota, recordCockpitSnapshot, beginCockpitRefresh, finishCockpitRefresh } from "../server/usage/quota-observe.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-quota-"));
const quotaFile = path.join(root, "observations.json");
const usageFile = path.join(root, "usage.jsonl");
process.env.PI_MOBILE_QUOTA_FILE = quotaFile;
process.env.PI_MOBILE_USAGE_FILE = usageFile;
process.env.PI_MOBILE_QUOTA_COOLDOWN_MS = "60000";
process.env.PI_MOBILE_QUOTA_BACKOFF_MS = "60000";
process.env.XDG_DATA_HOME = path.join(root, "xdg");

let fiveUsed = 100_000_000;
let mode = "ok";
let statusCalls = 0;
const T0 = Date.UTC(2026, 11, 23, 6, 0, 0);
const upstream = http.createServer((req, res) => {
	if (req.url === "/api/go/status") statusCalls++;
	if (mode === "error") { res.writeHead(500).end("upstream down"); return; }
	if (req.url === "/api/go/status") {
		res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
			product: "go", resumability: "renewing", termEndsAt: "2027-01-23T05:21:36.000Z", cancelAtPeriodEnd: false,
			access: { meters: {
				fiveHour: { startsAt: new Date(T0).toISOString(), resetsAt: new Date(T0 + 3_600_000 + 2 * 3_600_000).toISOString(), limitMicroCents: "120000000", usedMicroCents: String(fiveUsed) },
				week: { startsAt: null, resetsAt: new Date(T0 + 3_600_000 + 72 * 3_600_000).toISOString(), limitMicroCents: "3000000000", usedMicroCents: "0" },
				month: { startsAt: null, resetsAt: null, limitMicroCents: "6000000000", usedMicroCents: "1500000000" },
			} },
		}));
		return;
	}
	if (req.url === "/api/activity/go") {
		res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ startsAt: new Date(T0).toISOString(), daily: [] }));
		return;
	}
	res.writeHead(404).end();
});
await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const upstreamPort = upstream.address().port;
const credentialDir = path.join(root, "xdg", "opencode-console");
fs.mkdirSync(credentialDir, { recursive: true });
fs.writeFileSync(path.join(credentialDir, "credential.json"), JSON.stringify({
	server: `http://127.0.0.1:${upstreamPort}`, access: "secret-access", refresh: "secret-refresh", expires: Date.now() + 86_400_000, orgID: "org", email: "secret@example.test",
}));

function usage(t, provider, input, output = 0, cacheRead = 0, cacheWrite = 0) {
	fs.appendFileSync(process.env.PI_MOBILE_USAGE_FILE, JSON.stringify({ t, file: "f", entry: `${t}-${provider}`, provider, model: "m", purpose: "chat", status: "ok", usage: { input, output, cacheRead, cacheWrite } }) + "\n");
}
const readFile = () => JSON.parse(fs.readFileSync(quotaFile, "utf8"));

try {
	// 1. 默认纯本地读取：不请求上游；本地加权与渠道列表正确。
	usage(T0 - 1000, "opencode-go", 1000, 100, 0, 1.25 * 100);
	let view = readQuotaView(T0);
	assert.equal(statusCalls, 0, "readQuotaView must not call upstream");
	assert.equal(view.opencode.status, "never");
	assert.equal(view.cockpit.status, "never");
	assert.equal(view.local.requests, 1);
	assert.equal(view.local.weightedTokens, 1000 + 300 + 125 * 1.25);
	assert.equal(view.local.totalTokensKnown, 1000 + 100 + 125);
	assert.equal(view.channels.find(c => c.key === "local")?.kind, "unlimited");
	assert.equal(view.channels.find(c => c.key === "openrouter")?.kind, "reserved");

	// 2. 首次同步建立基线；冷却内重复同步被跳过且不访问上游。
	const first = await refreshOpenCodeQuota(T0);
	assert.equal(first.status, "refreshed");
	assert.equal(statusCalls, 1);
	view = readQuotaView(T0);
	assert.equal(view.opencode.status, "ok");
	assert.equal(view.opencode.dirty, false);
	assert.equal(view.opencode.meters.find(m => m.key === "fiveHour")?.risk, "unknown");
	const cooled = await refreshOpenCodeQuota(T0 + 1000);
	assert.equal(cooled.status, "skipped");
	assert.equal(cooled.reason, "cooldown");
	assert.equal(statusCalls, 1);

	// 3. 新消耗 + 过冷却：建立两份快照差分，得到燃速/ETA vs 重置/折算。
	usage(T0 + 30_000, "opencode-go", 1_000_000);
	fiveUsed = 110_000_000;
	const secondAt = T0 + 3_600_000;
	const second = await refreshOpenCodeQuota(secondAt);
	assert.equal(second.status, "refreshed");
	assert.equal(statusCalls, 2);
	view = readQuotaView(secondAt);
	const five = view.opencode.meters.find(m => m.key === "fiveHour");
	assert.equal(five.burnMicroCentsPerHour, 10_000_000);
	assert.equal(five.usedMicroCents, 110_000_000);
	assert.equal(five.remainingMicroCents, 10_000_000);
	assert.equal(five.costPerMillionWeightedUsd, 0.1);
	assert.ok(Math.abs((five.hoursToReset ?? 0) - 2) < 0.01, `hoursToReset ${five.hoursToReset}`);
	assert.equal(five.etaHours, 1);
	assert.equal(five.risk, "warn");
	assert.equal(five.riskLabel, "预计提前耗尽");
	assert.equal(view.opencode.dirty, false);

	// 4. 拿过快照后不再打上游：本地新增加权 Token 按上次折算率推演水位，标估算。
	usage(T0 + 3_900_000, "opencode-go", 500_000);
	view = readQuotaView(T0 + 4_000_000);
	const projected = view.opencode.meters.find(m => m.key === "fiveHour");
	assert.equal(projected.projected, true);
	assert.equal(projected.projectedExtraMicroCents, 5_000_000);
	assert.equal(projected.remainingMicroCents, 5_000_000);
	assert.equal(projected.risk, "warn");
	assert.equal(statusCalls, 2, "local projection must not call upstream");

	// 5. 上游失败触发熔断：随后带新消耗且过冷却也不再打上游。
	mode = "error";
	const failAt = T0 + 3_600_000 + 120_000;
	const failed = await refreshOpenCodeQuota(failAt);
	assert.equal(failed.status, "failed");
	assert.equal(statusCalls, 3);
	view = readQuotaView(failAt);
	assert.ok(view.opencode.breakerUntil, "breaker recorded");
	usage(failAt + 1000, "opencode-go", 500_000);
	const blocked = await refreshOpenCodeQuota(failAt + 30_000);
	assert.equal(blocked.status, "skipped");
	assert.equal(blocked.reason, "circuit-open");
	assert.equal(statusCalls, 3, "open breaker must not call upstream");
	// 熔断搜索到的新凭据或过期后恢复：等过退避再开后成功清掉熔断。
	mode = "ok";
	usage(failAt + 40_000, "opencode-go", 1_000_000);
	const recovered = await refreshOpenCodeQuota(failAt + 120_000);
	assert.equal(recovered.status, "refreshed");
	assert.equal(statusCalls, 4);
	assert.equal(readQuotaView(failAt + 120_000).opencode.breakerUntil, null);

	// 6. Cockpit：被动快照记录、仅在变化时追加样本、按账户冷却/Dirty/熔断。
	process.env.PI_MOBILE_QUOTA_FILE = path.join(root, "cockpit-quota.json");
	process.env.PI_MOBILE_USAGE_FILE = path.join(root, "cockpit-usage.jsonl");
	const cockpitSnap = (hourly, weekly, quotaFailed = false) => ({ running: true, accounts: [
		{ id: "a1", email: "u@example.test", plan: "Team", membership: "active", requiresReauth: false, hourlyPercent: hourly, weeklyPercent: weekly, quotaFailed },
	] });
	recordCockpitSnapshot(cockpitSnap(80, 90), T0);
	const cockpitRead = JSON.parse(fs.readFileSync(process.env.PI_MOBILE_QUOTA_FILE, "utf8"));
	const samplesAfterFirst = cockpitRead.history.length;
	assert.equal(samplesAfterFirst, 2);
	recordCockpitSnapshot(cockpitSnap(80, 90), T0 + 1000);
	assert.equal(JSON.parse(fs.readFileSync(process.env.PI_MOBILE_QUOTA_FILE, "utf8")).history.length, samplesAfterFirst, "unchanged snapshot adds no samples");
	recordCockpitSnapshot(cockpitSnap(70, 60), T0 + 3_600_000);
	view = readQuotaView(T0 + 3_600_000);
	const account = view.cockpit.accounts[0];
	assert.equal(account.hourlyPercent, 70);
	assert.equal(account.hourlyBurnPerHour, 10);
	assert.equal(account.hourlyEtaHours, 7);
	assert.ok(Math.abs((account.weeklyBurnPerHour ?? 0) - 30) < 0.01);

	const gateT0 = T0 + 3_600_000;
	assert.equal(beginCockpitRefresh("a1", gateT0).allowed, true, "first refresh bootstraps");
	const cooledGate = beginCockpitRefresh("a1", gateT0 + 1000);
	assert.equal(cooledGate.allowed, false);
	assert.equal(cooledGate.reason, "cooldown");
	finishCockpitRefresh("a1", "ok", gateT0);
	const noUsageGate = beginCockpitRefresh("a1", gateT0 + 61_000);
	assert.equal(noUsageGate.allowed, false);
	assert.equal(noUsageGate.reason, "no-new-usage");
	usage(gateT0 + 62_000, "cockpit-gpt", 1000);
	const cleanGate = beginCockpitRefresh("a1", gateT0 + 62_000);
	assert.equal(cleanGate.allowed, true);
	finishCockpitRefresh("a1", "failed", gateT0 + 62_000, "429");
	const breakerGate = beginCockpitRefresh("a1", gateT0 + 70_000);
	assert.equal(breakerGate.allowed, false);
	assert.equal(breakerGate.reason, "circuit-open");

	console.log("PASS quota observation: cache-only reads, cooldown/dirty/breaker gates, burn/ETA/reset risk, local projection");
} finally {
	upstream.close();
	fs.rmSync(root, { recursive: true, force: true });
}
