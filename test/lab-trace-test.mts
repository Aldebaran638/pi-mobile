// The unified turn trace: the adapter's send attempt (from the onPayload hook) lands on the same
// bounded trace as the model return and tool execution, so one turn reads in the order it happened.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { createTrace } from "../server/sessions/session-events.mts";
import { wireTrace } from "../server/agent/trace-wiring.mts";
import { wireRequestInspection } from "../server/agent/request-wiring.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-trace-"));
process.env.PI_OFFLINE = "1";
let received: unknown;
const fixture = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	received = JSON.parse(raw);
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
try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture",
		models: [{ id: "probe", reasoning: false }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const trace = createTrace();
	wireTrace(session, trace, "session");
	wireRequestInspection(session, trace);
	// A real turn: the onPayload hook fires (send attempt), then the model returns.
	await session.prompt("hello lab");
	const boundaries = trace.list().map((event) => event.boundary).reverse();
	assert.ok(boundaries.includes("send"), `the adapter send attempt is on the trace, saw ${JSON.stringify(boundaries)}`);
	assert.ok(boundaries.includes("response"), "the model return is on the same trace");
	const sendIndex = boundaries.indexOf("send");
	const responseIndex = boundaries.indexOf("response");
	assert.ok(sendIndex < responseIndex, "the send attempt precedes the model return");
	const sendEvents = trace.list({ boundary: "send" });
	assert.ok(sendEvents.length >= 1, "at least one send attempt is recorded");
	assert.match(sendEvents[0]?.summary ?? "", /发送前观察/, "the send boundary states it is a pre-send observation, not delivery");
	assert.ok(trace.size() <= 200, "the trace stays bounded");
	console.log(`PASS lab trace: send + response on one bounded trace, send precedes return (${trace.size()} entries)`);
} finally {
	fixture.closeAllConnections?.();
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
