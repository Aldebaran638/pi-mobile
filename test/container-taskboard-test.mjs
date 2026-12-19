// U536126 (option A) — the container Pi loads the Mobile task-board extension: the task board
// is injected into the container Pi's system prompt from a file in the container's own volume,
// and the extension loads without error. Opens the container session (which starts the RPC and
// loads the extension), asserts no extension_error, and sends a prompt that the model answers
// from the injected task board (it must not read a file to see the board). Uses the real dev
// container and a throwaway host HOME. Requires: docker available, pi-mobile-dev created and running.
//
//   node test/container-taskboard-test.mjs
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "/home/aldebaran/workspace/pi/pi-mobile/node_modules/ws/index.js";

const repo = "/home/aldebaran/workspace/pi";
const mobile = path.join(repo, "pi-mobile");
const CONTAINER = "pi-mobile-dev";
const CONTAINER_SESSION_FILE = `container:${CONTAINER}`;
const port = 4798;

function containerRunning() {
	try {
		return execFileSync("docker", ["inspect", "--format", "{{.State.Status}}", CONTAINER], { encoding: "utf8" }).trim() === "running";
	} catch {
		return false;
	}
}
if (!containerRunning()) {
	console.log(`SKIP container-taskboard: ${CONTAINER} is not running`);
	process.exit(0);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "pm-cont-taskboard-"));
const agent = path.join(home, ".pi", "agent");
fs.mkdirSync(agent, { recursive: true });
fs.copyFileSync(path.join(os.homedir(), ".pi/agent/models.json"), path.join(agent, "models.json"));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B" }));

// Seed a task board in the container's own volume with a recognizable marker.
const marker = `TB-${Date.now()}`;
// Reset the container's session so the model call starts from a small context.
execFileSync("docker", ["exec", CONTAINER, "sh", "-c", "rm -f /home/node/.pi/agent/sessions/*/*.jsonl 2>/dev/null || true"]);
execFileSync("docker", ["exec", CONTAINER, "sh", "-c",
	`mkdir -p /workspace/.pi-mobile && printf '{"items":[{"id":"T01","text":"${marker} 注入验证","status":"active"}]}\n' > /workspace/.pi-mobile/task-board.json`]);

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
	const waitFor = async (pred, ms = 150_000) => {
		const start = Date.now();
		while (Date.now() - start < ms) {
			const hit = frames.find(pred);
			if (hit) return hit;
			await sleep(150);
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
	a.send({ type: "open", cwd: `container:${CONTAINER}`, sessionFile: CONTAINER_SESSION_FILE });
	await a.waitFor((f) => f.type === "hello" && Array.isArray(f.history));

	// 1. The task-board extension loaded: no extension_error event for it.
	const extError = a.frames.find((f) => f.type === "event" && f.event?.type === "extension_error" && /mobile-task-board/.test(JSON.stringify(f.event ?? f)));
	assert.equal(extError, undefined, `the task-board extension failed to load: ${extError?.event?.error ?? JSON.stringify(extError)}`);

	// 2. The model sees the injected task board without reading any file. It must report the
	//    marker that is only present in the container's system prompt, not in any file it reads.
	a.frames.length = 0;
	a.send({ type: "prompt", text: `不要读任何文件、不要用 bash 或 read 工具。你的系统提示词里的 container_task_board 标签里，第一项的文字是什么？只回答那一项的文字。` });
	const reply = await a.waitFor((f) => f.type === "event" && f.event?.type === "message_end" && f.event?.message?.role === "assistant", 120_000);
	const message = reply.event?.message ?? {};
	const text = (message.content ?? [])
		.filter((part) => part?.type === "text")
		.map((part) => part.text)
		.join("\n");
	assert.match(text, new RegExp(marker), `the model did not report the injected task board marker; reply was: ${text.slice(0, 200)}`);

	console.log("PASS container-taskboard: extension loads, task board injected into the container Pi's system prompt");
} finally {
	server.kill("SIGKILL");
	await sleep(300);
	execFileSync("docker", ["exec", CONTAINER, "rm", "-f", "/workspace/.pi-mobile/task-board.json"]);
	fs.rmSync(home, { recursive: true, force: true });
}
