// Plan mode and the feedback switch keep the prompt and tool table frozen; only tail state notices change.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";
import { wireRequestInspection } from "../server/agent/request-wiring.mts";
import { createPrefixDiagnostics } from "../server/agent/prefix-cache.mts";
import { readToolFeedback, setToolFeedbackEnabled } from "../server/agent/tool-feedback-store.mts";
import { TOOL_FEEDBACK } from "../server/prompts/prompt-defaults.mts";

process.env.PI_OFFLINE = "1";
const payloads: Record<string, unknown>[] = [];
const server = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	const body = JSON.parse(raw) as Record<string, unknown>;
	payloads.push(body);
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model: body.model };
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } })}\n\n`);
	res.end("data: [DONE]\n\n");
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const port = (server.address() as { port: number }).port;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "prefix-runtime-state-"));
process.env.PI_CODING_AGENT_DIR = root;
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(root, "feedback");

try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: `http://127.0.0.1:${port}/v1`, api: "openai-completions", apiKey: "fixture",
		compat: { supportsMidConvoSystemMessages: false },
		models: [{ id: "local", compat: { supportsMidConvoSystemMessages: false }, contextWindow: 128000 }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "seed", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const diagnostics = createPrefixDiagnostics({ enabled: true });
	wireRequestInspection(session, undefined, diagnostics);
	const mobile = new MobileCollaboration(root, () => () => {});
	let hooks: Parameters<typeof session.setInteractiveHooks>[0];
	const install = session.setInteractiveHooks.bind(session);
	session.setInteractiveHooks = value => { hooks = value; install(value); };
	await mobile.attach(session, new Handoff());
	mobile.setPermissionMode("allow");
	assert.ok(hooks);
	const baselineTools = session.getActiveToolNames();

	const body = (index: number) => payloads[index]!;
	const systemOf = (index: number) => {
		const messages = body(index).messages as { role: string; content: string }[];
		return messages[0]?.content ?? "";
	};
	const toolsOf = (index: number) => JSON.stringify(body(index).tools ?? []);
	const flattened = (index: number) => ((body(index).messages ?? []) as { role?: string; content?: unknown }[]).map(message => {
		if (typeof message.content === "string") return message.content;
		if (Array.isArray(message.content)) return message.content.map(block => String((block as { text?: string }).text ?? "")).join("\n");
		return "";
	}).join("\n");

	await session.prompt("intro", { expandPromptTemplates: false });
	assert.equal(payloads.length, 1);
	const baseSystem = systemOf(0);
	const baseTools = toolsOf(0);
	const baselineToolDescription = hooks.tool.description;
	assert.ok(baselineTools.includes("edit") && baselineTools.includes("write"));

	// --- Issue #14: entering plan mode changes only the tail notice ---
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	assert.deepEqual(session.getActiveToolNames(), baselineTools, "tool table stays identical in plan mode");
	await session.prompt("plan question", { expandPromptTemplates: false });
	assert.equal(systemOf(1), baseSystem, "system prompt unchanged on entering plan mode");
	assert.equal(toolsOf(1), baseTools, "tool declarations unchanged on entering plan mode");
	assert.match(flattened(1), /<plan_state active="true">/);
	assert.match(flattened(1), /tasks\.draft/);
	assert.equal(diagnostics.list({ environment: "host", sessionFile: manager.getSessionFile()! })[1]?.diff?.previousIsPrefix, true,
		"the prefix stays intact when plan mode starts");
	assert.match(String(await hooks.approve("edit", { path: "x.txt", oldText: "a", newText: "b" })), /计划模式|blocks/);
	assert.match(String(await hooks.approve("write", { path: "x.txt", content: "x" })), /计划模式|blocks/);
	assert.match(String(await hooks.approve("tool_use", { action: "tasks.update", input: { items: [] } })), /计划模式|blocks/);
	assert.match(String(await hooks.approve("edit", { path: "x.txt", oldText: "a", newText: "b" })), /不要重试/);

	// Compaction drops the tail notice; the next request restores the plan constraint exactly once.
	manager.appendCompaction("summary", null, 1024);
	await session.prompt("after compact", { expandPromptTemplates: false });
	assert.match(flattened(2), /<plan_state active="true">/, "plan constraint is rebuilt after compaction");
	assert.equal(systemOf(2), baseSystem);
	assert.equal(toolsOf(2), baseTools);
	const planOccurrences = (flattened(2).match(/<plan_state active="true">/g) ?? []).length;
	assert.equal(planOccurrences, 1, "no duplicate plan notice");

	// --- exit plan mode: only an exit notice, no prefix change ---
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	assert.deepEqual(session.getActiveToolNames(), baselineTools);
	await session.prompt("execute turn", { expandPromptTemplates: false });
	assert.match(flattened(3), /<plan_state active="false">/);
	assert.equal(systemOf(3), baseSystem, "system prompt unchanged on leaving plan mode");
	assert.equal(toolsOf(3), baseTools, "tool declarations unchanged on leaving plan mode");
	assert.equal(await hooks.approve("edit", { path: "x.txt", oldText: "a", newText: "b" }), undefined,
		"edit is available again after leaving plan mode");

	// --- Issue #13: feedback switch never changes the prompt or tool declarations ---
	setToolFeedbackEnabled(true);
	mobile.syncFeedbackAction();
	assert.equal(hooks.tool.description, baselineToolDescription, "tool_use description stays frozen");
	await session.prompt("feedback on", { expandPromptTemplates: false });
	assert.match(flattened(4), /<tool_feedback enabled="true">/);
	assert.ok(flattened(4).includes(TOOL_FEEDBACK));
	assert.equal(systemOf(4), baseSystem, "system prompt unchanged when feedback switches on");
	assert.equal(toolsOf(4), baseTools, "tool declarations unchanged when feedback switches on");
	const feedbackIndex = diagnostics.list({ environment: "host", sessionFile: manager.getSessionFile()! }).length - 1;
	assert.equal(diagnostics.list({ environment: "host", sessionFile: manager.getSessionFile()! })[feedbackIndex]?.diff?.previousIsPrefix, true,
		"the prefix stays intact when feedback switches on");

	setToolFeedbackEnabled(false);
	mobile.syncFeedbackAction();
	await session.prompt("feedback off", { expandPromptTemplates: false });
	assert.match(flattened(5), /<tool_feedback enabled="false">/);
	assert.equal(systemOf(5), baseSystem, "system prompt unchanged when feedback switches off");
	assert.equal(toolsOf(5), baseTools, "tool declarations unchanged when feedback switches off");
	assert.match(String(await hooks.approve("tool_use", { action: "feedback.submit", input: { text: "x" } })), /工具反馈当前已关闭/);
	await assert.rejects(async () => hooks.tool.execute("call-1", { action: "feedback.submit", input: { text: "x" } }), /工具反馈当前已关闭/);
	assert.deepEqual(readToolFeedback().items, []);

	// Compaction while feedback is still enabled restores the enabled notice.
	setToolFeedbackEnabled(true);
	mobile.syncFeedbackAction();
	manager.appendCompaction("summary2", null, 1024);
	await session.prompt("feedback after compact", { expandPromptTemplates: false });
	assert.match(flattened(6), /<tool_feedback enabled="true">/, "enabled feedback notice is rebuilt after compaction");
	assert.equal(systemOf(6), baseSystem);
	assert.equal(toolsOf(6), baseTools);
	const feedbackCount = (flattened(6).match(/<tool_feedback enabled="true">/g) ?? []).length;
	assert.equal(feedbackCount, 1, "no duplicate feedback notice");

	const result = await hooks.tool.execute("call-2", { action: "feedback.submit", input: { text: "前缀稳定测试" } }) as { details: { ok: boolean } };
	assert.equal(result.details.ok, true);
	assert.equal(readToolFeedback().items.length, 1);
	console.log("PASS prefix runtime state: plan/feedback frozen prefix, tail notices, runtime blocks, compaction recovery");
} finally {
	setToolFeedbackEnabled(false);
	server.close();
	fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
