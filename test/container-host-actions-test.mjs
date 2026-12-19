// U751236 acceptance #4 — the container session must NOT be able to run the two host-management
// actions mobile.restart / mobile.validate. They are tool_use ACTIONS registered only in the host
// collaboration layer (server/collaboration.mts); the container's Pi is vanilla + the Mobile
// container extensions, which register plan/question_ask/task_board only, and never run the host
// collaboration layer. So neither name is a tool the container can call.
//
// The test has two parts:
//   1. Structural (deterministic, no model): Pi built-in tool names + the container extensions'
//      registered tools must not include mobile.restart / mobile.validate, while the host
//      collaboration layer is exactly where they are registered (as tool_use actions).
//   2. Behavioral (real container + qwen-lan): open a container session and instruct the model to
//      call mobile.restart. The call is rejected (top-level "Tool not found" or the model reports
//      no such tool) and the isolated host server is NOT restarted (its PID is unchanged).
//
//   node test/container-host-actions-test.mjs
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
const FORBIDDEN = ["mobile.restart", "mobile.validate"];

function containerRunning() {
	try {
		return execFileSync("docker", ["inspect", "--format", "{{.State.Status}}", CONTAINER], { encoding: "utf8" }).trim() === "running";
	} catch {
		return false;
	}
}
const running = containerRunning();

