// U390828: container Pi <-> phone bidirectional re-entry. Verifies that opening, closing
// (which stops the RPC process), re-opening, and reconnecting a new client all land on the
// SAME persisted container session, and that no host session ever leaks into the container chat.
// The history comes from the session file on the container's own disk, so no model is required.
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "/home/aldebaran/workspace/pi/pi-mobile/node_modules/ws/index.js";

const repo = "/home/aldebaran/workspace/pi";
const mobile = path.join(repo, "pi-mobile");
const CONTAINER_SESSION_FILE = "container:pi-mobile-dev";
const CONTAINER_CWD = "container:pi-mobile-dev";
const port = 4796;

// Skip cleanly when Docker or the dev container is not available (the container tests share this gate).
function containerRunning() {
	try {
		return execFileSync("docker", ["inspect", "--format", "{{.State.Status}}", "pi-mobile-dev"], { encoding: "utf8" }).trim() === "running";
	} catch {
		return false;
	}
}
if (!containerRunning()) {
	console.log("SKIP container-reentry: pi-mobile-dev is not running");
	process.exit(0);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "pm-container-reentry-"));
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
if (!token) { server.kill("SIGKILL"); throw new Error("server did not start"); }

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
	return { ws, frames, send, waitFor, opened };
}

function fingerprint(hello) {
	const history = hello.history ?? [];
	return { count: history.length, tailId: history.at(-1)?.historyId ?? null, file: hello.state?.sessionFile, cwd: hello.state?.cwd };
}
// Every frame of a container connection must be tagged with the container session, never a host path.
function assertNoHostLeak(frames) {
	for (const frame of frames) {
		if (typeof frame.sessionFile === "string") {
			assert.equal(frame.sessionFile, CONTAINER_SESSION_FILE, `host session leaked: ${frame.sessionFile}`);
		}
	}
}

try {
	// 1) First open: the container session answers its own hello with its persisted history.
	const a = connect();
	await a.opened;
	a.send({ type: "open", cwd: CONTAINER_CWD, sessionFile: CONTAINER_SESSION_FILE, requestId: "open-1" });
	const hello1 = await a.waitFor((m) => m.type === "hello" && m.state?.cwd === CONTAINER_CWD);
	assert.equal(hello1.state.sessionFile, CONTAINER_SESSION_FILE, "hello must be tagged with the container session");
	assertNoHostLeak(a.frames);
	const fp1 = fingerprint(hello1);
	console.log("first open:", JSON.stringify(fp1));
	a.send({ type: "close", requestId: "close-1" });
	await a.waitFor((m) => m.type === "closed");
	a.ws.close();
	await sleep(300);

	// 2) Re-open in a fresh client: the RPC process is started again with --continue and lands on the same session.
	const b = connect();
	await b.opened;
	b.send({ type: "open", cwd: CONTAINER_CWD, sessionFile: CONTAINER_SESSION_FILE, requestId: "open-2" });
	const hello2 = await b.waitFor((m) => m.type === "hello" && m.state?.cwd === CONTAINER_CWD);
	const fp2 = fingerprint(hello2);
	assertNoHostLeak(b.frames);
	console.log("re-open after close:", JSON.stringify(fp2));
	assert.equal(fp2.count, fp1.count, "re-entry must preserve the session history count");
	assert.equal(fp2.tailId, fp1.tailId, "re-entry must land on the same session tail");
	b.ws.close();
	await sleep(200);

	// 3) A brand-new client (disconnect + reconnect) re-enters the same session by re-opening it.
	const c = connect();
	await c.opened;
	c.send({ type: "open", cwd: CONTAINER_CWD, sessionFile: CONTAINER_SESSION_FILE, requestId: "open-3" });
	const hello3 = await c.waitFor((m) => m.type === "hello" && m.state?.cwd === CONTAINER_CWD);
	const fp3 = fingerprint(hello3);
	assertNoHostLeak(c.frames);
	console.log("reconnect (new client):", JSON.stringify(fp3));
	assert.equal(fp3.count, fp1.count, "a reconnecting client sees the same session history");
	assert.equal(fp3.tailId, fp1.tailId, "a reconnecting client lands on the same session tail");
	assert.equal(fp3.file, CONTAINER_SESSION_FILE, "the reconnect is tagged with the container session");
	c.ws.close();
	await sleep(200);

	// 4) The RPC process was stopped by the earlier close. A fresh client sends a prompt WITHOUT
	// opening first; the hardened prompt() must re-enter the persisted session (ensure restarts
	// the RPC with --continue) and accept the prompt, not report the session as unstarted.
	const d = connect();
	await d.opened;
	d.send({ type: "prompt", sessionFile: CONTAINER_SESSION_FILE, messageId: "feedc0de1234567890abcdef12345678", text: "重进探测：只回一个字" });
	const receipt = await d.waitFor((m) => m.type === "prompt-receipt" || (m.type === "error" && m.sessionFile === CONTAINER_SESSION_FILE));
	assert.equal(receipt.type, "prompt-receipt", `prompt after RPC death must re-enter, got: ${JSON.stringify(receipt)}`);
	assert.equal(receipt.status, "saved", "the re-entered prompt is accepted");
	assertNoHostLeak(d.frames);
	console.log("prompt after RPC death re-entered:", JSON.stringify(receipt));
	await d.waitFor((m) => m.type === "event" && (m.event?.type === "agent_settled" || m.event?.type === "container_exit"), 90_000).catch(() => {});
	d.ws.close();

	console.log("PASS container re-entry: close/re-open and reconnect all land on the same container session, no host leak");
} finally {
	server.kill("SIGTERM");
	await sleep(400);
	fs.rmSync(home, { recursive: true, force: true });
}
process.exit(0);
