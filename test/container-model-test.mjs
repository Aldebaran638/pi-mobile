// U536126 — the container session's model catalog, thinking level and compaction are relayed
// to the container's own Pi (via its RPC), never the host's. The model catalog for the
// container session is the container's config (the LAN line only): the host's subscription
// lines must not leak in. A thinking-level change is reflected in the container's state, and
// a model switch and a compaction are accepted by the container Pi without erroring. No host
// session is created or touched. Uses the real dev container plus a real WS bridge to a
// throwaway HOME seeded with the production models.json (which DOES carry subscription lines),
// so a leak into the container catalog would be visible.
// Requires: docker available, pi-mobile-dev created and running.
//
//   node test/container-model-test.mjs
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "/home/aldebaran/workspace/pi/pi-mobile/node_modules/ws/index.js";

const repo = "/home/aldebaran/workspace/pi";
const mobile = path.join(repo, "pi-mobile");
const CONTAINER_SESSION_FILE = "container:pi-mobile-dev";
const port = 4797;

function containerRunning() {
	try {
		return execFileSync("docker", ["inspect", "--format", "{{.State.Status}}", "pi-mobile-dev"], { encoding: "utf8" }).trim() === "running";
	} catch {
		return false;
	}
}
if (!containerRunning()) {
	console.log("SKIP container-model: pi-mobile-dev is not running");
	process.exit(0);
}

// A throwaway HOME seeded with the PRODUCTION models.json, which carries subscription lines.
// If the container session's catalog is the host's, those lines would leak in and be caught.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "pm-container-model-"));
const agent = path.join(home, ".pi", "agent");
fs.mkdirSync(agent, { recursive: true });
fs.copyFileSync(path.join(os.homedir(), ".pi/agent/models.json"), path.join(agent, "models.json"));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B" }));

const server = spawn("bash", ["run.sh"], {
	cwd: mobile,
	env: { ...process.env, HOME: home, PI_STABLE: repo, PI_MOBILE_PORT: String(port), PI_MOBILE_WEB: "react", PI_CODING_AGENT_DIR: agent },
	stdio: ["ignore", "pipe", "pipe"],
});
server.stderr.on("data", (d) => process.stderr.write(`[srv-err] ${d}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let token = "";
for (let i = 0; i < 40; i++) {
	await sleep(500);
	try {
		token = fs.readFileSync(path.join(home, ".pi-mobile", "token"), "utf8").trim();
		const res = await fetch(`http://127.0.0.1:${port}/api/state?token=${token}`);
		if (res.ok && token) break;
	} catch {}
}
if (!token) { server.kill("SIGKILL"); fs.rmSync(home, { recursive: true, force: true }); throw new Error("server did not start"); }

function connect() {
	const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
	const frames = [];
	ws.on("message", (raw) => frames.push(JSON.parse(String(raw))));
	const opened = new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
	const send = (m) => ws.send(JSON.stringify(m));
	const waitFor = async (pred, ms = 60_000) => {
		const start = Date.now();
		while (Date.now() - start < ms) {
			const hit = frames.find(pred);
			if (hit) return hit;
			await sleep(120);
		}
		throw new Error("timeout waiting for frame");
	};
	return { ws, frames, opened, send, waitFor, close: () => ws.close() };
}

try {
	const a = connect();
	await a.opened;
	a.send({ type: "hello" });
	await a.waitFor((f) => f.type === "hello");
	a.send({ type: "open", cwd: "container:pi-mobile-dev", sessionFile: CONTAINER_SESSION_FILE });
	await a.waitFor((f) => f.type === "hello" && Array.isArray(f.history));

	// 1. The container session's model catalog is the container's own config: the LAN line
	//    only. The host's subscription lines must not appear. Clear the frame buffer first so
	//    we catch the catalog request's response, not an earlier host "models" frame.
	a.frames.length = 0;
	a.send({ type: "model-catalog" });
	const models = await a.waitFor((f) => f.type === "models");
	const list = Array.isArray(models.models) ? models.models : [];
	assert.ok(list.length > 0, "the container catalog is empty");
	// Every entry must be the container's own LAN line; a host subscription provider would leak
	// a different provider/baseUrl here.
	for (const m of list) {
		assert.equal(m?.provider, "qwen-lan", `a non-LAN provider ${m?.provider} leaked into the container catalog`);
		assert.match(String(m?.baseUrl ?? ""), /10\.252\.221\.218:18006/, `a non-LAN baseUrl ${m?.baseUrl} leaked`);
	}

	// 2. A thinking-level change is relayed to the container Pi and reflected in state.
	a.send({ type: "thinking", level: "medium" });
	const state = await a.waitFor((f) => f.type === "state" && f.thinkingLevel === "medium");
	assert.equal(state.thinkingLevel, "medium");

	// 3. A model switch to the container's own model is accepted by the container Pi without
	//    a relay error (the container has a single model, so the switch is a no-op on state).
	a.frames.length = 0;
	a.send({ type: "model", provider: "qwen-lan", id: "Qwen3.8-27B" });
	await sleep(500);
	const modelErr = a.frames.find((f) => f.type === "error" && /容器切模型/.test(f.message ?? ""));
	assert.equal(modelErr, undefined, `model switch should relay without error, got ${modelErr?.message}`);

	// 4. Compaction is relayed to the container Pi without the host-path "no session" error.
	a.frames.length = 0;
	a.send({ type: "compact" });
	await sleep(500);
	const noSession = a.frames.find((f) => f.type === "error" && /没有打开的会话/.test(f.message ?? ""));
	assert.equal(noSession, undefined, "compact fell through to the host path");

	// 5. No host session was created or touched for the container chat.
	const sessionsDir = path.join(agent, "sessions");
	const hostSessions = fs.existsSync(sessionsDir) ? fs.readdirSync(sessionsDir).filter((name) => !name.startsWith("container:")) : [];
	assert.equal(hostSessions.length, 0, "a host session was created for the container chat");

	console.log("PASS container-model: catalog from container Pi, thinking/model/compact relayed, no host session");
} finally {
	server.kill("SIGKILL");
	await sleep(300);
	fs.rmSync(home, { recursive: true, force: true });
}
