// feedback.submit 的工具声明整场冻结；开关只影响尾部通知与运行时拦截，关闭时调用失败且不落库。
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
	mobile.setPermissionMode("ask");

	// 默认关闭：动作仍然声明在工具表里，但执行前直接拦截，不写任何反馈。
	assert.equal(readToolFeedback().enabled, false);
	assert.match(hooks!.tool.description, /feedback\.submit/, "关闭时也保持声明");
	const description = hooks!.tool.description;
	assert.match(String(await hooks!.approve("tool_use", { action: "feedback.submit", input: { text: "x" } })), /工具反馈当前已关闭.*不要重试/s);
	await assert.rejects(async () => hooks!.tool.execute("call-1", { action: "feedback.submit", input: { text: "不该写入" } }), /工具反馈当前已关闭/);
	assert.deepEqual(readToolFeedback().items, []);

	// 打开开关并同步：工具表不重建，调用写进全局池。
	setToolFeedbackEnabled(true);
	mobile.syncFeedbackAction();
	assert.equal(hooks!.tool.description, description, "开关变化不改写工具声明");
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

	// 计划模式放行：checkPlanTool 的只读白名单不比这个动作拦下来；工具表也保持原样。
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	assert.equal(hooks!.tool.description, description);
	assert.equal(await hooks!.approve("tool_use", { action: "feedback.submit", input: { text: "计划模式下也能提", tool: "read" } }), undefined);
	// 但计划模式仍然拦别的写动作，说明放行只针对这个动作。
	assert.match(String(await hooks!.approve("tool_use", { action: "skill.write", input: { scope: "project", name: "x", description: "d", body: "b" } })), /Plan mode blocks/);
	await mobile.togglePlanMode();

	// 关掉开关：声明仍在，执行被拦截，已收到的反馈不删。
	setToolFeedbackEnabled(false);
	mobile.syncFeedbackAction();
	assert.equal(hooks!.tool.description, description, "关闭也不改写工具声明");
	await assert.rejects(async () => hooks!.tool.execute("call-3", { action: "feedback.submit", input: { text: "关了不能写" } }), /工具反馈当前已关闭/);
	assert.match(String(await hooks!.approve("tool_use", { action: "feedback.submit", input: { text: "关了不能写" } })), /工具反馈当前已关闭/);
	assert.equal(readToolFeedback().items.length, 1, "关掉开关不删已有反馈");
	console.log("PASS tool-feedback action frozen with runtime interception");
} finally {
	setToolFeedbackEnabled(false);
	fs.rmSync(root, { recursive: true, force: true });
}
