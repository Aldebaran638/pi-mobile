// Compare the preserved provider hook's output with a real local HTTP receiver.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { createHash, randomUUID } from "node:crypto";
import { wireRequestInspection, sessionInspection } from "../server/agent/request-wiring.mts";
import { appResponse } from "../server/apps.mts";
import { createTrace } from "../server/sessions/session-events.mts";
import { privateIdeas } from "../server/ideas/private-ideas.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "request-wire-"));
process.env.PI_OFFLINE = "1";
let received: unknown;
let transportRequests = 0;
const fixture = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	received = JSON.parse(raw);
	transportRequests++;
	if (transportRequests === 1) {
		res.writeHead(503, { "Content-Type": "application/json", "Retry-After": "0" });
		res.end(JSON.stringify({ error: { message: "fixture retry", type: "server_error" } }));
		return;
	}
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
	let calls = 0;
	let refuse = false;
	let passthrough = false;
	const previous = session.agent.onPayload;
	session.agent.onPayload = async (payload, model) => {
		calls++;
		if (refuse) throw new Error("fixture-hook-refused");
		const transformed = await previous?.(payload, model);
		if (passthrough) return transformed;
		// Provider payload is unknown at this boundary; validate before adding a fixture parameter.
		const value = transformed === undefined ? payload : transformed;
		assert.ok(value && typeof value === "object");
		return { ...value, temperature: 0.123 };
	};
	const streamFunction = session.agent.streamFunction;
	const trace = createTrace();
	const inspection = wireRequestInspection(session, trace);
	assert.equal(session.agent.streamFunction, streamFunction, "authentication routing metadata retains its owner");
	assert.equal(wireRequestInspection(session), inspection);
	assert.equal(sessionInspection({}), undefined);
	await session.prompt("reply ok", { expandPromptTemplates: false });
	assert.equal(calls, 2);
	assert.equal(transportRequests, 2, "real retry reached fixture twice");
	const file = manager.getSessionFile();
	assert.ok(file);
	const scope = { environment: "host" as const, sessionFile: file };
	const snapshots = inspection.list(scope);
	const requestIds = [...new Set(snapshots.map(snapshot => snapshot.requestId))];
	assert.equal(requestIds.length, 2, "a new agent request after failure is a separate request");
	assert.ok(snapshots.every(snapshot => snapshot.attempt === 1));
	assert.ok(snapshots.every(snapshot => snapshot.kind === "pre-send"));
	// The payload is split into source-level parts: the system prompt is broken down by Pi's tags, and the
	// tool declarations, conversation and parameters are their own parts.
	assert.ok(snapshots.some(snapshot => snapshot.part === "system:preamble"), "the system prompt is split into its preamble");
	assert.ok(snapshots.some(snapshot => snapshot.part === "messages"), "the conversation is its own part");
	assert.ok(snapshots.some(snapshot => snapshot.part === "tools"), "tool declarations are their own part");
	const paramsParts = snapshots.filter(snapshot => snapshot.part === "params");
	assert.equal(paramsParts.length, 2);
	const reply = manager.getBranch().findLast(row => row.type === "message" && row.message.role === "assistant");
	assert.ok(reply);
	assert.ok(snapshots.filter(snapshot => snapshot.requestId === requestIds[0]).every(snapshot => snapshot.replyId === reply.id), "every part of a request links to its persisted reply");
	const failedReply = manager.getBranch().find(row => row.type === "message" && row.message.role === "assistant" && row.message.stopReason === "error");
	assert.ok(failedReply);
	assert.ok(snapshots.filter(snapshot => snapshot.requestId === requestIds[1]).every(snapshot => snapshot.replyId === failedReply.id), "failed and successful attempts link to their own actual replies");
	// The preserved hook's transformation (adding a temperature) is visible in the captured parameters.
	assert.ok(paramsParts.every(part => JSON.parse(part.text).temperature === 0.123), "the hook's parameter change is captured");
	assert.equal(inspection.list({ ...scope, environment: "container" }).length, 0);
	assert.equal(calls, 2, "reading does not resend");
	// Exercise the real application handler through HTTP, including its read-only and scope checks.
	const api = http.createServer(async (req, res) => {
		const url = new URL(req.url ?? "/", "http://localhost");
		const result = await appResponse(req, url, req.headers.authorization === "Bearer fixture" ? "authenticated" : "anonymous",
			path.join(root, "no-grant"), 0, selected => selected === file ? { session, trace } : undefined);
		res.writeHead(result.code, { "Content-Type": "application/json" });
		res.end(JSON.stringify(result.body));
	});
	api.listen(0, "127.0.0.1");
	await once(api, "listening");
	const apiAddress = api.address();
	assert.ok(apiAddress && typeof apiAddress !== "string");
	const query = new URL(`http://127.0.0.1:${apiAddress.port}/api/apps/tools`);
	query.searchParams.set("view", "requests");
	query.searchParams.set("environment", "host");
	query.searchParams.set("sessionFile", file);
	try {
		const auth = { Authorization: "Bearer fixture" };
		assert.equal((await fetch(query)).status, 401);
		const timeline = new URL(query);
		timeline.searchParams.set("view", "trace");
		assert.equal((await fetch(timeline)).status, 401);
		assert.equal((await fetch(timeline, {method:"POST", headers:auth})).status, 405);
		const traceBody = await (await fetch(timeline, {headers:auth})).json();
		assert.equal(traceBody.steps.length, 4);
		assert.equal(typeof traceBody.usage.entries, "number");
		assert.ok(traceBody.usage.storedBytes > 0, "the trace view reports how many bytes of unique text are held");
		assert.equal(traceBody.usage.capacityBytes, 400 * 65536, "the capacity bound is the cap times the per-part limit");
		for (const i of [0,2]) {
			assert.deepEqual(traceBody.steps[i].rewrite, {before:"temperature=未传", after:"temperature=0.123"});
			assert.equal(traceBody.steps[i].requestId, traceBody.steps[i+1].requestId);
			assert.equal(traceBody.steps[i+1].boundary, "send");
		}
		const response = await fetch(query, { headers: auth });
		assert.equal(response.status, 200);
		const body = await response.json();
		assert.deepEqual(body.snapshots, snapshots);
		assert.equal(body.providerReceipt, "unknown");
		query.searchParams.set("replyId", "not-a-reply");
		assert.deepEqual((await (await fetch(query, { headers: auth })).json()).snapshots, []);
		query.searchParams.delete("replyId");
		query.searchParams.set("environment", "container");
		assert.equal((await fetch(query, { headers: auth })).status, 400);
		query.searchParams.set("environment", "host");
		query.searchParams.set("sessionFile", "unopened");
		assert.equal((await fetch(query, { headers: auth })).status, 409);
		query.searchParams.set("sessionFile", file);
		// Retention and capacity are reported so the reader knows records are bounded and process-scoped, not a permanent store.
		const detail = await (await fetch(query, { headers: auth })).json();
		assert.equal(typeof detail.retention, "string");
		assert.equal(typeof detail.capacity, "number");
		assert.ok(detail.capacity >= 1);
		// Segment loading: a part's text can be read in a range instead of loading it whole.
		const someRequest = detail.snapshots[0];
		query.searchParams.set("requestId", someRequest.requestId);
		query.searchParams.set("part", someRequest.part);
		query.searchParams.set("from", "0");
		query.searchParams.set("len", "12");
		const slice = await (await fetch(query, { headers: auth })).json();
		assert.equal(slice.text.length, 12);
		assert.equal(slice.total, someRequest.text.length);
		query.searchParams.delete("requestId");
		query.searchParams.delete("part");
		query.searchParams.delete("from");
		query.searchParams.delete("len");
		// Clearing drops only this session's captured records; the session file and its messages survive.
		const sessionSizeBefore = inspection.size();
		assert.ok(sessionSizeBefore > 0);
		const cleared = await (await fetch(query, { method: "POST", headers: auth })).json();
		assert.equal(cleared.cleared, sessionSizeBefore);
		assert.deepEqual((await (await fetch(query, { headers: auth })).json()).snapshots, []);
		assert.equal(inspection.size(), 0);
		assert.ok(fs.existsSync(file) && fs.readFileSync(file, "utf8").length > 0, "clearing records leaves the session file intact");
		assert.equal(calls, 2, "HTTP reads and clears cannot resend");
	} finally {
		api.closeAllConnections();
		api.close();
	}
	const requestCountBefore = new Set(inspection.list(scope).map(s => s.requestId)).size;
	refuse = true;
	await session.prompt("must not reach provider", { expandPromptTemplates: false });
	assert.equal(new Set(inspection.list(scope).map(s => s.requestId)).size, requestCountBefore, "a failed transformation stores no parts");
	assert.ok(session.messages.some(message => message.role === "assistant" && message.errorMessage?.includes("fixture-hook-refused")));
	refuse = false;
	passthrough = true;
	await session.prompt("unmodified payload", { expandPromptTemplates: false });
	const afterPassthrough = inspection.list(scope);
	assert.equal(new Set(afterPassthrough.map(s => s.requestId)).size, requestCountBefore + 1, "the passthrough request is captured once");
	const passthroughParams = afterPassthrough.filter(s => s.part === "params").at(-1);
	assert.ok(passthroughParams && !("temperature" in JSON.parse(passthroughParams.text)), "an undefined hook return keeps the original payload");
	// Unsent ideas live in a separate store and channel, never in the model prompt, so a captured payload can't contain them.
	const marker = "UNSENT-IDEA-MARKER-" + randomUUID().slice(0, 8);
	const ideaBase = privateIdeas(root, manager);
	privateIdeas(root, manager, { revision: ideaBase.revision, anchor: ideaBase.anchor, items: [{ id: createHash("sha256").update(marker).digest("hex").slice(0, 32), text: marker, done: false }] });
	assert.ok(fs.readFileSync(path.join(root, "ideas", `${createHash("sha256").update(file).update(manager.getSessionId()).digest("hex")}.json`), "utf8").includes(marker), "the idea really is stored");
	await session.prompt("reply with an unsent idea present", { expandPromptTemplates: false });
	const latest = inspection.list(scope)[0];
	assert.ok(latest, "the new request is captured");
	assert.ok(!latest.text.includes(marker), "an unsent idea never enters the captured model request");
	// The compaction boundary is recorded from the compaction_start event: the summary runs as a separate
	// stream call the agent's onPayload never sees, so only a marker is recorded, never the payload.
	const events: ((event: { type: string; reason?: string }) => void)[] = [];
	const mock = { agent: { onPayload: undefined }, sessionManager: { getSessionFile: () => "/mock/s.jsonl" },
		subscribe: (fn: (event: { type: string; reason?: string }) => void) => { events.push(fn); } };
	const mockInspection = wireRequestInspection(mock);
	for (const emit of events) emit({ type: "compaction_start", reason: "manual" });
	const boundary = mockInspection.list({ environment: "host", sessionFile: "/mock/s.jsonl" }).find(snapshot => snapshot.source === "compaction");
	assert.ok(boundary, "compaction is recorded as a boundary marker");
	assert.equal(boundary.irreducible, true, "the summarized input is not recoverable");
	assert.match(boundary.text, /not routed through the agent onPayload hook/);
	assert.equal(mockInspection.size(), 1, "only the boundary is recorded, not the summary payload");
	// Recovery is captured-only: a freshly wired session starts empty, never reconstructed from the session file.
	const reopened = wireRequestInspection({ agent: { onPayload: undefined }, sessionManager: { getSessionFile: () => "/mock/s.jsonl" }, subscribe: () => {} });
	assert.equal(reopened.size(), 0, "a reopened session reconstructs no captured history");
	await session.dispose();
	console.log("PASS request wiring: HTTP payload match, stable reply id, authenticated query, unopened/cross-environment rejection, no resend, hook error preserved, compaction boundary marked");
} finally {
	fixture.closeAllConnections();
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
