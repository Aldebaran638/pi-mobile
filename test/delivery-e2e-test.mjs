// End to end: two versions of one path, each old message opens its own copy, loose links still read the latest.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-delivery-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(path.join(cwd, "out"), { recursive: true });
fs.writeFileSync(path.join(cwd, "out/shot.png"), "v1-bytes");

const stub = http.createServer(async (request, response) => {
	let raw = "";
	for await (const chunk of request) raw += String(chunk);
	const body = JSON.parse(raw);
	const text = JSON.stringify(body.messages?.at(-1)?.content ?? "");
	const reply = text.includes("deliver") ? "这里是交付 ![shot](file:out/shot.png) 请查收。" : "收到。";
	response.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "r", object: "chat.completion.chunk", created: 1, model: "local" };
	response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: reply }, finish_reason: null }] })}\n\n`);
	response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
	response.end("data: [DONE]\n\n");
});
stub.listen(0, "127.0.0.1");
await once(stub, "listening");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: `http://127.0.0.1:${stub.address().port}/v1`, api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
fs.writeFileSync(path.join(home, "settings.json"), "{}");

const releases = path.join(os.homedir(), ".pi-mobile/releases");
const store = fs.readdirSync(releases).map(name => path.join(releases, name)).find(p => fs.existsSync(path.join(p, "healthy.json")));
const healthy = JSON.parse(fs.readFileSync(path.join(store, "healthy.json"), "utf8"));
const webDir = path.join(store, healthy[0], "mobile/frontend/dist");

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: webDir, PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", chunk => { log += chunk; });
worker.stderr.on("data", chunk => { log += chunk; });

try {
	for (let i = 0; i < 100 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const client = await new Promise((resolve, reject) => {
		const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
		const state = { ws, hello: undefined, settled: 0, helloCount: 0 };
		ws.on("message", raw => {
			const message = JSON.parse(String(raw));
			if (message.type === "hello" && message.state?.open) { state.hello = message; state.helloCount += 1; }
			if (message.type === "event" && message.event?.type === "agent_settled") state.settled += 1;
		});
		ws.on("open", () => {
			ws.send(JSON.stringify({ type: "open", cwd }));
			resolve(state);
		});
		ws.on("error", reject);
	});
	await sleep(600);
	const deliveriesOf = (hello, messageId) => (hello?.deliveries ?? []).filter(item => !messageId || item.messageId === messageId);

	const refresh = async () => {
		const before = client.helloCount;
		client.ws.send(JSON.stringify({ type: "refresh" }));
		for (let i = 0; i < 60 && client.helloCount === before; i++) await sleep(100);
		assert.ok(client.helloCount > before, "refresh returns a fresh hello");
	};
	const send = async text => {
		const before = client.settled;
		client.ws.send(JSON.stringify({ type: "prompt", text }));
		for (let i = 0; i < 100 && client.settled === before; i++) await sleep(100);
		assert.ok(client.settled > before, `turn did not settle for ${text}`);
	};

	// 1. First delivery is copied with its own digest.
	await send("please deliver v1");
	await sleep(300);
	await refresh();
	const first = deliveriesOf(client.hello);
	assert.equal(first.length, 1, `one delivery recorded, saw ${JSON.stringify(first)}`);
	assert.equal(first[0].path, "out/shot.png");
	assert.equal(first[0].kind, "image");
	const v1 = first[0].sha256;

	// 2. The same path is rewritten; the second delivery gets its own digest.
	fs.writeFileSync(path.join(cwd, "out/shot.png"), "v2-is-longer");
	await send("please deliver v2");
	await sleep(300);
	await refresh();
	const all = deliveriesOf(client.hello);
	assert.equal(all.length, 2, `both versions are indexed, saw ${JSON.stringify(all.map(item => item.sha256.slice(0, 8)))}`);
	const v2 = all.at(-1).sha256;
	assert.notEqual(v1, v2, "a rewritten path gets a new digest");
	assert.equal(all[0].messageId === all[1].messageId, false, "each message carries its own delivery");

	// 3. Each message opens its own copy.
	const download = async query => {
		const response = await fetch(`http://127.0.0.1:${port}/api/file?${query}`, { headers: { authorization: `Bearer ${token}` } });
		return { status: response.status, body: Buffer.from(await response.arrayBuffer()).toString() };
	};
	assert.deepEqual(await download(`delivery=${v1}`), { status: 200, body: "v1-bytes" }, "the old message opens the v1 copy");
	assert.deepEqual(await download(`delivery=${v2}`), { status: 200, body: "v2-is-longer" }, "the new message opens the v2 copy");

	// 4. A loose file link with no recorded delivery still reads the current file.
	const loose = await download(`path=${encodeURIComponent("out/shot.png")}&sessionFile=${encodeURIComponent(client.hello.state.sessionFile)}`);
	assert.equal(loose.status, 200);
	assert.equal(loose.body, "v2-is-longer", "a file link without a record reads the latest file");

	// 5. Unauthenticated and malformed requests never read a copy.
	const anonymous = await fetch(`http://127.0.0.1:${port}/api/file?delivery=${v1}`);
	assert.equal(anonymous.status, 401, "no token, no copy");
	assert.equal((await download("delivery=not-a-digest")).status, 404, "a malformed digest reads nothing");

	// 6. Removing the source file does not lose what was already handed over.
	fs.rmSync(path.join(cwd, "out/shot.png"));
	assert.deepEqual(await download(`delivery=${v1}`), { status: 200, body: "v1-bytes" }, "the saved copy survives the source file");
	assert.deepEqual(await download(`delivery=${v2}`), { status: 200, body: "v2-is-longer" }, "both versions survive the source file");

	// 7. Reconnecting does not record the same delivery twice.
	const beforeReconnect = deliveriesOf(client.hello).length;
	await refresh();
	assert.equal(deliveriesOf(client.hello).length, beforeReconnect, "a reconnect keeps one index line per delivery");

	// 8. No partial copy is left behind.
	const storeRoot = path.join(home, ".pi-mobile/deliveries");
	const leftovers = fs.existsSync(storeRoot)
		? fs.readdirSync(storeRoot, { recursive: true }).map(String).filter(name => name.endsWith(".tmp"))
		: [];
	assert.deepEqual(leftovers, [], "no temporary copy is left behind");

	console.log("PASS delivery end to end: two versions apart, copies survive the source, reconnect adds nothing");
} finally {
	worker.kill("SIGKILL");
	stub.closeAllConnections?.();
	stub.close();
	fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);