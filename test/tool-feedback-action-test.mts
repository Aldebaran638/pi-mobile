// tool_use 的 feedback.submit：开关关闭时不注册、调用失败；打开后出现并写入全局池；
// 开关切换会重建 tool_use 描述（已打开的会话即时生效）；计划模式放行。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";
import { readToolFeedback, setToolFeedbackEnabled } from "../server/agent/tool-feedback-store.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-tool-feedback-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(root, "feedback");
try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { fixture: {
		baseUrl: "http://127.0.0.1:1", api: "openai-completions", apiKey: "fixture", models: [{ id: "local" }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "local" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "hello", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const mobile = new MobileCollaboration(root, () => () => {});
	const install = session.setInteractiveHooks.bind(session);
	let hooks: Parameters<typeof install>[0];
	session.setInteractiveHooks = value => { hooks = value; install(value); };
	await mobile.attach(session, new Handoff());
	// ask 模式：feedback.submit 在白名单里，不该弹审批框。
	mobile.setPermissionMode("ask");

	// 默认关闭：tool_use 描述里没有 feedback.submit，硬调就是未知动作。
	assert.equal(readToolFeedback().enabled, false);
	assert.doesNotMatch(hooks!.tool.description, /feedback\.submit/, "关闭时描述里不列出这个动作");
	assert.match(String(await hooks!.approve("tool_use", { action: "feedback.submit", input: { text: "x" } })), /Unknown tool_use action/);
	await assert.rejects(async () => hooks!.tool.execute("call-1", { action: "feedback.submit", input: { text: "不该写入" } }), /Unknown tool_use action/);
	assert.deepEqual(readToolFeedback().items, []);

	// 打开开关并同步：同一个会话的 tool_use 描述立刻出现，调用写进全局池。
	setToolFeedbackEnabled(true);
	mobile.syncFeedbackAction();
	assert.match(hooks!.tool.description, /feedback\.submit/);
	assert.equal(await hooks!.approve("tool_use", { action: "feedback.submit", input: { text: "grep 缺上下文行数参数", tool: "grep", kind: "missing-param" } }), undefined, "ask 模式不弹审批框");
	const result = await hooks!.tool.execute("call-2", { action: "feedback.submit", input: { text: "grep 缺上下文行数参数", tool: "grep", kind: "missing-param" } }) as { details: { ok: boolean; duplicate: boolean } };
	assert.equal(result.details.ok, true);
	const saved = readToolFeedback();
	assert.equal(saved.items.length, 1);
	assert.equal(saved.items[0]?.text, "grep 缺上下文行数参数");
	assert.equal(saved.items[0]?.tool, "grep");
	assert.equal(saved.items[0]?.kind, "missing-param");
	assert.equal(saved.items[0]?.cwd, root, "记下是哪个项目提的");
	assert.equal(saved.items[0]?.status, "open");

	// 计划模式放行：checkPlanTool 的只读白名单不比这个动作拦下来。
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	assert.equal(await hooks!.approve("tool_use", { action: "feedback.submit", input: { text: "计划模式下也能提", tool: "read" } }), undefined);
	// 但计划模式仍然拦别的写动作，说明放行只针对这个动作。
	assert.match(String(await hooks!.approve("tool_use", { action: "skill.write", input: { scope: "project", name: "x", description: "d", body: "b" } })), /Plan mode blocks/);
	await mobile.togglePlanMode();

	// 关掉开关：同一个会话里描述立刻撤下，调用再次失败，已收到的反馈不删。
	setToolFeedbackEnabled(false);
	mobile.syncFeedbackAction();
	assert.doesNotMatch(hooks!.tool.description, /feedback\.submit/);
	await assert.rejects(async () => hooks!.tool.execute("call-3", { action: "feedback.submit", input: { text: "关了不能写" } }), /Unknown tool_use action/);
	assert.equal(readToolFeedback().items.length, 1, "关掉开关不删已有反馈");
	console.log("PASS tool-feedback action");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
