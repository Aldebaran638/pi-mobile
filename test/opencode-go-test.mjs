// OpenCode Go quota app: reads the CLI credential server-side, returns sanitized meters and usage.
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
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend/dist"), PI_MOBILE_WORKSPACE: workspace, PI_OFFLINE: "1" },
});
let log = "";
worker.stdout.on("data", (chunk) => { log += chunk; });
worker.stderr.on("data", (chunk) => { log += chunk; });

try {
	for (let i = 0; i < 150 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const get = async () => fetch(`http://127.0.0.1:${port}/api/apps/opencode-go`, { headers: { authorization: `Bearer ${token}` } });

	const anonymous = await fetch(`http://127.0.0.1:${port}/api/apps/opencode-go`);
	assert.equal(anonymous.status, 401, "quota endpoint requires the app token");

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
	assert.ok(seen.some((item) => item.url === "/api/go/status" && item.auth === "Bearer fixture-access-secret" && item.org === "org-fixture"));

	mode = "unauthorized";
	const expired = await (await get()).json();
	assert.equal(expired.signedIn, false);
	assert.equal(expired.reason, "unauthorized");
	assert.equal(expired.meters.length, 0);

	mode = "ok";
	fs.rmSync(credentialFile);
	const missing = await (await get()).json();
	assert.equal(missing.signedIn, false);
	assert.equal(missing.reason, "missing");
	console.log("PASS OpenCode Go quota snapshot: auth required, live meters parsed, credential/email never sent");
} finally {
	worker.kill("SIGKILL");
	upstream.close();
	fs.rmSync(root, { recursive: true, force: true });
}
