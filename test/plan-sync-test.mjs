// 计划模式状态同步: 双客户端与延迟模型回复下, plan-state 广播不等模型。
// 1. 两端 hello 的 planActive 与后端一致
// 2. A 切换计划模式, 两端在模型回复前就收到 plan-state
// 3. 模型还在流式回复时切换, 状态帧照常独立送达
// 4. B 断开重连, hello 的 planActive 与当前后端一致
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-plansync-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });

// 延迟 800ms 才回复的假模型: 给"切换发生在回复之前"留出窗口。
const stub = http.createServer((req, res) => {
	req.resume();
	setTimeout(() => {
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		res.write(`data: ${JSON.stringify({ id: "r", object: "chat.completion.chunk", created: 1, model: "local",
			choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
		res.write(`data: ${JSON.stringify({ id: "r", object: "chat.completion.chunk", created: 1, model: "local",
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
		res.end("data: [DONE]\n\n");
	}, 800);
});
stub.listen(0, "127.0.0.1");
await once(stub, "listening");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: `http://127.0.0.1:${stub.address().port}/v1`, api: "openai-completions", apiKey: "stub", models: [{ id: "local" }, { id: "plan-model", reasoning: true }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local",
	collaboration: { plan: { model: "stub/plan-model", thinkingLevel: "high" } } }));
fs.writeFileSync(path.join(home, "settings.json"), "{}");

const releases = path.join(os.homedir(), ".pi-mobile/releases");
const store = fs.readdirSync(releases).map(n => path.join(releases, n)).find(p => fs.existsSync(path.join(p, "healthy.json")));
const healthy = JSON.parse(fs.readFileSync(path.join(store, "healthy.json"), "utf8"));
const webDir = path.join(store, healthy[0], "mobile/frontend/dist");

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(r => probe.close(r));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: webDir, PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", c => log += c);
worker.stderr.on("data", c => log += c);
try {
	for (let i = 0; i < 100 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), "worker did not start: " + log.slice(-400));
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const url = `ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`;
	const client = (name) => new Promise((resolve, reject) => {
		const ws = new WebSocket(url);
		const state = { ws, name, planState: [], hello: null, settled: false, models: [], levels: [] };
		ws.on("message", (raw) => {
			const msg = JSON.parse(String(raw));
			if (msg.type === "hello" && msg.state?.open) state.hello = msg;
			if (msg.type === "plan-state") state.planState.push(msg.active);
			if (msg.type === "state") { state.models.push(msg.model?.id ?? null); state.levels.push(msg.thinkingLevel ?? null); }
			if (msg.type === "event" && msg.event?.type === "agent_settled") state.settled = true;
			if (msg.type === "error") console.log(name, "ERROR", msg.message);
		});
		ws.on("open", () => { ws.send(JSON.stringify({ type: "open", cwd })); resolve(state); });
		ws.on("error", reject);
	});
	const A = await client("A");
	const B = await client("B");
	await sleep(300);
	assert.equal(A.hello?.state?.planActive, false, "A hello planActive");
	assert.equal(B.hello?.state?.planActive, false, "B hello planActive");
	// A 打开计划模式: 两端都要在收到任何模型流量之前就拿到 plan-state。
	A.ws.send(JSON.stringify({ type: "plan-mode" }));
	await sleep(400);
	assert.deepEqual(A.planState, [false, true], "A got plan-state true (open + toggle)");
	assert.deepEqual(B.planState, [false, true], "B got plan-state true (second device)");
	// 每一端都要拿到计划模式自己的模型与档位, 不能只翻图标。
	assert.equal(A.models.at(-1), "plan-model", "A state carries the plan model");
	assert.equal(B.models.at(-1), "plan-model", "B state carries the plan model");
	assert.equal(A.levels.at(-1), "high", "A state carries the plan thinking level");
	// 发一条消息, 模型要 800ms 才回; 期间切回普通模式, 状态帧必须不等回复。
	A.ws.send(JSON.stringify({ type: "prompt", text: "hi" }));
	await sleep(200);
	A.ws.send(JSON.stringify({ type: "plan-mode" }));
	await sleep(400);
	assert.deepEqual(A.planState, [false, true, false], "A got plan-state false while model pending");
	assert.deepEqual(B.planState, [false, true, false], "B got plan-state false while model pending");
	assert.equal(A.models.at(-1), "local", "leaving restores the normal model on A");
	assert.equal(B.models.at(-1), "local", "leaving restores the normal model on B");
	await sleep(900);
	assert.ok(A.settled && B.settled, "model reply settled on both clients");
	// 流式结束后再开计划模式, 然后 B 断开重连: hello 必须与当前状态一致。
	A.ws.send(JSON.stringify({ type: "plan-mode" }));
	await sleep(300);
	B.ws.close();
	const B2 = await client("B2");
	await sleep(300);
	assert.equal(B2.hello?.state?.planActive, true, "reconnected hello matches server");
	assert.equal(B2.hello?.state?.model?.id, "plan-model", "reconnected hello carries the plan model");
	assert.equal(B2.hello?.state?.thinkingLevel, "high", "reconnected hello carries the plan level");
	A.ws.close();
	B2.ws.close();
	console.log("PASS plan-state sync: dual clients, delayed reply, reconnect hello consistent");
} finally {
	worker.kill("SIGKILL");
	stub.close();
	fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);
