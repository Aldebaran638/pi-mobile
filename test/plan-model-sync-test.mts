// Toggling plan mode must restore the mode's own model and tell the phone, so the icon and the next request agree.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-plan-model-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;

const models: string[] = [];
const fixture = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	const model = (JSON.parse(raw) as { model?: string }).model ?? "unknown";
	models.push(model);
	// Slow enough that the run is still in flight when the phone leaves plan mode.
	if (raw.includes("run while leaving plan mode")) await new Promise(resolve => setTimeout(resolve, 400));
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model };
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
	res.end("data: [DONE]\n\n");
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
assert.ok(address && typeof address !== "string");

try {
	fs.writeFileSync(
		path.join(root, "models.json"),
		JSON.stringify({
			providers: {
				stub: {
					baseUrl: `http://127.0.0.1:${address.port}/v1`,
					api: "openai-completions",
					apiKey: "fixture",
					models: [
						{ id: "normal-model", reasoning: true },
						{ id: "plan-model", reasoning: true },
					],
				},
			},
		}),
	);
	fs.writeFileSync(
		path.join(root, "settings.json"),
		JSON.stringify({
			defaultProvider: "stub",
			defaultModel: "normal-model",
			collaboration: { plan: { model: "stub/plan-model", thinkingLevel: "high" } },
		}),
	);
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "probe", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	await session.setModel({ provider: "stub", id: "normal-model" } as never, { persist: false });
	const mobile = new MobileCollaboration(root, () => () => {});
	let refreshes = 0;
	mobile.onModelChanged = async () => {
		refreshes += 1;
	};
	await mobile.attach(session, new Handoff());

	const current = () => `${session.model?.provider}/${session.model?.id}@${session.thinkingLevel}`;
	assert.equal(current(), "stub/normal-model@off", "starts on the normal model");

	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	assert.equal(current(), "stub/plan-model@high", "plan mode applies the remembered plan model");
	const enteringRefreshes = refreshes;

	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	assert.equal(current(), "stub/normal-model@off", "leaving plan mode restores the normal model");
	assert.ok(refreshes > enteringRefreshes, "leaving plan mode must refresh the phone's model display");
	console.log(`PASS plan model sync: normal -> plan -> normal, refreshes=${refreshes}`);

	// Leaving while a turn is still running must not resend it, and the reply keeps its own model.
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	const running = session.prompt("run while leaving plan mode");
	await new Promise(resolve => setTimeout(resolve, 120));
	assert.equal(session.isIdle, false, "the turn is still running");
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false, "leaving plan mode does not wait for the turn");
	await running;
	assert.equal(models.length, 1, `exactly one request for the turn, saw ${models.join(",")}`);
	assert.equal(models[0], "plan-model", "the in-flight request keeps the plan model");
	assert.equal(current(), "stub/normal-model@off", "the phone stays on the normal model after the turn");
	const replies = session.messages.filter(message => message.role === "assistant") as { model?: string }[];
	assert.equal(replies.at(-1)?.model, "plan-model", "the reply records the model that actually answered");

	// A plan model that no longer exists must refuse the switch instead of reporting success.
	fs.writeFileSync(
		path.join(root, "settings.json"),
		JSON.stringify({
			defaultProvider: "stub",
			defaultModel: "normal-model",
			collaboration: { plan: { model: "stub/missing-model", thinkingLevel: "high" } },
		}),
	);
	const secondManager = SessionManager.create(root, path.join(root, "sessions-b"));
	secondManager.appendMessage({ role: "user", content: "probe", timestamp: Date.now() });
	const second = await createAgentSession({ cwd: root, agentDir: root, sessionManager: secondManager });
	await second.session.setModel({ provider: "stub", id: "normal-model" } as never, { persist: false });
	const secondMobile = new MobileCollaboration(root, () => () => {});
	const notices: string[] = [];
	secondMobile.ui.notify = (message: string) => { notices.push(message); };
	await secondMobile.attach(second.session, new Handoff());
	await secondMobile.togglePlanMode();
	assert.equal(secondMobile.collaboration.active, false, "an unusable plan model must not report a switch");
	assert.equal(`${second.session.model?.provider}/${second.session.model?.id}`, "stub/normal-model", "the model stays on normal");
	assert.ok(notices.some(message => /missing-model|not found|找不到|不可用/i.test(message)), `expected a readable reason, got ${JSON.stringify(notices)}`);
} finally {
	fixture.closeAllConnections?.();
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);