// Verify the experiment's editable context and tool invocation relationship on a real session:
// the registered tools contain the active ones, disabling a tool removes it from what the next
// request offers the model (the editable context), and the captured tool declarations reflect the
// change. The fixture model receives the real payload so the captured parts are what was sent.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { wireRequestInspection } from "../server/request-wiring.mts";
import { applyToolSelection } from "../server/tool-selection.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "experiment-ctx-"));
process.env.PI_OFFLINE = "1";
const fixture = http.createServer((req, res) => {
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
	res.end("data: [DONE]\n\n");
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
try {
	const inspection = wireRequestInspection(session);
	const registered = session.getAllTools().map((tool) => tool.name).sort();
	const activeBefore = session.getActiveToolNames().sort();
	// Tool invocation relationship: every active tool is registered; the active set is what is offered.
	for (const name of activeBefore) assert.ok(registered.includes(name), `${name} is active but not registered`);
	assert.ok(registered.includes("bash") && activeBefore.includes("bash"), "bash is registered and active by default");

	// Baseline: the first request offers the active tools.
	await session.prompt("reply one", { expandPromptTemplates: false });
	const file = manager.getSessionFile();
	assert.ok(file);
	const scope = { environment: "host" as const, sessionFile: file };
	const baselineTools = inspection.list(scope).find((entry) => entry.part === "tools");
	assert.ok(baselineTools, "the tools part is captured");
	const baselineToolNames = JSON.parse(baselineTools.text).map((tool: { function: { name: string } }) => tool.function.name).sort();
	assert.deepEqual(baselineToolNames, activeBefore, "the captured tool declarations equal the active set");

	// Editable context: disable bash; the next request no longer offers it.
	const selection = applyToolSelection(session, { disable: ["bash"] });
	assert.deepEqual(selection.active, activeBefore.filter((name) => name !== "bash"));
	await session.prompt("reply two", { expandPromptTemplates: false });
	const after = inspection.list(scope).filter((entry) => entry.part === "tools");
	const afterTools = after[0]; // list() is newest-first
	const afterToolNames = JSON.parse(afterTools.text).map((tool: { function: { name: string } }) => tool.function.name).sort();
	assert.ok(!afterToolNames.includes("bash"), "the disabled tool is no longer offered");
	assert.deepEqual(afterToolNames, selection.active, "the captured declarations now equal the reduced active set");
	console.log("PASS experiment context: registered contains active, disabling a tool changes the next request's tool declarations");
} finally {
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
