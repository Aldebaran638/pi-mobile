// Replay the tool-call shapes behind "Tool question.ask not found" and pin which layer rejects each one.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-question-dispatch-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;

const stream = (name: string, args: unknown) => [
	`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "stub", choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: null }] })}\n\n`,
	`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "stub", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`,
];
const say = (text: string) => [
	`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "stub", choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })}\n\n`,
	`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "stub", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
];

// The shape under test, keyed by the user turn that requests it. Each turn answers once:
// the transcript keeps earlier markers, so matching them again would loop the tool forever.
let next: (() => string[]) | undefined;
const shapes: Record<string, () => string[]> = {
	"shape:top": () => stream("question.ask", { question: "Scope?", options: [{ label: "A" }, { label: "B" }] }),
	"shape:top-empty": () => stream("question.ask", {}),
	"shape:action": () =>
		stream("tool_use", { action: "question.ask", input: { delivery: "background", questions: [{ question: "A?" }, { question: "B?" }] } }),
	"shape:one-in-array": () =>
		stream("tool_use", { action: "question.ask", input: { questions: [{ question: "Only?", options: [{ label: "A" }, { label: "B" }], delivery: "background" }] } }),
	"shape:unknown": () => stream("tool_use", { action: "question.nope", input: {} }),
	"shape:invalid": () => stream("tool_use", { action: "question.ask", input: { bogus: 1 } }),
	"shape:plan-edit": () => stream("edit", { path: "note.txt", oldText: "a", newText: "b" }),
	"shape:plan-action": () =>
		stream("tool_use", { action: "question.ask", input: { delivery: "background", questions: [{ question: "C?" }, { question: "D?" }] } }),
};

const fixture = http.createServer(async (req, res) => {
	let body = "";
	for await (const chunk of req) body += chunk;
	const lines = next?.() ?? say("ok");
	next = undefined;
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	for (const line of lines) res.write(line);
	res.end("data: [DONE]\n\n");
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
assert.ok(address && typeof address !== "string");

const results: { shape: string; toolName?: string; text: string; isError?: boolean }[] = [];
try {
	fs.writeFileSync(
		path.join(root, "models.json"),
		JSON.stringify({
			providers: {
				stub: { baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture", models: [{ id: "stub" }] },
			},
		}),
	);
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "stub" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "probe", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const mobile = new MobileCollaboration(root, () => () => {});
	await mobile.attach(session, new Handoff());

	const snapshot = () => session.messages.length;
	const latest = (from: number) => {
		const slice = session.messages.slice(from) as { role?: string; toolName?: string; isError?: boolean; content?: { text?: string }[] }[];
		const hit = slice.findLast?.(message => message.role === "toolResult") ?? [...slice].reverse().find(message => message.role === "toolResult");
		assert.ok(hit, "expected a toolResult");
		return { toolName: hit.toolName, text: hit.content?.[0]?.text ?? "", isError: hit.isError };
	};
	const run = async (shape: string) => {
		const from = snapshot();
		const arm = shapes[shape];
		assert.ok(arm, `unknown shape ${shape}`);
		next = arm;
		try {
			await Promise.race([
				session.prompt(`Run ${shape} now`),
				new Promise((_, reject) => setTimeout(() => reject(new Error(`turn did not finish: ${shape}`)), 12_000).unref()),
			]);
		} catch (error) {
			const tail = session.messages
				.slice(-6)
				.map(message => {
					const raw = message as { role: string; toolName?: string; stopReason?: string; content?: unknown };
					const parts = Array.isArray(raw.content) ? raw.content : [];
					const kinds = parts.map(part => (part as { type?: string }).type).join("+");
					return `${raw.role}[${kinds}]${raw.toolName ? `(${raw.toolName})` : ""}${raw.stopReason ? `/${raw.stopReason}` : ""}`;
				})
				.join(" -> ");
			console.error(`[stuck] ${shape}; tail: ${tail}`);
			throw error;
		}
		next = undefined;
		const got = latest(from);
		results.push({ shape, ...got });
		return got;
	};

	// 1-2: the exact form every recorded failure used, with two argument shapes seen in history.
	const top = await run("shape:top");
	assert.equal(top.toolName, "question.ask");
	assert.match(top.text, /Tool question\.ask not found/);
	assert.equal(top.isError, true);
	const topEmpty = await run("shape:top-empty");
	assert.match(topEmpty.text, /Tool question\.ask not found/);

	// 3: correct form reaches the action, never the top-level lookup.
	const action = await run("shape:action");
	assert.doesNotMatch(action.text, /not found/);
	assert.match(action.text, /pending/);
	assert.notEqual(action.isError, true);

	// The feedback shape: a one-item questions array with per-item delivery is normalized, not rejected.
	const oneInArray = await run("shape:one-in-array");
	assert.doesNotMatch(oneInArray.text, /Invalid arguments|must have required properties/);
	assert.match(oneInArray.text, /pending/);
	assert.notEqual(oneInArray.isError, true);

	// 4-5: inside tool_use, the two rejection texts differ from the top-level one.
	// An unregistered action is rejected before approval, so strict mode is enough here.
	const unknown = await run("shape:unknown");
	assert.match(unknown.text, /Unknown tool_use action: question\.nope/);
	assert.match(unknown.text, /Available actions: /);
	assert.equal(unknown.isError, true);
	// A registered action with bad arguments still goes through approval first, so allow mode is needed.
	mobile.setPermissionMode("allow");
	const invalid = await run("shape:invalid");
	assert.match(invalid.text, /Invalid arguments for question\.ask/);
	mobile.setPermissionMode("strict");

	// 6: plan mode keeps the frozen tool table and blocks file writes at runtime.
	assert.ok(session.getActiveToolNames().includes("edit"));
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	assert.equal(session.getActiveToolNames().includes("edit"), true);
	const planEdit = await run("shape:plan-edit");
	assert.match(planEdit.text, /Plan mode blocks edit|计划模式/);
	assert.equal(fs.existsSync(path.join(root, "note.txt")), false, "the blocked edit wrote nothing");
	// A restricted tool set must not take question.ask with it.
	const planAction = await run("shape:plan-action");
	assert.doesNotMatch(planAction.text, /not found/);
	assert.match(planAction.text, /pending/);
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	assert.ok(session.getActiveToolNames().includes("edit"));

	console.log(`PASS question-dispatch (${results.length} shapes)`);
	for (const result of results) console.log(`  ${result.shape}: ${result.text.slice(0, 90)}`);
} finally {
	await new Promise<void>(resolve => fixture.close(() => resolve()));
	fs.rmSync(root, { recursive: true, force: true });
}