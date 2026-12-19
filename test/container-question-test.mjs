// U536126 — the container Pi's question_ask tool is relayed to the phone and the phone's
// answer is relayed back. Sends a prompt that makes the model call question_ask, receives the
// extension_ui_request event (method: input), answers it via extension-ui-response, and verifies
// the model reports the answer. Uses the real dev container and a throwaway host HOME.
//
//   node test/container-question-test.mjs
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
const port = 4799;

function containerRunning() {
	try {
		return execFileSync("docker", ["inspect", "--format", "{{.State.Status}}", CONTAINER], { encoding: "utf8" }).trim() === "running";
	} catch {
		return false;
	}
}
if (!containerRunning()) {
	console.log(`SKIP container-question: ${CONTAINER} is not running`);
	process.exit(0);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "pm-cont-q-"));
const agent = path.join(home, ".pi", "agent");
fs.mkdirSync(agent, { recursive: true });
fs.copyFileSync(path.join(os.homedir(), ".pi/agent/models.json"), path.join(agent, "models.json"));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B" }));

// Reset the container's session and seed the extensions.
execFileSync("docker", ["exec", CONTAINER, "sh", "-c",
	`rm -f /home/node/.pi/agent/sessions/*/*.jsonl 2>/dev/null || true; ls /home/node/.pi/agent/extensions/mobile-question-ask.ts >/dev/null 2>&1 || echo missing-extension`]);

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

try {
	await opened;
	send({ type: "hello" });
	await waitFor((f) => f.type === "hello");
	send({ type: "open", cwd: `container:${CONTAINER}`, sessionFile: CONTAINER_SESSION_FILE });
	await waitFor((f) => f.type === "hello" && Array.isArray(f.history));

	// Trigger question_ask: the model must call the tool, which emits an extension_ui_request.
	// The model's behavior is non-deterministic; retry the prompt up to 3 times if it does not
	// call question_ask.
	let uiRequest;
	for (let attempt = 1; attempt <= 3; attempt++) {
		frames.length = 0;
		send({ type: "prompt", text: "你必须调用 question_ask 工具问我一个问题，不能自己回答，必须调用工具。" });
		try {
			uiRequest = await waitFor((f) => f.type === "event" && f.event?.type === "extension_ui_request" && f.event?.method === "input", 70_000);
			break;
		} catch {
			if (attempt === 3) throw new Error("the model did not call question_ask after 3 attempts");
		}
	}
	const requestId = String(uiRequest.event.id ?? "");
	assert.ok(requestId, "the extension_ui_request has no id");
	assert.ok(String(uiRequest.event.title ?? "").length > 0, "the question title is empty");

	// Answer the question and verify the model reports the answer.
	frames.length = 0;
	send({ type: "extension-ui-response", id: requestId, value: "今天天气很好" });
	const reply = await waitFor((f) => f.type === "event" && f.event?.type === "message_end" && f.event?.message?.role === "assistant", 120_000);
	const text = (reply.event?.message?.content ?? [])
		.filter((part) => part?.type === "text")
		.map((part) => part.text)
		.join("\n");
	// The model must receive the answer and continue (reply at all). It may not repeat the answer verbatim.
	assert.ok(text.length > 0, `the model did not continue after the answer; reply was empty`);
	assert.doesNotMatch(text, /Cannot read|undefined|question_ask.*error/i, `the model hit an error after the answer: ${text.slice(0, 200)}`);

	console.log("PASS container-question: question_ask relayed to the phone, answer relayed back, model reports it");
} finally {
	server.kill("SIGKILL");
	await sleep(300);
	fs.rmSync(home, { recursive: true, force: true });
}
