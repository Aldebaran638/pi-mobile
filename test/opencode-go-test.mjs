// OpenCode Go 额度观测: 默认读本地缓存不触上游；显式同步受冷却/Dirty 闸门约束，不泄露凭据/邮箱。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const workspace = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-opencode-go-"));
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const cwd = path.join(root, "work");
const usageFile = path.join(root, "usage.jsonl");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });

fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

let mode = "ok";
const seen = [];
const upstream = http.createServer((req, res) => {
	seen.push({ url: req.url, auth: req.headers.authorization, org: req.headers["x-org-id"] });
	if (mode === "unauthorized") { res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "expired" })); return; }
	if (req.url === "/api/go/status") {
		res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
			product: "go", resumability: "renewing", termEndsAt: "2027-01-23T05:21:36.000Z", cancelAtPeriodEnd: false,
			access: { meters: {
				fiveHour: { startsAt: "2026-12-23T06:00:00.000Z", resetsAt: "2026-12-23T11:00:00.000Z", limitMicroCents: "1200000000", usedMicroCents: "300000000" },
				week: { startsAt: "2026-12-21T00:00:00.000Z", resetsAt: "2026-12-28T00:00:00.000Z", limitMicroCents: "3000000000", usedMicroCents: "0" },
				month: { startsAt: null, resetsAt: "2027-01-23T05:21:36.000Z", limitMicroCents: "6000000000", usedMicroCents: "1500000000" },
			} },
		}));
		return;
	}
	if (req.url === "/api/activity/go") {
		res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
			startsAt: "2026-12-23T05:21:36.000Z",
			daily: [
				{ date: "2026-12-23", totalCostMicroCents: "45000000", totalTokens: "12345", totalRequests: "7" },
				{ date: "2026-12-22", totalCostMicroCents: "0", totalTokens: "0", totalRequests: "0" },
			],
			models: [],
		}));
		return;
	}
	res.writeHead(404).end();
});
await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const upstreamPort = upstream.address().port;
const credentialDir = path.join(home, ".local", "share", "opencode-console");
fs.mkdirSync(credentialDir, { recursive: true });
const credentialFile = path.join(credentialDir, "credential.json");
fs.writeFileSync(credentialFile, JSON.stringify({
	server: `http://127.0.0.1:${upstreamPort}`, access: "fixture-access-secret", refresh: "fixture-refresh-secret",
	expires: Date.now() + 86_400_000, orgID: "org-fixture", email: "secret@example.test",
}));

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: {
		HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1",
		PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend/dist"), PI_MOBILE_WORKSPACE: workspace, PI_OFFLINE: "1",
		PI_MOBILE_QUOTA_DIR: path.join(root, "quota"), PI_MOBILE_USAGE_FILE: usageFile,
		PI_MOBILE_QUOTA_COOLDOWN_MS: "0", PI_MOBILE_QUOTA_BACKOFF_MS: "0",
	},
});
let log = "";
worker.stdout.on("data", (chunk) => { log += chunk; });
worker.stderr.on("data", (chunk) => { log += chunk; });

const touchUsage = () => fs.appendFileSync(usageFile, JSON.stringify({
	t: Date.now(), file: "f", entry: `${Date.now()}-${Math.random()}`, provider: "opencode-go", model: "m",
	purpose: "chat", status: "ok", usage: { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 },
}) + "\n");

try {
	for (let i = 0; i < 150 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const get = async () => fetch(`http://127.0.0.1:${port}/api/apps/opencode-go`, { headers: { authorization: `Bearer ${token}` } });
	const refresh = async () => fetch(`http://127.0.0.1:${port}/api/apps/quota/refresh`, {
		method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({ channel: "opencode-go" }),
	});

	const anonymous = await fetch(`http://127.0.0.1:${port}/api/apps/opencode-go`);
	assert.equal(anonymous.status, 401, "quota endpoint requires the app token");
	const quotaAnonymous = await fetch(`http://127.0.0.1:${port}/api/apps/quota`);
	assert.equal(quotaAnonymous.status, 401, "unified quota endpoint requires the app token");
	const quotaInitial = await (await fetch(`http://127.0.0.1:${port}/api/apps/quota`, { headers: { authorization: `Bearer ${token}` } })).json();
	assert.equal(quotaInitial.opencode.status, "never");
	assert.equal(quotaInitial.channels.find((row) => row.key === "local")?.kind, "unlimited");
	const cached0 = await (await get()).json();
	assert.equal(cached0.signedIn, false);
	assert.equal(cached0.reason, "never-observed");
	assert.equal(seen.length, 0, "opening the page must not contact upstream");

	const first = await refresh();
	assert.equal(first.status, 200);
	const firstBody = await first.json();
	assert.equal(firstBody.result.status, "refreshed");
	assert.equal(firstBody.quota.opencode.status, "ok");
	assert.equal(firstBody.quota.opencode.meters.length, 3);
	assert.equal(firstBody.quota.opencode.meters[0].label, "5 小时");
	assert.equal(seen.filter((item) => item.url === "/api/go/status").length, 1);
	assert.ok(seen.some((item) => item.url === "/api/go/status" && item.auth === "Bearer fixture-access-secret" && item.org === "org-fixture"));

	const response = await get();
	assert.equal(response.status, 200);
	const body = await response.json();
	const raw = JSON.stringify(body);
	assert.equal(body.signedIn, true);
	assert.equal(body.product, "go");
	assert.equal(body.cancelAtPeriodEnd, false);
	assert.equal(body.meters.length, 3);
	assert.deepEqual(body.meters[0], {
		key: "fiveHour", startsAt: "2026-12-23T06:00:00.000Z", resetsAt: "2026-12-23T11:00:00.000Z",
		limitMicroCents: 1200000000, usedMicroCents: 300000000,
	});
	assert.equal(body.meters[2].limitMicroCents, 6000000000);
	assert.equal(body.activity.daily[0].date, "2026-12-23");
	assert.equal(body.activity.daily[0].requests, 7);
	assert.equal(body.activity.daily[0].costMicroCents, 45000000);
	assert.ok(!raw.includes("fixture-access-secret") && !raw.includes("fixture-refresh-secret") && !raw.includes("secret@example.test"), "credentials/email must not leak to the phone");
	assert.ok(!JSON.stringify(firstBody.quota).includes("fixture-access-secret"), "quota view must not leak credentials");

	// Without new local usage the second manual sync is skipped without touching upstream.
	const skipped = await (await refresh()).json();
	assert.equal(skipped.result.status, "skipped");
	assert.equal(skipped.result.reason, "no-new-usage");
	assert.equal(seen.filter((item) => item.url === "/api/go/status").length, 1);

	touchUsage();
	mode = "unauthorized";
	const failed = await (await refresh()).json();
	assert.equal(failed.result.status, "failed");
	assert.equal(failed.result.reason, "unauthorized");
	const expired = await (await get()).json();
	assert.equal(expired.signedIn, false);
	assert.equal(expired.reason, "unauthorized");
	assert.equal(expired.meters.length, 0);

	touchUsage();
	mode = "ok";
	fs.rmSync(credentialFile);
	const missing = await (await refresh()).json();
	assert.equal(missing.result.status, "failed");
	assert.equal(missing.quota.opencode.status, "signed-out");
	const missingCache = await (await get()).json();
	assert.equal(missingCache.signedIn, false);
	assert.equal(missingCache.reason, "missing");
	console.log("PASS OpenCode Go quota observation: cache-only reads, gated refresh, auth/parsing, credential never sent");
} finally {
	worker.kill("SIGKILL");
	upstream.close();
	fs.rmSync(root, { recursive: true, force: true });
}
