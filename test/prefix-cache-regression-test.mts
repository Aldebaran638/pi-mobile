// Prefix-cache regression fixtures: capture the real serialized payloads of both adapters and prove where
// a task-board change breaks the cached prefix before the fix, without storing request text in diagnostics.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createAgentSession, DefaultResourceLoader, SessionManager, createToolUse } from "../server/agent/pi.mts";
import { bindSkillFilter, disabledSkills, setDisabledSkills } from "../server/skills/skill-session.mts";
import { wireRequestInspection } from "../server/agent/request-wiring.mts";
import { createPrefixDiagnostics } from "../server/agent/prefix-cache.mts";

process.env.PI_OFFLINE = "1";

interface Captured {
	url: string;
	body: Record<string, unknown>;
	raw: string;
}

const captured: Captured[] = [];
const server = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	captured.push({ url: req.url ?? "", body: JSON.parse(raw), raw });
	if ((req.url ?? "").includes("/chat/completions")) {
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } })}\n\n`);
		res.end("data: [DONE]\n\n");
		return;
	}
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const send = (event: Record<string, unknown>) => res.write(`event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`);
	send({ type: "response.created", response: { id: "resp_1", status: "in_progress" } });
	send({ type: "response.output_item.added", output_index: 0, item: { type: "message", id: "msg_1", role: "assistant", content: [] } });
	send({ type: "response.output_text.delta", output_index: 0, content_index: 0, item_id: "msg_1", delta: "ok" });
	send({ type: "response.completed", response: { id: "resp_1", status: "completed", usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12,
		input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } });
	res.end();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const port = (server.address() as { port: number }).port;

const roots: string[] = [];

/** One isolated session with a stub provider and a mutable task-board block inside the append prompt. */
async function fixture(api: string, compat: Record<string, unknown>) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "prefix-cache-"));
	roots.push(root);
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: `http://127.0.0.1:${port}/v1`, api, apiKey: "fixture", compat, models: [{ id: "probe", reasoning: false, compat }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	let board = "A1 pending\nA2 blocked";
	session.setInteractiveHooks({
		tool: createToolUse(new Map(), undefined),
		approve: async () => undefined,
		takeNotice: () => undefined,
		getPrompt: () => `rules\n\n<task_board>\n${board}\n</task_board>`,
	});
	const diagnostics = createPrefixDiagnostics({ enabled: true });
	wireRequestInspection(session, undefined, diagnostics);
	const file = manager.getSessionFile();
	assert.ok(file);
	const scope = { environment: "host" as const, sessionFile: file };
	return { session, diagnostics, scope, file, setBoard: (next: string) => { board = next; } };
}

function items(body: Record<string, unknown>): unknown[] {
	if (Array.isArray(body.messages)) return body.messages;
	if (Array.isArray(body.input)) return body.input;
	return [];
}

