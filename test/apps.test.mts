// Run with node --experimental-strip-types --test test/apps.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, chmod, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appResponse } from "../server/apps.mts";

async function listen(server: http.Server) {
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	return address.port;
}

test("shared host grant is rechecked for every device; snapshot is projected and fails closed", async t => {
	const root = await mkdtemp(join(tmpdir(), "apps-"));
	process.env.PI_MOBILE_QUOTA_FILE = join(root, "quota.json");
	process.env.PI_MOBILE_USAGE_FILE = join(root, "usage.jsonl");
	const path = join(root, "mobile.grant");
	const grant = `pm1_${"a".repeat(64)}`;
	await writeFile(path, grant, { mode: 0o600 });
	let calls = 0;
	let status = 200;
	const writes: unknown[] = [];
	const flow = "70341e0c-849b-44b3-8872-c5acf77c188d";
	const callback = "http://localhost:1455/auth/callback?state=mock&code=private-marker";
	const logins: unknown[] = [];
	const cockpit = http.createServer(async (req, res) => {
		if (req.url === "/api/mobile/login") {
			assert.equal(req.method, "POST");
			assert.equal(req.headers.authorization, `Bearer ${grant}`);
			let text = "";
			for await (const chunk of req) text += chunk;
			const body = JSON.parse(text);
			logins.push(body);
			const authUrl = "https://auth.openai.com/oauth/authorize?state=mock";
			res.end(JSON.stringify(body.kind === "start" ? { kind: "started", flow, authUrl, expiresIn: 300, grant }
				: { kind: "saved", accountId: "sample", callback, refreshToken: "hidden" }));
			return;
		}
		if (req.url === "/api/mobile/change") {
			assert.equal(req.method, "POST");
			assert.equal(req.headers.authorization, `Bearer ${grant}`);
			let body = "";
			for await (const chunk of req) body += chunk;
			writes.push(JSON.parse(body));
			res.writeHead(status === 200 ? 204 : status).end();
			return;
		}
		calls++;
		assert.equal(req.url, "/api/mobile/snapshot");
		assert.equal(req.headers.authorization, `Bearer ${grant}`);
		res.writeHead(status, { Location: "/api/pair" });
		res.end(JSON.stringify({ running: true, secret: grant, accounts: [{ id: "one", email: "test@example.org",
			plan: null, membership: "outside", requiresReauth: false, hourlyPercent: null, weeklyPercent: 90,
			quotaFailed: false, refreshToken: "hidden" }] }));
	});
	const port = await listen(cockpit);
	let mode: "anonymous" | "authenticated" = "anonymous";
	let configured = "";
	const mobile = http.createServer(async (req, res) => {
		const result = await appResponse(req, new URL(req.url!, "http://localhost"), mode, configured, port);
		res.writeHead(result.code).end(JSON.stringify(result.body));
	});
	t.after(async () => {
		mobile.close();
		cockpit.close();
		delete process.env.PI_MOBILE_QUOTA_FILE;
		delete process.env.PI_MOBILE_USAGE_FILE;
		await rm(root, { recursive: true });
	});
	const base = `http://127.0.0.1:${await listen(mobile)}/api/apps`;
	const get = async (device: string, expected: number, suffix = "/cockpit", origin?: string) => {
		const response = await fetch(base + suffix, { headers: { Authorization: `Bearer ${device}`, ...(origin ? { Origin: origin } : {}) } });
		assert.equal(response.status, expected);
		const body = await response.text();
		assert.ok(!body.includes(grant) && !body.includes("hidden"));
		return JSON.parse(body);
	};
	// 未登录时没有应用；登录后本机用量统计始终可用。
	assert.deepEqual(await get("A", 200, ""), { apps: [] });
	configured = path;
	await get("A", 404);
	mode = "authenticated";
	assert.deepEqual(await get("A", 200, ""), { apps: ["cockpit", "container", "qwen", "opencode-go", "prompts", "network", "tools", "requests", "skills", "feedback", "lab"] });
	await get("A", 403, "/cockpit", "https://foreign.invalid");
	await get("A", 400, "/cockpit?url=http://other.invalid");
	await get("A", 404, "/cockpit/delete");
	assert.equal((await fetch(base + "/cockpit", { method: "POST" })).status, 400);
	assert.equal(calls, 0);
	const login = (body: unknown) => fetch(base + "/cockpit/login", {
		method: "POST", headers: { Authorization: "Bearer A", "Content-Type": "application/json" }, body: JSON.stringify(body),
	});
	const start = { kind: "start", accountId: "sample" };
	const finish = { kind: "finish", flow, callback };
	assert.equal((await login({ ...finish, accountId: "replacement" })).status, 400);
	assert.equal((await login({ ...finish, callback: "https://foreign.invalid" })).status, 400);
	const started = await (await login(start)).json();
	assert.equal(started.flow, flow);
	assert.equal(started.grant, undefined);
	assert.deepEqual(await (await login(finish)).json(), { kind: "saved", accountId: "sample" });
	assert.deepEqual(logins, [start, finish]);
	const change = { action: "remove", id: "sample", expected: "active" };
	const post = async (body: unknown) => (await fetch(base + "/cockpit/change", {
		method: "POST", headers: { Authorization: "Bearer A", "Content-Type": "application/json" }, body: JSON.stringify(body),
	})).status;
	assert.equal(await post({ ...change, action: "delete" }), 400);
	assert.equal(await post({ ...change, url: "https://foreign.invalid" }), 400);
	assert.equal(await post(change), 200);
	status = 409;
	assert.equal(await post(change), 409);
	status = 200;
	assert.deepEqual(writes, [change, change]);
	const devices = (code: number) => Promise.all([get("A", code), get("B", code)]);
	for (const body of await devices(200)) assert.equal(body.accounts[0].hourlyPercent, null);
	status = 302;
	await get("A", 503);
	status = 401;
	await devices(403);
	assert.equal(calls, 5);
	await chmod(path, 0o644);
	await get("A", 403);
	await chmod(path, 0o600);
	status = 200;
	await devices(200);
	// Revoking removes the entry too: the grant file is the only opt-in.
	await rm(path);
	await devices(404);
	assert.deepEqual(await (await fetch(base, { headers: { Authorization: "Bearer A" } })).json(), { apps: ["container", "qwen", "opencode-go", "prompts", "network", "tools", "requests", "skills", "feedback", "lab"] });
	assert.equal(calls, 7);
	await writeFile(path, grant, { mode: 0o600 });
	cockpit.close();
	await devices(503);
});
