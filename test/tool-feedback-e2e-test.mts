// 假模型端到端：开关关着时两次请求里都没有提醒与 feedback.submit；
// 通过手机接口打开开关后，已打开的会话下一轮就带上提醒、模型调用写入全局文件；
// 关掉后两处同时撤下，已有反馈保留。
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";
import { appResponse } from "../server/apps.mts";
import { TOOL_FEEDBACK } from "../server/prompts/prompt-defaults.mts";
import { readToolFeedback } from "../server/agent/tool-feedback-store.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "tool-feedback-e2e-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(root, "tool-feedback");

const seen: {system: string; tools: {name: string; description: string}[]}[] = [];
let call = 0;
const sse = (res: http.ServerResponse, chunks: unknown[]) => {
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
	for (const chunk of chunks) res.write(`data: ${JSON.stringify({ ...base, choices: [chunk] })}\n\n`);
	res.end("data: [DONE]\n\n");
};
const fixture = http.createServer((req, res) => {
	let raw = "";
	req.on("data", chunk => { raw += chunk; });
	req.on("end", () => {
		call++;
		const body = JSON.parse(raw);
		const system = (body.messages ?? []).filter((m: {role: string}) => m.role === "system").map((m: {content: unknown}) => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
		seen.push({ system, tools: (body.tools ?? []).map((tool: {function: {name: string; description: string}}) => ({ name: tool.function.name, description: tool.function.description })) });
		if (call === 2) {
			// 第二次调用：模型用 tool_use 的 feedback.submit 记一条。
			sse(res, [
				{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "fb1", type: "function", function: { name: "tool_use", arguments: JSON.stringify({ action: "feedback.submit", input: { text: "grep 缺上下文行数参数", tool: "grep", kind: "missing-param" } }) } }] }, finish_reason: null },
				{ index: 0, delta: {}, finish_reason: "tool_calls" },
			]);
			return;
		}
		sse(res, [
			{ index: 0, delta: { role: "assistant", content: "好的" }, finish_reason: null },
			{ index: 0, delta: {}, finish_reason: "stop" },
		]);
	});
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const fixturePort = (fixture.address() as { port: number }).port;

let mode: "anonymous" | "authenticated" = "authenticated";
let mobile: MobileCollaboration | undefined;
const api = http.createServer(async (req, res) => {
	const result = await appResponse(req, new URL(req.url ?? "/", "http://localhost"), mode, path.join(root, "no-grant"),
		undefined, undefined, () => mobile?.syncFeedbackAction());
	res.writeHead(result.code, { "Content-Type": "application/json" }).end(JSON.stringify(result.body));
});
api.listen(0, "127.0.0.1");
await once(api, "listening");
const apiBase = `http://127.0.0.1:${(api.address() as { port: number }).port}/api/apps/feedback`;

try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: `http://127.0.0.1:${fixturePort}/v1`, api: "openai-completions", apiKey: "fixture",
		models: [{ id: "probe", reasoning: false }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	mobile = new MobileCollaboration(root, () => () => {});
	await mobile.attach(session, new Handoff());

	const toolUseOf = (entry: (typeof seen)[number]) => entry.tools.find(tool => tool.name === "tool_use");

	// 第一轮（默认关闭）：请求里既没有提醒也没有 feedback.submit。
	await session.prompt("第一轮", { expandPromptTemplates: false });
	assert.equal(seen.length, 1);
	assert.equal(seen[0]!.system.includes(TOOL_FEEDBACK), false, "关闭时系统提示里没有通知提醒");
	assert.doesNotMatch(toolUseOf(seen[0]!)?.description ?? "", /feedback\.submit/, "关闭时 tool_use 描述里没有这个动作");

	// 手机接口打开开关（带同步回调）：下一轮请求立刻带上提醒与工具。
	const toggled = await fetch(apiBase, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) });
	assert.equal(toggled.status, 200);
	assert.equal((await toggled.json()).enabled, true);
	await session.prompt("第二轮", { expandPromptTemplates: false });
	// 第二轮会产生两个请求：先工具调用，再返回最终答复。
	assert.equal(seen.length, 3, "第二轮有一次工具调用与一次收尾");
	assert.ok(seen[1]!.system.includes(TOOL_FEEDBACK), "打开后系统提示里出现提醒");
	assert.match(toolUseOf(seen[1]!)?.description ?? "", /feedback\.submit/);
	const saved = readToolFeedback();
	assert.equal(saved.items.length, 1, "模型调用写进了全局反馈池");
	assert.equal(saved.items[0]?.text, "grep 缺上下文行数参数");
	assert.equal(saved.items[0]?.tool, "grep");
	assert.equal(saved.items[0]?.kind, "missing-param");
	assert.equal(saved.items[0]?.cwd, root);

	// 关掉开关：下一轮两处同时撤下，已有反馈保留。
	const off = await fetch(apiBase, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) });
	assert.equal(off.status, 200);
	await session.prompt("第三轮", { expandPromptTemplates: false });
	assert.equal(seen.length, 4);
	assert.equal(seen[3]!.system.includes(TOOL_FEEDBACK), false, "关掉后系统提示里不再有提醒");
	assert.doesNotMatch(toolUseOf(seen[3]!)?.description ?? "", /feedback\.submit/, "关掉后工具描述里也撤下");
	assert.equal(readToolFeedback().items.length, 1, "关掉开关不删已有反馈");

	// 未鉴权读不到。
	mode = "anonymous";
	assert.equal((await fetch(apiBase)).status, 401);
	console.log("PASS tool-feedback e2e");
} finally {
	api.close();
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
