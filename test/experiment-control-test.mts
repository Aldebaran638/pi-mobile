// Verify the experiment pause wired into a live session: a send pause blocks the model request until
// it is resolved (the fixture receives nothing while paused), and a tool pause blocks beforeToolCall
// until resolved. An in-flight action (no pending pause when the hook runs) is unaffected.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { createPauseController } from "../server/experiment-pause.mts";
import { wireExperimentControl } from "../server/experiment-control.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "experiment-pause-"));
process.env.PI_OFFLINE = "1";
let received = 0;
let lastPayload: unknown;
const fixture = http.createServer((req, res) => {
	let body = "";
	req.on("data", (c) => { body += c; });
	req.on("end", () => {
		received++;
		lastPayload = JSON.parse(body || "{}");
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
		res.end("data: [DONE]\n\n");
	});
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
assert.ok(address && typeof address !== "string");
fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture",
	models: [{ id: "probe", reasoning: false }],
} } }));
fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
const manager = SessionManager.create(root, path.join(root, "sessions"));
const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
const pause = createPauseController();
wireExperimentControl(session, pause);
try {
	// Send pause: set before the prompt, so the send is blocked until resolved.
	const sendPauseId = pause.setPause("send");
	const promptPromise = session.prompt("reply ok", { expandPromptTemplates: false });
	await new Promise((r) => setTimeout(r, 50));
	assert.equal(received, 0, "the model request is held while the send pause is pending");
	pause.resolve(sendPauseId, "continue");
	await promptPromise;
	assert.equal(received, 1, "the request goes out once the pause is resolved");

	// In-flight: with no pending pause, the next prompt proceeds without blocking.
	received = 0;
	await session.prompt("reply again", { expandPromptTemplates: false });
	assert.equal(received, 1, "an action with no pending pause is unaffected");

	// Scene: a send pause that stops keeps the captured payload, so a reconnect can inspect what was held.
	const scenePauseId = pause.setPause("send");
	const scenePrompt = session.prompt("reply scene", { expandPromptTemplates: false });
	await new Promise((r) => setTimeout(r, 50));
	pause.resolve(scenePauseId, "stop");
	await scenePrompt.catch(() => {}); // the stop throws inside the send; the scene is preserved
	assert.ok(pause.scene("send"), "the held send scene is captured");
	assert.equal(received, 1, "the stopped send never reached the fixture");

	// Edit-while-paused: change one field of the held payload, continue, and the provider receives only that change.
	received = 0;
	lastPayload = undefined;
	const editPauseId = pause.setPause("send");
	const editPrompt = session.prompt("reply edited", { expandPromptTemplates: false });
	await new Promise((r) => setTimeout(r, 50));
	const heldScene = pause.scene("send") as { messages: unknown[] };
	pause.editScene("send", { ...heldScene, temperature: 0.42 });
	pause.resolve(editPauseId, "continue");
	await editPrompt;
	assert.equal(received, 1, "the edited send went out once");
	assert.equal((lastPayload as { temperature?: number }).temperature, 0.42, "the provider received the edited field");
	assert.ok((lastPayload as { messages?: unknown[] }).messages, "the original messages are preserved");

	// Tool pause: beforeToolCall is held until resolved; stop rejects with a reason.
	const toolPauseId = pause.setPause("tool");
	const toolPromise = session.agent.beforeToolCall!({ toolCall: { name: "bash" } }, undefined);
	await new Promise((r) => setTimeout(r, 10));
	pause.resolve(toolPauseId, "stop");
	const blocked = await toolPromise;
	assert.deepEqual(blocked, { block: true, reason: "实验暂停：已停止工具执行" }, "stop rejects the pending tool with a reason");
	console.log("PASS experiment control: send pause holds the request, in-flight proceeds, tool pause stop rejects with reason");
} finally {
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
