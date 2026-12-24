// End-to-end source split on a real Mobile session: the task board, the skill declaration, and a
// previously-read skill body are three separately checkable sources; disabling the skill removes its
// declaration but leaves the read body in the conversation. No provider is contacted; the fixture model
// issues the read tool call itself, so the body enters the transcript the real way.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";
import { wireRequestInspection, sessionInspection } from "../server/agent/request-wiring.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "req-sources-e2e-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;
const skillFile = path.join(root, ".pi", "skills", "cart", "SKILL.md");
const SKILL_BODY = "SKILL-BODY-MARKER-9f3a totals come from the cart module";
let requestNo = 0;
const fixture = http.createServer((req, res) => {
	requestNo++;
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
	if (requestNo === 1) {
		// First turn: read the skill so its body lands in the transcript.
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "read_skill", type: "function", function: { name: "read", arguments: JSON.stringify({ path: skillFile }) } }] }, finish_reason: null }] })}\n\n`);
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
	} else {
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "done" }, finish_reason: null }] })}\n\n`);
		res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
	}
	res.end("data: [DONE]\n\n");
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture",
		models: [{ id: "probe", reasoning: false }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
	fs.mkdirSync(path.dirname(skillFile), { recursive: true });
	fs.writeFileSync(skillFile, `---\nname: cart\ndescription: Shopping cart helper\n---\n\n${SKILL_BODY}\n`);
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "查询购物车", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const mobile = new MobileCollaboration(root, () => () => {});
	await mobile.attach(session, new Handoff());
	mobile.checklist.importProject(session, "## T · 任务\n- [ ] T01 查询购物车\n- [x] T02 已完成项\n- [x] T03 另一完成项");
	const inspection = wireRequestInspection(session);
	// Turn one: the model reads the skill; its body enters the transcript as a tool result.
	await session.prompt("read the cart skill", { expandPromptTemplates: false });
	assert.ok(session.messages.some(m => m.role === "toolResult" && JSON.stringify(m.content).includes(SKILL_BODY)), "the skill body really was read into the transcript");
	// Turn two: capture the request and check the three sources separately.
	await session.prompt("now do the task", { expandPromptTemplates: false });
	const file = manager.getSessionFile();
	assert.ok(file);
	const scope = { environment: "host" as const, sessionFile: file };
	const snapshots = inspection.list(scope);
	// The read skill body must appear in some captured conversation; locate that request rather than assume an ordering.
	const withBody = snapshots.find(s => s.part === "messages" && s.text.includes(SKILL_BODY));
	assert.ok(withBody, "the previously-read skill body is captured in a conversation");
	const board = snapshots.find(p => p.part === "system:task_board" && p.text.includes("查询购物车"));
	assert.ok(board, "the task board is its own source");
	assert.match(board.text, /T03 \[完成\] 另一完成项/);
	const skills = snapshots.find(p => p.part === "system:skills" && p.text.includes("Shopping cart helper"));
	assert.ok(skills, "the skill declaration is its own source");
	assert.match(skills.text, /cart/);
	// Disabling the skill removes its declaration but leaves the read body behind.
	inspection.clear(scope);
	fs.renameSync(path.dirname(skillFile), path.join(root, "skills-gone"));
	await session.reload();
	await session.prompt("do the task again", { expandPromptTemplates: false });
	const after = inspection.list(scope);
	const residual = after.find(s => s.part === "messages" && s.text.includes(SKILL_BODY));
	assert.ok(residual, "the request after disabling still carries the read body");
	const residualSkills = after.find(s => s.requestId === residual.requestId && s.part === "system:skills");
	assert.ok(!residualSkills || !residualSkills.text.includes("Shopping cart helper"), "the declaration is gone after disabling");
	assert.ok(residual.text.includes(SKILL_BODY), "the read body survives disabling (residual)");
	await session.dispose();
	console.log("PASS source split e2e: task body, skill declaration and read body are separate; disabling leaves the residual");
} finally {
	fixture.closeAllConnections();
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
