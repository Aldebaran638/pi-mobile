// U536126 — the container Pi loads the Mobile nudge extension: when a task run is active and the
// agent settles without making progress three times, the extension sends a nudge that triggers
// another turn. Seeds a task board (one unfinished item) and a running run state in the
// container's own volume, pre-records the baseline progress signature so the first settle is
// already a stall, then sends three prompts that keep the board unchanged and asserts the nudge
// arrives on the third settle. Uses the real dev container and a throwaway host HOME.
//
//   node test/container-nudge-test.mjs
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
const port = 4797;

function containerRunning() {
	try {
		return execFileSync("docker", ["inspect", "--format", "{{.State.Status}}", CONTAINER], { encoding: "utf8" }).trim() === "running";
	} catch {
		return false;
	}
}
if (!containerRunning()) {
	console.log(`SKIP container-nudge: ${CONTAINER} is not running`);
	process.exit(0);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "pm-cont-nudge-"));
const agent = path.join(home, ".pi", "agent");
fs.mkdirSync(agent, { recursive: true });
fs.copyFileSync(path.join(os.homedir(), ".pi/agent/models.json"), path.join(agent, "models.json"));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B" }));

// Seed the task board (one unfinished item) and a running run state in the container's own
// volume. The stall state starts empty: the first settle records the baseline signature, then
// three more no-progress settles trigger the nudge.
// Deploy the nudge extension into the container (it is new and not yet in the running image).
execFileSync("docker", ["cp", path.join(mobile, "containers/dev/pi-config/extensions/mobile-nudge.ts"), `${CONTAINER}:/home/node/.pi/agent/extensions/mobile-nudge.ts`]);
execFileSync("docker", ["exec", CONTAINER, "sh", "-c", "rm -f /home/node/.pi/agent/sessions/*/*.jsonl 2>/dev/null || true"]);
execFileSync("docker", ["exec", CONTAINER, "sh", "-c",
	`mkdir -p /workspace/.pi-mobile && printf '{"items":[{"id":"N01","text":"待完成的任务","status":"active"}]}\n' > /workspace/.pi-mobile/task-board.json`]);
execFileSync("docker", ["exec", CONTAINER, "sh", "-c",
	`printf '{"state":"running"}\n' > /workspace/.pi-mobile/task-run.json`]);
execFileSync("docker", ["exec", CONTAINER, "sh", "-c",
	`rm -f /workspace/.pi-mobile/task-run-state.json`]);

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
	const waitFor = async (pred, ms = 120_000) => {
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

	// 1. The nudge extension loaded: no extension_error for it.
	const extError = a.frames.find((f) => f.type === "event" && f.event?.type === "extension_error" && /mobile-nudge/.test(JSON.stringify(f.event ?? f)));
	assert.equal(extError, undefined, `the nudge extension failed to load: ${extError?.event?.error ?? JSON.stringify(extError)}`);

	// 2. Four settles without progress: the first records the baseline signature, then three
	//    stalls. On the fourth settle the nudge is sent and triggers a fifth turn.
	const NO_PROGRESS = "不要改任务表、不要用 task_board 工具。只回复：收到。";
	for (let i = 1; i <= 4; i++) {
		a.frames.length = 0;
		a.send({ type: "prompt", text: NO_PROGRESS });
		await a.waitFor((f) => f.type === "event" && f.event?.type === "message_end" && f.event?.message?.role === "assistant", 120_000);
	}

	// 3. The nudge fired on the fourth settle and triggered a fifth turn. Wait for that turn's
	//    settle: it is the response to the nudge.
	a.frames.length = 0;
	const nudgeSettle = await a.waitFor((f) => f.type === "event" && f.event?.type === "message_end" && f.event?.message?.role === "assistant", 120_000);
	const nudgeText = (nudgeSettle.event?.message?.content ?? [])
		.filter((part) => part?.type === "text")
		.map((part) => part.text)
		.join("\n");

	// 4. The stall counter was reset by the nudge.
	let stateAfter = "";
	try {
		stateAfter = execFileSync("docker", ["exec", CONTAINER, "cat", "--", "/workspace/.pi-mobile/task-run-state.json"], { encoding: "utf8" });
	} catch { /* file missing */ }
	const parsed = stateAfter ? JSON.parse(stateAfter) : {};
	assert.equal(parsed.stalled, 0, `the stall counter was not reset after the nudge: ${stateAfter}`);
	console.log("PASS container-nudge: nudge sent after three stalls, stall counter reset");
} finally {
	server.kill("SIGKILL");
	await sleep(300);
	execFileSync("docker", ["exec", CONTAINER, "sh", "-c", "rm -f /workspace/.pi-mobile/task-board.json /workspace/.pi-mobile/task-run.json /workspace/.pi-mobile/task-run-state.json"]);
	fs.rmSync(home, { recursive: true, force: true });
}
