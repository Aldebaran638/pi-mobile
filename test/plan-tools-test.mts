// Inspect actual Mobile hooks without running shell commands or contacting a provider.
import assert from "node:assert/strict";
// These cases exercise the legacy prompt path and its old read/write timing.
process.env.PI_MOBILE_TASK_CONTEXT = "legacy";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration } from "../server/agent/collaboration.mts";
import { layerPaths, writeLayer } from "../server/prompts/prompt-layers.mts";
import { Checklist } from "../server/tasks/checklist.mts";
import { Handoff } from "../server/sessions/handoff.mts";
import { taskDraftAction } from "../server/agent/plan-draft.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-plan-tools-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;
let onSummary: (() => void) | undefined;
const calls: string[] = [];
const fixture = http.createServer(async (req, res) => {
	let body = "";
	for await (const chunk of req) body += chunk;
	const { model } = JSON.parse(body);
	calls.push(model);
	if (onSummary) {
		onSummary();
		return;
	}
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	for (const delta of [{ role: "assistant", content: "summary" }, {}]) {
		res.write(`data: ${JSON.stringify({ id: "test", model, object: "chat.completion.chunk", created: 1, choices: [{ index: 0, delta, finish_reason: delta.content ? null : "stop" }] })}\n\n`);
	}
	res.end("data: [DONE]\n\n");
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
assert.ok(address && typeof address !== "string");
try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { summary: { baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture", models: [{ id: "normal" }, { id: "execute" , reasoning: true }] }, fixture: {
		baseUrl: "http://127.0.0.1:1", api: "openai-completions", apiKey: "fixture", models: [{ id: "local" }, { id: "work", reasoning: true }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "local" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "查询", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const frames: Record<string, unknown>[] = [];
	const planPushes: { active: boolean }[] = [];
	const notifies: { message: string }[] = [];
	const pendingFrames: { pending: boolean }[] = [];
	const mobile = new MobileCollaboration(root, () => (type, payload) => {
		if (type === "ui-select" || type === "ui-editor") frames.push(payload);
		if (type === "ui-notify") notifies.push(payload as { message: string });
		if (type === "plan-state") planPushes.push(payload as { active: boolean });
		if (type === "pending-execution") pendingFrames.push(payload as { pending: boolean });
	});
	const install = session.setInteractiveHooks.bind(session);
	let hooks: Parameters<typeof install>[0] | undefined;
	session.setInteractiveHooks = value => { hooks = value; install(value); };
	await mobile.attach(session, new Handoff());
	assert.ok(hooks);
	const { approve, getPrompt } = hooks;
	const draft = taskDraftAction(session, mobile.checklist, mobile.collaboration);
	const command = { command: "printf hello" };
	for (const mode of ["strict", "allow"] as const) {
		mobile.setPermissionMode(mode);
		const normal = await approve("bash", command);
		await mobile.togglePlanMode();
		assert.equal(mobile.collaboration.active, true);
		assert.equal(planPushes.at(-1)!.active, true);
		assert.equal(await approve("bash", command), normal);
		await mobile.togglePlanMode();
		assert.equal(mobile.collaboration.active, false);
		assert.equal(planPushes.at(-1)!.active, false);
	}
	assert.match(getPrompt() ?? "", /大白话.*下一步.*不要在聊天里贴任务表/);
	// The prompt is resolved per request: a layer edit shows up on the next getPrompt, and is undone the same way.
	const layers = layerPaths(root, root);
	writeLayer(layers.project, "chat-guidance", { mode: "replace", text: "热加载测试的汇报要求" });
	assert.match(getPrompt() ?? "", /热加载测试的汇报要求/, "an edit applies to the next request without a restart");
	writeLayer(layers.project, "task-verify", { mode: "disable", text: "" });
	assert.ok(!/逐项验收/.test(getPrompt() ?? ""), "a disabled segment is not injected");
	writeLayer(layers.project, "chat-guidance", null);
	writeLayer(layers.project, "task-verify", null);
	assert.match(getPrompt() ?? "", /大白话/, "revoking puts the default back");
	assert.match(getPrompt() ?? "", /逐项验收/, "the re-enabled setting is injected again");
	const before = session.getActiveToolNames();
	const normalPrompt = getPrompt() ?? "";
	await mobile.togglePlanMode();
	assert.equal(getPrompt() ?? "", normalPrompt, "计划模式不改写系统提示词（前缀冻结）");
	assert.deepEqual(session.getActiveToolNames(), before, "计划模式不改写工具表（前缀冻结）");
	const planNotice = hooks.takeNotice() as { content?: string } | undefined;
	assert.match(planNotice?.content ?? "", /<plan_state active="true">/);
	assert.match(planNotice?.content ?? "", /tasks\.draft/, "计划模式约束改走尾部状态通知");
	assert.ok(session.getActiveToolNames().includes("tool_use"));
	for (const name of ["read", "bash"]) {
		assert.ok(session.getActiveToolNames().includes(name), name);
		assert.equal(await approve(name, {}), undefined);
	}
	for (const name of ["grep", "find", "ls"]) assert.equal(await approve(name, {}), undefined);
	for (const name of ["edit", "write"]) {
		assert.ok(session.getActiveToolNames().includes(name), `${name} 保持声明`);
		const blocked = await approve(name, {}) ?? "";
		assert.match(blocked, /blocks/);
		assert.match(blocked, /计划模式.*不要重试/s);
	}
	for (const action of ["question.ask", "tasks.draft", "tasks.update"]) {
		assert.equal(await approve("tool_use", { action, input: { read: true } }), undefined);
	}
	assert.match(await approve("tool_use", { action: "tasks.update", input: { items: [] } }) ?? "", /blocks/);
	assert.doesNotMatch(hooks.tool.description, /plan\.submit|submit the task book/);
	assert.match(await approve("tool_use", { action: "plan.submit", input: { markdown: "old" } }) ?? "", /tasks.draft/);
	assert.match(await approve("tool_use", { action: "tasks.update", input: { requirement: "T01" } }) ?? "", /blocks/);
	const longTitle = "旧需求正文".repeat(15) + "不能丢掉的结尾";
	mobile.checklist.importProject(session, `## T · tasks\n- [ ] T01 查询\n- [ ] T02 ${longTitle}`);
	const original = mobile.checklist.snapshot();
	const detail = "点开需求就能看到查询结果。输入一个编号会立刻返回对应内容，查不到时明确说明原因。怎么算对：能查到正确结果且不报错。";
	const input = { revision: original.revision, previous: null, requirements: [{ id: "T01", goal: "查询", outcome: detail, steps: ["检查"], acceptance: ["返回结果"] }] };
	assert.throws(() => draft.execute(input), /重新读取/);
	// The draft read is a compact board now: same revision, one row per task, no full text.
	const board = await draft.execute({ read: true }) as ReturnType<Checklist["summary"]> & { previous: null; draft: null };
	assert.equal(board.revision, original.revision);
	assert.equal(board.rows.length, original.project.length);
	assert.equal(board.counts.total, original.project.length);
	assert.equal(board.previous, null);
	assert.equal(board.draft, null);
	const lookup = { action: "tasks.draft", input: { read: { ids: ["T02"] } } };
	assert.equal(await approve("tool_use", lookup), undefined);
	const leaf = manager.getLeafId();
	const selected = await hooks.tool.execute("lookup", lookup);
	assert.equal(board.rows[1]?.text, `${longTitle.slice(0, 60)}…`);
	assert.deepEqual(selected.details, {
		revision: original.revision, counts: board.counts, rows: [original.project[1]],
		history: mobile.checklist.phoneSnapshot().history.filter(entry => entry.id === "T02"),
	});
	assert.ok(hooks.tool.description.includes("tasks.draft {read:{ids:[...]}}"));
	assert.match(hooks.tool.description, /TOP-LEVEL `revision` and `previous`/);
	assert.match(hooks.tool.description, /never use `draft\.revision` or `draft\.previous`/);
	for (const invalid of [{ read: { ids: [] } }, { read: { ids: ["bad"] } }, { read: { ids: ["T01"], full: true } }, { ...lookup.input, ...input }]) {
		await assert.rejects(async () => hooks.tool.execute("invalid", { action: lookup.action, input: invalid }), /Invalid arguments for tasks.draft/);
	}
	await assert.rejects(async () => hooks.tool.execute("missing", { action: lookup.action, input: { read: { ids: ["T01", "T99"] } } }), /未找到任务 T99/);
	assert.equal(manager.getLeafId(), leaf);
	assert.equal(mobile.checklist.phoneSnapshot().plan, undefined);
	const saved = await draft.execute(input) as { previous: string };
	const reread = await draft.execute({ read: true }) as { revision: string; previous: string | null; draft: { revision: string; previous: string | null } };
	assert.equal(reread.previous, saved.previous);
	assert.equal(reread.draft.revision, original.revision);
	assert.equal(reread.draft.previous, null);
	await assert.rejects(
		async () => draft.execute({ revision: reread.draft.revision, previous: reread.draft.previous, requirements: input.requirements }),
		/previous 已变更，请重新读取.*顶层 revision 与 previous.*不要用 draft\.revision \/ draft\.previous/,
	);
	const review = mobile.reviewPlan();
	const frame = frames.at(-1)!;
	assert.equal(frame.title, "执行计划");
	assert.deepEqual(frame.execution, { draftId: saved.previous, model: "fixture/local", thinkingLevel: session.thinkingLevel });
	await mobile.reviewPlan();
	assert.equal(mobile.ui.pendingCount, 1);
	assert.ok(mobile.ui.answer(String(frame.id), undefined, "ui-select-answer"));
	await review;
	assert.equal(mobile.collaboration.active, true);
	assert.throws(() => draft.execute(input), /重新读取/);
	assert.deepEqual(mobile.checklist.snapshot(), original);
	assert.deepEqual((await draft.execute({ read: true }) as { draft: unknown }).draft, input);
	await mobile.togglePlanMode();
	await mobile.togglePlanMode();
	await draft.execute(lookup.input);
	assert.equal(mobile.checklist.plan?.id, saved.previous);
	assert.throws(() => draft.execute({ ...input, previous: saved.previous }), /重新读取/);
	await draft.execute({ read: true });
	await draft.execute({ ...input, previous: saved.previous });
	assert.equal(session.sessionManager.getBranch().filter(e => e.type === "custom" && e.customType === "mobile-plan-draft").length, 2);
	assert.deepEqual(mobile.checklist.snapshot(), original);
	const reminders: string[] = [];
	session.sendCustomMessage = async (message, options) => {
		assert.equal(options?.triggerTurn, true);
		reminders.push(String(message.content));
	};
	const realPrompt = session.prompt.bind(session);
	const feedback: string[] = [];
	session.prompt = async text => { feedback.push(text); };
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	assert.ok(mobile.checklist.phoneSnapshot().plan);
	const skip = mobile.reviewPlan();
	const dialog = frames.at(-1)!;
	assert.deepEqual(dialog.options, ["仅批准", "批准并执行", "压缩上下文并执行", "跳过并提出意见"]);
	assert.ok(mobile.ui.answer(String(dialog.id), "跳过并提出意见", "ui-select-answer"));
	await new Promise(resolve => setImmediate(resolve));
	assert.ok(mobile.ui.answer(String(frames.at(-1)!.id), "增加离线查询", "ui-editor-answer"));
	await skip;
	assert.equal(feedback.length, 1);
	assert.match(feedback[0], /修改原任务表草稿，再提交审阅，不要执行：\n增加离线查询$/);
	assert.equal(mobile.collaboration.active, true);
	assert.equal(planPushes.at(-1)!.active, true);
	assert.deepEqual(mobile.checklist.snapshot(), original);
	await mobile.reviewPlan();
	assert.equal(mobile.ui.pendingCount, 0);
	const base = mobile.checklist.plan!;
	assert.equal(mobile.checklist.phoneSnapshot().plan, undefined);
	const afterFeedback = new Checklist();
	afterFeedback.attach(session);
	assert.equal(afterFeedback.phoneSnapshot().plan, undefined);
	await draft.execute({ read: true });
	await assert.rejects(
		async () => draft.execute({ ...input, previous: base.id, requirements: [{ ...input.requirements[0], outcome: "离线可查" }] }),
		/预期结果太短|可核对/,
	);
	await draft.execute({ ...input, previous: base.id, requirements: [{ ...input.requirements[0], outcome: "断网时也能查到结果，看到上次保存的内容。离线修改会写进本地记录，联网后自动补上。怎么算对：断网和联网都能查到正确结果。" }] });
	assert.deepEqual(mobile.checklist.plan?.baseline, base.requirements);
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	const approval = mobile.reviewPlan();
	const pending = frames.at(-1)!;
	mobile.ui.replay();
	assert.equal(frames.at(-1)?.id, pending.id);
	const answer = { choice: "批准并执行", model: "fixture/work", thinkingLevel: "high" };
	assert.ok(mobile.ui.answer(String(pending.id), answer, "ui-select-answer"));
	assert.equal(mobile.ui.answer(String(pending.id), answer, "ui-select-answer"), false);
	await approval;
	assert.equal(mobile.collaboration.active, false);
	assert.equal(session.model?.id, "work");
	assert.equal(session.thinkingLevel, "high");
	// 执行模型只用于本次执行: 任务结束后恢复普通模型, 重复恢复不再动。
	assert.equal(await mobile.restoreNormalSelection(), true);
	assert.equal(session.model?.id, "local");
	assert.equal(session.thinkingLevel, "off");
	assert.equal(await mobile.restoreNormalSelection(), false);
	assert.equal(planPushes.at(-1)!.active, false);
	// 计划模型不可用: 报原因, 不许静默切换或假报成功; 死指针同时被清掉, 后续进入不受影响。
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	mobile.noteSelection("fixture/missing");
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false, "unavailable plan model must not switch");
	assert.ok(notifies.some(f => /unavailable/i.test(f.message)), "unavailable model is reported");
	mobile.noteSelection("fixture/work", "high"); // active=false → 记入 normal, 不影响后续流程
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true, "entry works again after the dead pointer is cleared");
	assert.equal(session.model?.id, "local");
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	const approved = mobile.checklist.phoneSnapshot();
	assert.equal(approved.mode, "on");
	assert.equal(approved.plan, undefined);
	const task = approved.project.find(row => row.parent === "T01")!;
	assert.equal(approved.run?.state, "running");
	assert.equal(approved.run?.scope, undefined);
	assert.equal(reminders.length, 1);
	assert.match(reminders[0], /任务模式 · 任务 · [A-Z]\d+/);
	assert.ok(approved.project.some(row => row.parent === "T01" && row.id === task.id));
	mobile.ui.replay();
	assert.equal(mobile.ui.pendingCount, 0);
	assert.equal(reminders.length, 1);
	const restored = new Checklist();
	restored.attach(session);
	assert.equal(restored.plan, undefined);
	assert.equal(restored.snapshot().run?.scope, undefined);
	assert.equal(restored.snapshot().run?.state, "paused");
	mobile.checklist.setTaskMode(session, false);
	await mobile.togglePlanMode();
	const read = await draft.execute({ read: true }) as { previous: string; revision: string };
	await draft.execute({ revision: read.revision, previous: read.previous, requirements: [{ ...input.requirements[0], id: "T02", steps: ["稍后处理"] }] });
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);
	const saveOnly = mobile.reviewPlan();
	assert.ok(mobile.ui.answer(String(frames.at(-1)!.id), "仅批准", "ui-select-answer"));
	await saveOnly;
	assert.equal(mobile.collaboration.active, false);
	assert.equal(planPushes.at(-1)!.active, false);
	const savedOnly = mobile.checklist.phoneSnapshot();
	assert.equal(savedOnly.mode, "off");
	assert.equal(savedOnly.run?.state, "paused");
	assert.equal(savedOnly.plan, undefined);
	assert.ok(savedOnly.project.some(row => row.parent === "T02" && row.text === "稍后处理"));
	assert.equal(reminders.length, 1);
	assert.deepEqual(session.getActiveToolNames(), before);
	for (const name of ["edit", "write"]) assert.equal(await approve(name, {}), undefined);
	assert.throws(() => draft.execute(input), /进入计划模式/);
	const verify = new Checklist();
	const report = verify.attach(session);
	assert.match(verify.prompt(), /逐项验收/);
	await report.execute({ ids: [task.id], status: "done", result: "步骤已完成" });
	const finish = { ids: ["T01"], status: "done" };
	await assert.rejects(async () => report.execute(finish), /缺少证据/);
	const failed = [{ passed: false, result: "没有返回结果", proof: "uploads/failed.png" }];
	await assert.rejects(async () => report.execute({ ...finish, checks: failed }), /验收未通过/);
	await report.execute({ ...finish, status: "blocked", checks: failed, result: "初次查询失败" });
	assert.equal(verify.snapshot().project.find(row => row.id === "T01")?.status, "blocked");
	await assert.rejects(verify.edit(session, verify.snapshot().revision, { list: "project", change: { kind: "status", id: "T01", status: "done" } }), /缺少证据/);
	const checks = [{ passed: true, result: "查询已返回结果", proof: "uploads/result.png" }];
	await report.execute({ ...finish, checks, result: "修复后查询成功" });
	const reload = new Checklist();
	reload.attach(session);
	const delivered = reload.phoneSnapshot().project.find(row => row.id === "T01")!;
	assert.equal(delivered.status, "done");
	assert.deepEqual(delivered.checks, checks);
	assert.deepEqual(delivered.acceptance, ["返回结果"]);
	console.log("PASS approved requirement blocks missing or failed acceptance, persists verified evidence");
	await mobile.togglePlanMode();
	const reopened = taskDraftAction(session, reload, mobile.collaboration);
	const details = await reopened.execute({ read: { ids: ["T01", task.id] } }) as ReturnType<Checklist["planDetail"]>;
	assert.deepEqual(details.rows, reload.snapshot().project.filter(row => row.id === "T01" || row.id === task.id));
	assert.equal(details.rows[0]?.result, "修复后查询成功");
	assert.ok(details.history.some(event => event.id === "T01" && event.summary.includes("初次查询失败")));
	assert.ok(details.history.every(event => event.id !== "T02"));
	console.log("PASS plan detail returns selected full rows, checks and prior results without enabling draft writes");
	const latest = await draft.execute({ read: true }) as { previous: string; revision: string };
	await draft.execute({ revision: latest.revision, previous: latest.previous, requirements: input.requirements });
	assert.ok(mobile.checklist.phoneSnapshot().plan);
	// 关闭审阅窗口(不做选择)不得推送 plan-state: 模式没变就不许动徽章。
	const pushesBefore = planPushes.length;
	const closeReview = mobile.reviewPlan();
	assert.ok(mobile.ui.answer(String(frames.at(-1)!.id), undefined, "ui-select-answer"));
	await closeReview;
	assert.equal(planPushes.length, pushesBefore);
	assert.equal(mobile.collaboration.active, true);
	// 计划模式手选模型记忆: 记 work/high, 退出恢复 local, 再进计划仍是 work/high。
	mobile.noteSelection("fixture/work", "high");
	assert.equal(mobile.collaboration.active, true);
	await mobile.togglePlanMode();
	assert.equal(session.model?.id, "local");
	await mobile.togglePlanMode();
	assert.equal(session.model?.id, "work");
	assert.equal(session.thinkingLevel, "high");
	await mobile.togglePlanMode();
	assert.equal(session.model?.id, "local");
	// 执行模型只用于本次执行: 执行记录在案后恢复普通模型, 重复恢复不再动。
	mobile.noteSelection("fixture/work");
	await mobile.togglePlanMode(); // 再进计划, 普通模型记为 work
	const executionReview = mobile.reviewPlan();
	assert.ok(mobile.ui.answer(String(frames.at(-1)!.id), { choice: "批准并执行", model: "fixture/local", thinkingLevel: "off" }, "ui-select-answer"));
	await executionReview;
	assert.equal(session.model?.id, "local");
	assert.equal(await mobile.restoreNormalSelection(), true);
	assert.equal(session.model?.id, "local");
	assert.equal(await mobile.restoreNormalSelection(), false);
	mobile.checklist.setTaskMode(session, true);
	assert.equal(mobile.checklist.phoneSnapshot().plan, undefined);
	const stale = new Checklist();
	stale.attach(session);
	assert.equal(stale.phoneSnapshot().plan, undefined);
	await mobile.reviewPlan();
	assert.equal(mobile.ui.pendingCount, 0);
	console.log("PASS mode-off review, approval, execution, feedback and stale proposal filtering after reopen");
	// 压缩上下文并执行: 小/大会话下 compact 用普通模型, 失败保留已批准任务并落待定记录,
	// 重开审阅可「直接执行」切到执行模型并启动; 成功(含无需压缩)则直接切执行模型启动。
	mobile.checklist.setTaskMode(session, false); // 停掉上一轮执行, 避免干扰本轮断言
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	// 把会话撑过 keepRecentTokens(默认 20000), 让 compact 真正发起摘要请求,
	// 而摘要模型指向 127.0.0.1:1(死) → 必走失败路径。
	for (let i = 0; i < 4000; i++) {
		session.sessionManager.appendMessage({ role: "user", content: `填充消息 ${i} 用于撑大上下文窗口以触发压缩`, timestamp: Date.now() });
	}
	const crRead = await draft.execute({ read: true }) as { previous: string; revision: string };
	const crDetail = "点开会话就能看到压缩是否发生。选压缩并执行后, 任务被批准、先压缩再启动。怎么算对: 压缩失败时任务保留可重试, 成功时直接切执行模型并开始催促。";
	await draft.execute({ revision: crRead.revision, previous: crRead.previous, requirements: [{ id: "T02", goal: "压缩执行", outcome: crDetail, steps: ["压缩上下文"], acceptance: ["任务开始执行"] }] });
	assert.ok(mobile.checklist.phoneSnapshot().plan);
	const crReview = mobile.reviewPlan();
	const crDialog = frames.at(-1)!;
	assert.deepEqual(crDialog.options, ["仅批准", "批准并执行", "压缩上下文并执行", "跳过并提出意见"]);
	assert.ok(mobile.ui.answer(String(crDialog.id), { choice: "压缩上下文并执行", model: "fixture/work", thinkingLevel: "high" }, "ui-select-answer"));
	await crReview;
	assert.equal(mobile.collaboration.active, false, "compress-exit leaves plan mode");
	assert.equal(mobile.checklist.phoneSnapshot().plan, undefined, "the draft is approved and consumed");
	const crPending = mobile.checklist.phoneSnapshot();
	// compact 用普通模型(local, 指向 127.0.0.1:1 必失败) → 失败路径: 保留任务, 未启动, 落待定。
	if (crPending.run?.state !== "running") {
		assert.equal(session.model?.id, "local", "failure keeps the normal model");
		assert.ok(notifies.some(f => /压缩失败/.test(f.message)), "compress failure is reported");
		const crRetry = mobile.reviewPlan();
		const crSel = frames.at(-1)!;
		assert.deepEqual(crSel.options, ["重试压缩", "直接执行", "继续等待"]);
		assert.ok(mobile.ui.answer(String(crSel.id), "直接执行", "ui-select-answer"));
		await crRetry;
		assert.equal(session.model?.id, "work", "direct execution switches to the execution model");
		assert.equal(session.thinkingLevel, "high");
		assert.equal(mobile.checklist.phoneSnapshot().run?.state, "running", "direct execution starts the run");
	} else {
		// 会话小到无需压缩: 直接切执行模型并启动。
		assert.equal(session.model?.id, "work");
		assert.equal(session.thinkingLevel, "high");
		assert.equal(crPending.run?.state, "running");
		assert.ok(notifies.some(f => /无需压缩/.test(f.message)), "no-op compaction is reported");
	}
	console.log("PASS compress-and-execute: failure keeps the approved task, direct execution starts it");
	// 重启恢复: 有待定执行时, 重开只提醒并发帧, 不盲目重试或自动启动。
	if (mobile.checklist.run?.status?.state === "running") mobile.checklist.setTaskMode(session, false);
	session.sessionManager.appendCustomEntry("mobile-pending-execution", {
		id: "restart-test", execution: { model: "fixture/work", thinkingLevel: "high" }, status: "pending", reason: "压缩被中断",
	});
	const pendingBefore = pendingFrames.length;
	const modelBeforeAttach = session.model?.id;
	await mobile.attach(session, new Handoff());
	assert.equal(pendingFrames.length, pendingBefore + 1, "attach surfaces the pending execution once");
	assert.equal(pendingFrames.at(-1)?.pending, true);
	assert.ok(notifies.some(f => /未开始/.test(f.message)), "attach reminds that the approved run has not started");
	assert.equal(mobile.checklist.run?.status?.state, "paused", "attach does not auto-start the pending run");
	assert.equal(session.model?.id, modelBeforeAttach, "attach does not switch the model on its own");
	// 消费后不再提醒: 直接执行清掉待定记录。
	const crRetry2 = mobile.reviewPlan();
	assert.ok(mobile.ui.answer(String(frames.at(-1)!.id), "直接执行", "ui-select-answer"));
	await crRetry2;
	assert.equal(pendingFrames.at(-1)?.pending, false, "direct execution clears the pending record");
	assert.equal(mobile.checklist.run?.status?.state, "running");
	console.log("PASS pending execution survives restart, reminds without auto-starting, clears on direct execution");
	mobile.checklist.setTaskMode(session, false);
	{
	const normal = session.modelRuntime.getModel("summary", "normal");
	assert.ok(normal);
	await session.setModel(normal);
	mobile.noteSelection("summary/normal", "off");
	await mobile.togglePlanMode();
	assert.equal(session.model?.id, "work");
	const latest = await draft.execute({ read: true }) as { previous: string; revision: string };
	await draft.execute({ revision: latest.revision, previous: latest.previous, requirements: [{ goal: "摘要顺序", outcome: crDetail, steps: ["验证请求"], acceptance: ["模型对应"] }] });
	const reviewSuccess = mobile.reviewPlan();
	const id = String(frames.at(-1)!.id);
	const value = { choice: "压缩上下文并执行", model: "summary/execute", thinkingLevel: "high" };
	const reached = new Promise<void>(resolve => { onSummary = resolve; });
	assert.ok(mobile.ui.answer(id, value, "ui-select-answer"));
	await reached;
	assert.equal(mobile.pendingExecution, true);
	assert.equal(mobile.collaboration.active, false);
	assert.notEqual(mobile.checklist.phoneSnapshot().run?.state, "running");
	assert.equal(session.model?.id, "normal");
	const approvedCount = mobile.checklist.snapshot().project.length;
	session.abortCompaction();
	await reviewSuccess;
	assert.equal(mobile.pendingExecution, true);
	assert.notEqual(mobile.checklist.phoneSnapshot().run?.state, "running");
	assert.deepEqual(calls, ["normal"]);
	onSummary = undefined;
	await mobile.attach(session, new Handoff());
	assert.equal(mobile.pendingExecution, true);
	assert.deepEqual(calls, ["normal"]);
	const retry = mobile.reviewPlan();
	assert.ok(mobile.ui.answer(String(frames.at(-1)!.id), "重试压缩", "ui-select-answer"));
	await retry;
	assert.equal(mobile.checklist.snapshot().project.length, approvedCount);
	assert.deepEqual(calls, ["normal", "normal"], JSON.stringify(notifies.slice(-2)));
	console.log("PASS stop during summary, reattach without replay, manual retry without duplicate tasks");
	assert.equal(mobile.pendingExecution, false);
	assert.equal(session.model?.id, "execute");
	assert.equal(mobile.checklist.phoneSnapshot().run?.state, "running");
	await realPrompt("验证执行模型");
	assert.deepEqual(calls, ["normal", "normal", "execute"], JSON.stringify(session.messages.at(-1)).slice(0,600));
	console.log("PASS planning work -> normal summary -> execute request", calls);
	}
	await mobile.shutdown(true);
	session.dispose();
	console.log("PASS Mobile plan tools, normal permissions, draft isolation and stale write rejection");
} finally {
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