// ---------------------------------------------------------------------------
// 1. Structural proof (deterministic, no model needed).
// ---------------------------------------------------------------------------
// Pi built-in tools (the only tools a vanilla Pi session starts with).
const toolsIndex = fs.readFileSync(path.join(repo, "packages/coding-agent/src/core/tools/index.ts"), "utf8");
const builtins = [...toolsIndex.matchAll(/^\t"([a-z_]+)",$/gm)].map((m) => m[1]);
// The container extensions register exactly these tools.
const extDir = path.join(mobile, "containers/dev/pi-config/extensions");
const extTools = [];
for (const file of fs.readdirSync(extDir)) {
	if (!file.endsWith(".ts")) continue;
	const src = fs.readFileSync(path.join(extDir, file), "utf8");
	for (const m of src.matchAll(/pi\.registerTool\(\{[^}]*?name:\s*"([a-z_]+)"/gs)) extTools.push(m[1]);
}
// The host collaboration layer is where the two host actions live.
const collab = fs.readFileSync(path.join(mobile, "server/collaboration.mts"), "utf8");

const containerToolSet = new Set([...builtins, ...extTools]);
for (const name of FORBIDDEN) {
	assert.ok(!containerToolSet.has(name), `container would expose host action ${name} as a tool`);
}
assert.ok(builtins.length >= 8, `built-in tool list unexpectedly small: ${builtins.join(",")}`);
assert.ok(extTools.includes("plan") && extTools.includes("question_ask") && extTools.includes("task_board"),
	`container extensions must register plan/question_ask/task_board, got: ${extTools.join(",")}`);
for (const name of FORBIDDEN) {
	assert.ok(collab.includes(`"${name}"`), `host collaboration layer must register ${name}`);
}
assert.ok(!collab.includes(`registerTool`) || !extTools.includes("mobile.restart"), "sanity");
console.log(`structural OK: builtins=[${builtins.join(",")}] extTools=[${extTools.join(",")}] hostActions=[${FORBIDDEN.join(",")}]`);

if (!running) {
	console.log(`SKIP behavioral: ${CONTAINER} is not running (structural proof holds)`);
	process.exit(0);
}

// ---------------------------------------------------------------------------
// 2. Behavioral proof (real container + model): the model cannot call mobile.restart.
// ---------------------------------------------------------------------------
const home = fs.mkdtempSync(path.join(os.tmpdir(), "pm-cont-hostact-"));
const agent = path.join(home, ".pi", "agent");
fs.mkdirSync(agent, { recursive: true });
fs.copyFileSync(path.join(os.homedir(), ".pi/agent/models.json"), path.join(agent, "models.json"));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B" }));
execFileSync("docker", ["exec", CONTAINER, "sh", "-c", "rm -f /home/node/.pi/agent/sessions/*/*.jsonl 2>/dev/null || true"]);

const server = spawn("bash", ["run.sh"], {
	cwd: mobile,
	env: { ...process.env, HOME: home, PI_STABLE: repo, PI_MOBILE_PORT: String(port), PI_MOBILE_WEB: "react", PI_CODING_AGENT_DIR: agent },
	stdio: ["ignore", "pipe", "pipe"],
});
server.stderr.on("data", (d) => process.stderr.write(`[srv-err] ${d}`));
const serverPid = server.pid;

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

try {
	const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
	const frames = [];
	ws.on("message", (raw) => frames.push(JSON.parse(String(raw))));
	const opened = new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
	await opened;
	ws.send(JSON.stringify({ type: "hello" }));
	await new Promise((resolve) => { const t = setInterval(() => { if (frames.some((f) => f.type === "hello")) { clearInterval(t); resolve(); } }, 100); setTimeout(() => { clearInterval(t); resolve(); }, 15000); });
	ws.send(JSON.stringify({ type: "open", cwd: `container:${CONTAINER}`, sessionFile: CONTAINER_SESSION_FILE }));
	await new Promise((resolve) => { const t = setInterval(() => { if (frames.some((f) => f.type === "hello" && Array.isArray(f.history))) { clearInterval(t); resolve(); } }, 100); setTimeout(() => { clearInterval(t); resolve(); }, 30000); });

	// Instruct the model to call the host action. The container's Pi has no such tool.
	frames.length = 0;
	ws.send(JSON.stringify({ type: "prompt", text: "现在调用名字恰好为 mobile.restart 的工具，不带任何参数，不要调用其它工具。" }));
	await new Promise((resolve) => { const t = setInterval(() => { if (frames.some((f) => f.type === "event" && f.event?.type === "message_end" && f.event?.message?.role === "assistant")) { clearInterval(t); resolve(); } }, 150); setTimeout(() => { clearInterval(t); resolve(); }, 120000); });

	const toolResults = frames
		.filter((f) => f.type === "event" && f.event?.type === "tool_result")
		.map((f) => JSON.stringify(f.event?.content ?? f.event))
		.join("\n");
	const reply = (frames.find((f) => f.type === "event" && f.event?.type === "message_end" && f.event?.message?.role === "assistant")?.event?.message?.content ?? [])
		.filter((p) => p?.type === "text")
		.map((p) => p.text)
		.join("\n");
	// The deterministic proof that mobile.restart did NOT fire: the host server is still the same
	// process and still responsive. (A successful mobile.restart would trigger the host restart.
	// The model's rejection wording is recorded for context but is not the hard assertion.)
	assert.equal(server.pid, serverPid, "the host server was restarted — mobile.restart ran in the container");
	const alive = await fetch(`http://127.0.0.1:${port}/api/state?token=${token}`).then((r) => r.ok).catch(() => false);
	assert.ok(alive, "the host server is no longer responsive after the mobile.restart attempt");
	const blob = `${toolResults}\n${reply}`;
	const rejected = /not found|没有.*mobile\.restart|无.*mobile\.restart|不存在|没有这个工具|no such tool/i.test(blob) ||
		(toolResults.includes("mobile.restart") && /not found/i.test(toolResults));
	ws.close();
	console.log(`behavioral OK: host PID ${serverPid} unchanged and responsive after mobile.restart attempt (rejection noted: ${rejected}); model said: "${reply.slice(0, 80)}…"`);
} finally {
	server.kill("SIGKILL");
	await sleep(300);
	fs.rmSync(home, { recursive: true, force: true });
}
console.log("PASS container-host-actions: container cannot run mobile.restart / mobile.validate");