try {
	// 1. Chat-completions without mid-conversation system messages: a board change rewrites the head,
	// so the second request is no longer an extension of the first one.
	{
		const { session, diagnostics, scope, setBoard } = await fixture("openai-completions", { supportsMidConvoSystemMessages: false });
		captured.length = 0;
		await session.prompt("first", { expandPromptTemplates: false });
		assert.equal(captured.length, 1);
		const first = captured[0].body;
		const firstMessages = items(first);
		assert.equal((firstMessages[0] as { role: string }).role, "system");
		assert.match(JSON.stringify(firstMessages[0]), /A1 pending/);

		setBoard("A1 done\nA2 pending");
		await session.prompt("second", { expandPromptTemplates: false });
		const second = captured[1].body;
		const secondMessages = items(second);
		const before = JSON.stringify(firstMessages);
		const after = JSON.stringify(secondMessages);
		// The pre-fix failure sample: the system message (index 0) changes once the task board changes.
		assert.notEqual(JSON.stringify(secondMessages[0]), JSON.stringify(firstMessages[0]),
			"collapse adapter: board change rewrites the leading system message");
		assert.ok(!after.startsWith(before), "collapse adapter: previous messages are not a prefix of the new request");
		assert.equal(secondMessages.length, firstMessages.length + 2, "history is re-sent with the new user message");

		const observations = diagnostics.list(scope);
		assert.equal(observations.length, 2);
		const [one, two] = observations;
		assert.equal(one?.trigger, "user");
		assert.equal(one?.api, "openai-completions");
		assert.equal(one?.provider, "stub");
		assert.equal(one?.model, "probe");
		assert.equal(one?.transport, "unknown");
		assert.equal(one?.diff, null, "the first request has nothing to compare against");
		assert.equal(two?.diff?.firstDiff, "system[0].content", "the first difference is the system head");
		assert.equal(two?.diff?.previousIsPrefix, false, "old request is not a prefix on this adapter");
		assert.equal(two?.diff?.toolsChanged, false);
		assert.deepEqual(two?.diff?.changedParams, []);
		assert.equal(diagnostics.counters(scope).observed, 2);
		assert.equal(diagnostics.counters(scope).withUsage, 2);
		// No request text or board content may survive in the diagnostics record.
		const serialized = JSON.stringify(observations);
		assert.ok(!serialized.includes("A1 pending") && !serialized.includes("rules"), "diagnostics hold no request text");
		assert.ok(observations.every(observation => observation.bytes.system > 0 && observation.bytes.total >= observation.bytes.input));
	}

	// 2. Responses with mid-conversation system messages: the update is appended after the old input, so
	// the previous serialized input stays a full prefix.
	{
		const { session, diagnostics, scope, setBoard } = await fixture("openai-responses", { supportsMidConvoSystemMessages: true });
		captured.length = 0;
		await session.prompt("first", { expandPromptTemplates: false });
		setBoard("A1 done\nA2 pending");
		await session.prompt("second", { expandPromptTemplates: false });
		const firstItems = items(captured[0].body);
		const secondItems = items(captured[1].body);
		assert.equal(JSON.stringify(secondItems.slice(0, firstItems.length)), JSON.stringify(firstItems),
			"responses adapter: the old transcript stays as the request prefix");
		const update = secondItems.find(item => JSON.stringify(item).includes("Updated system prompt section"));
		assert.ok(update, "the changed section arrives as a later item, not inside the leading prompt");
		// The cache key travels with the session: stable inside one session, different across sessions.
		const firstKey = captured[0].body.prompt_cache_key;
		const secondKey = captured[1].body.prompt_cache_key;
		assert.ok(typeof firstKey === "string" && firstKey.length > 0, "responses requests carry a cache key");
		assert.equal(secondKey, firstKey, "the cache key is stable across turns of one session");
		const observations = diagnostics.list(scope);
		const two = observations[1];
		assert.equal(two?.diff?.previousIsPrefix, true, "old request remains a prefix when the update is appended");
		assert.equal(two?.cacheKey, "present");
		// Another session must not share the cache key: no cross-session prefix sharing.
		const other = await fixture("openai-responses", { supportsMidConvoSystemMessages: true });
		captured.length = 0;
		await other.session.prompt("first", { expandPromptTemplates: false });
		const otherKey = captured[0].body.prompt_cache_key;
		assert.ok(typeof otherKey === "string" && otherKey !== firstKey, "each session gets its own cache key");
		assert.ok((two?.diff?.inputIndex ?? -1) >= 0, "the first difference is a later input index");
		assert.ok(two?.bytes.system !== undefined && two.bytes.input > 0);
	}

	// 3. A reminder turn keeps the trigger classification distinct and records no extra model call.
	{
		const { session, diagnostics, scope } = await fixture("openai-responses", { supportsMidConvoSystemMessages: true });
		captured.length = 0;
		await session.prompt("first", { expandPromptTemplates: false });
		await session.sendCustomMessage({ customType: "mobile-reminder", content: "任务 · A1 继续", display: true }, { triggerTurn: true });
		assert.equal(captured.length, 2);
		const observations = diagnostics.list(scope);
		assert.equal(observations[1]?.trigger, "reminder");
		assert.ok(captured[0].body.prompt_cache_key !== undefined, "the same provider still carries its key");
		assert.equal(diagnostics.counters(scope).observed, 2);
	}

	// 4. Skill catalog changes mid-session: the declaration changes once per real change (name or description),
	// and a body-only edit reaches the model only through the explicit skill command.
	{
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "prefix-skill-"));
		roots.push(root);
		fs.mkdirSync(path.join(root, "skills", "probe-skill"), { recursive: true });
		fs.writeFileSync(path.join(root, "skills", "probe-skill", "SKILL.md"),
			"---\nname: probe-skill\ndescription: MARKER-4c1d 用于前缀对照\n---\n\n正文第一版\n");
		fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
			baseUrl: `http://127.0.0.1:${port}/v1`, api: "openai-responses", apiKey: "fixture",
			compat: { supportsMidConvoSystemMessages: true },
			models: [{ id: "probe", reasoning: false, compat: { supportsMidConvoSystemMessages: true } }],
		} } }));
		fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
		const loader = new DefaultResourceLoader({ cwd: root, agentDir: root });
		await loader.reload();
		const manager = SessionManager.create(root, path.join(root, "sessions"));
		const { session } = await createAgentSession({ cwd: root, agentDir: root, resourceLoader: loader, sessionManager: manager });
		bindSkillFilter(session, disabledSkills(session.sessionManager));
		const file = manager.getSessionFile();
		assert.ok(file);
		const diagnostics = createPrefixDiagnostics({ enabled: true });
		wireRequestInspection(session, undefined, diagnostics);
		const scope = { environment: "host" as const, sessionFile: file };
		const texts = (index: number) => items(captured[index].body).map(item => JSON.stringify(item));

		captured.length = 0;
		await session.prompt("first", { expandPromptTemplates: false });
		assert.ok(texts(0).some(item => item.includes("probe-skill") && item.includes("MARKER-4c1d")),
			"the catalog declares name and description, not the body");
		assert.ok(!texts(0).join(" ").includes("正文第一版"), "the skill body is not in the catalog");

		// Body-only edit: the declaration is unchanged, so the next request keeps its prefix.
		fs.writeFileSync(path.join(root, "skills", "probe-skill", "SKILL.md"),
			"---\nname: probe-skill\ndescription: MARKER-4c1d 用于前缀对照\n---\n\n正文第二版\n");
		await loader.reload();
		await session.prompt("second", { expandPromptTemplates: false });
		assert.equal(diagnostics.list(scope)[1]?.diff?.previousIsPrefix, true, "a body-only edit leaves the prefix intact");
		assert.ok(!items(captured[1].body).map(item => JSON.stringify(item)).join(" ").includes("正文第二版"),
			"the new body stays out until the skill is invoked");
		await session.prompt("/skill:probe-skill 看正文", { expandPromptTemplates: true });
		assert.ok(JSON.stringify(captured[2].body).includes("正文第二版"), "explicit invocation reads the new body");

		// Session-level disable: the declaration really loses the skill, one prefix rebuild, then stable again.
		setDisabledSkills(session, ["probe-skill"]);
		await session.prompt("third", { expandPromptTemplates: false });
		const third = items(captured[3].body).map(item => JSON.stringify(item));
		const disableUpdate = third.find(item => item.includes("Removed system prompt section") && item.includes("skills")) ?? "";
		assert.ok(disableUpdate.length > 0, "the skill catalog change arrives as an appended section removal");
		assert.ok(!disableUpdate.includes("MARKER-4c1d"), "a disabled skill disappears from the declaration");
		const merged = texts(0).concat(texts(1));
		assert.equal(diagnostics.list(scope)[3]?.diff?.previousIsPrefix, true,
			"the disable arrives as an appended update, so later requests keep the prefix");
		await session.prompt("fourth", { expandPromptTemplates: false });
		assert.equal(diagnostics.list(scope)[4]?.diff?.previousIsPrefix, true, "no change on the next request");
		assert.ok(captured[4].body !== undefined && merged.length > 0);
	}

	console.log("prefix-cache-regression: 两种适配器的序列化前缀对照、诊断投影与 Skill 目录变化通过");
} finally {
	server.close();
	for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
