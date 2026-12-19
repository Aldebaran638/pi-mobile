// Real session files and branch projection, without a provider request or a running Mobile backend.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { taskDraftAction } from "../server/plan-draft.mts";
import { Checklist } from "../server/checklist.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-checklist-"));
const agentDir = path.join(root, "agent");
const sessions = path.join(root, "sessions");
fs.mkdirSync(agentDir);
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
async function open(manager: SessionManager) {
	const { session } = await createAgentSession({ cwd: root, agentDir, sessionManager: manager });
	const checklist = new Checklist();
	const update = checklist.attach(session);
	return { session, checklist, update };
}
try {
	const manager = SessionManager.create(root, sessions);
	const first = manager.appendMessage({ role: "user", content: "start", timestamp: Date.now() });
	const original = await open(manager);
	const file = original.session.sessionFile!;
	await original.update.execute({ items: [{ text: "verify", status: "active" }] });
	const notice = manager.getBranch().findLast(entry => entry.type === "custom_message" && entry.customType === "mobile-checklist");
	assert.ok(notice?.type === "custom_message");
	assert.equal(notice.content, "任务表已更新，新增 1 项。");
	original.checklist.importProject(original.session, "## T · tasks\n- [ ] T01 original");
	const main = original.checklist.snapshot();
	manager.appendCompaction("conversation summarized", null, 4096);
	const compacted = manager.getLeafId()!;
	original.session.dispose();
	const resumed = await open(SessionManager.open(file));
	assert.deepEqual(resumed.checklist.snapshot(), main);
	resumed.session.dispose();
	const fork = SessionManager.open(file);
	fork.branch(first);
	fork.appendMessage({ role: "user", content: "fork", timestamp: Date.now() });
	const other = await open(fork);
	assert.equal(other.checklist.snapshot().project.length, 0);
	assert.equal(other.checklist.snapshot().steps.length, 0);
	other.checklist.importProject(other.session, "## T · tasks\n- [ ] T01 independent");
	other.checklist.prompt();
	const edit = (change: Record<string, unknown>) => other.update.execute({ list: "project", change });
	await edit({ kind: "rename", id: "T01", text: "forked" });
	await edit({ kind: "split", id: "T01", parts: ["one", "two"] });
	await edit({ kind: "add", text: "new", group: "T · tasks" });
	const [goal, one, two] = other.checklist.snapshot().project;
	assert.equal(one.parent, goal.id);
	assert.equal(two.parent, goal.id);
	await edit({ kind: "dependencies", id: two.id, depends: [one.id] });
	await assert.rejects(edit({ kind: "dependencies", id: one.id, depends: [two.id] }), /循环依赖/);
	await assert.rejects(edit({ kind: "dependencies", id: one.id, depends: [goal.id] }), /循环依赖/);
	await assert.rejects(edit({ kind: "status", id: goal.id, status: "done" }), /未完成/);
	await assert.rejects(edit({ kind: "delete", id: one.id }), /依赖/);
	await edit({ kind: "move", direction: "down", id: one.id });
	await edit({ kind: "status", id: "T01", status: "blocked" });
	await edit({ kind: "delete", id: other.checklist.snapshot().project.at(-1)!.id });
	const branch = other.checklist.snapshot();
	assert.deepEqual(
		branch.project.map((row) => row.text),
		["forked", "two", "one"],
	);
	assert.equal(branch.project[0].status, "blocked");
	await assert.rejects(
		other.checklist.edit(other.session, main.revision, { list: "project", change: { kind: "delete", id: "T01" } }),
		/清单已变化/,
	);
	other.session.dispose();
	const reload = await open(SessionManager.open(file));
	assert.deepEqual(reload.checklist.snapshot(), branch);
	await assert.rejects(reload.checklist.edit(reload.session, branch.revision, { list: "project", change: { kind: "delete", id: "T01" } }), /子项/);
	for (const id of [two.id, one.id, goal.id]) {
		await reload.checklist.edit(reload.session, reload.checklist.snapshot().revision, { list: "project", change: { kind: "delete", id } });
	}
	reload.session.dispose();
	const afterDelete = await open(SessionManager.open(file));
	afterDelete.checklist.importProject(afterDelete.session, "## T · tasks\n- [ ] T01 independent\n- [ ] T02 another");
	assert.deepEqual(
		afterDelete.checklist.snapshot().project.map((item) => item.text),
		["another"],
	);
	afterDelete.session.dispose();
	const back = SessionManager.open(file);
	back.branch(compacted);
	back.appendMessage({ role: "user", content: "back to original", timestamp: Date.now() });
	const restored = await open(back);
	assert.deepEqual(restored.checklist.snapshot(), main);
	// Task mode is off by default, so a fresh checklist update must not start a run by itself.
	assert.equal(restored.checklist.snapshot().mode, "off");
	await restored.update.execute({ items: [{ text: "record only", status: "pending" }] });
	assert.equal(restored.checklist.snapshot().run, undefined);
	await assert.rejects(
		restored.checklist.edit(restored.session, restored.checklist.snapshot().revision, {
			list: "project", change: { kind: "start" },
		}),
		/请先打开任务模式/,
	);
	restored.checklist.setTaskMode(restored.session, true);
	assert.equal(restored.checklist.snapshot().mode, "on");
	assert.equal(restored.checklist.snapshot().run, undefined);
	restored.checklist.edit(restored.session, restored.checklist.snapshot().revision, {
		list: "project", change: { kind: "start" },
	});
	assert.equal(restored.checklist.snapshot().run?.state, "running");
	restored.checklist.setTaskMode(restored.session, false);
	assert.equal(restored.checklist.snapshot().run?.state, "paused");
	assert.match(restored.checklist.snapshot().run?.reason ?? "", /任务模式/);
	assert.match(restored.checklist.prompt(), /Task mode is off/);
	const disabled = restored.checklist.snapshot();
	restored.session.dispose();
	const reopened = await open(SessionManager.open(file));
	assert.equal(reopened.checklist.snapshot().mode, "off");
	assert.equal(reopened.checklist.snapshot().run?.state, "paused");
	assert.deepEqual(reopened.checklist.snapshot().project, disabled.project);
	assert.equal(disabled.project.length, 3);
	// A task book is a draft until the user approves it; approval creates its child tasks once.
	// Bulk archive keeps a batch of unrelated history out of the active tree, still blocking re-import.
	const batchParent = (await reopened.update.execute({ items: [{ text: "batch parent", status: "active" }] })).added[0];
	const archived = await reopened.update.execute({ items: [{ text: "keep", status: "done" }, { text: "batch child", status: "pending", parent: batchParent.id }] });
	assert.equal(archived.added.length, 2);
	assert.equal(archived.added[1].parent, batchParent.id);
	await assert.rejects(
		() => reopened.update.execute({ list: "project", change: { kind: "archive", ids: [batchParent.id] } }),
		/引用/,
	);
	const archivable = reopened.checklist.snapshot().project.map(row => row.id).filter(id => id !== "T01" && id !== batchParent.id && id !== archived.added[1].id);
	await reopened.update.execute({ list: "project", change: { kind: "archive", ids: archivable } });
	assert.deepEqual(reopened.checklist.snapshot().project.map(row => row.id).sort(), [batchParent.id, archived.added[1].id, "T01"].sort());
	reopened.checklist.importProject(reopened.session, "## A · x\n- [ ] A01 first");
	assert.equal(reopened.checklist.snapshot().project.some(row => row.id === archivable[0]), false);
	// Writing a task book was removed with the plan-review rework; the tool names the closed entry.
	await reopened.update.execute({ read: true });
	const closedBook = { requirement: "T01", title: "旧入口", purpose: "p", outcome: "o", current: "c",
		scope: [], outOfScope: [], risks: [], permissions: [],
		acceptance: [{ id: "A1", text: "x", check: "y", auto: "z" }], breakdown: [{ text: "t", acceptance: ["A1"] }] };
	await assert.rejects(reopened.update.execute(closedBook), /任务书入口已关闭/);
	assert.equal(reopened.checklist.phoneSnapshot().book, undefined);

	// Two readers share the same branch owner. Neither can replace a newer proposal or progress.
	const { session, checklist } = reopened;
	session.sessionManager.appendCustomEntry("collaboration-plan-state", { active: true });
	const left = taskDraftAction(session, checklist, { active: true });
	const right = taskDraftAction(session, checklist, { active: true });
	const initial = checklist.phoneSnapshot();
	const detail = "点开需求就能看到查询结果。输入一个编号会立刻返回对应内容，查不到时明确说明原因。怎么算对：能查到正确结果且不报错。";
	const proposed = { id: "T01", goal: "查询", outcome: detail, steps: ["读取"], acceptance: ["结果可见"] };
	const proposal = { revision: initial.revision, previous: null, requirements: [proposed] };
	await left.execute({ read: true });
	await right.execute({ read: true });
	await left.execute(proposal);
	const runningRow = checklist.phoneSnapshot().project.find(row => row.id === "T01")!;
	const v1 = checklist.phoneSnapshot().plan!;
	assert.equal(v1.version, 1);
	assert.throws(() => right.execute(proposal), /重新读取/);
	assert.deepEqual(checklist.phoneSnapshot().book, initial.book);
	assert.deepEqual(checklist.phoneSnapshot().project, initial.project);
	await right.execute({ read: true });
	const next = { ...proposal, previous: v1.id, requirements: [{ ...proposed, outcome: "点开需求立刻看到查询结果，不用等刷新。查不到编号时直接说明原因，页面不报错。怎么算对：一打开就能看到结果且内容正确。" }] };
	await checklist.edit(session, initial.revision, { list: "project", change: { kind: "status", id: runningRow.id, status: "active", result: "手机进度" } });
	assert.throws(() => right.execute(next), /重新读取/);
	const updated = checklist.phoneSnapshot();
	assert.equal(updated.plan, undefined);
	assert.equal(checklist.plan?.id, v1.id); // Retain the comparison baseline, not a clickable proposal.
	await right.execute({ read: true });
	await right.execute({ ...next, revision: updated.revision });
	const v2 = checklist.phoneSnapshot();
	assert.equal(v2.plan?.version, 2);
	assert.deepEqual(v2.plan?.baseline, proposal.requirements);
	assert.deepEqual(v2.project, updated.project);
	assert.deepEqual(v2.run, updated.run);
	assert.deepEqual(v2.book, updated.book);
	assert.throws(() => left.execute(next), /重新读取/);
	const reconnect = await open(SessionManager.open(file));
	assert.deepEqual(reconnect.checklist.phoneSnapshot().plan, v2.plan);
	assert.deepEqual(reconnect.checklist.snapshot().project, updated.project);
	assert.equal(reconnect.checklist.snapshot().revision, updated.revision);
	assert.deepEqual(reconnect.checklist.phoneSnapshot().book, updated.book);
	reconnect.session.dispose();
	console.log("PASS draft versions, stale readers, approved history and progress after reopen");
	// Evidence and acceptance are part of the record, not a separate document.
	await reopened.update.execute({ read: true });
	const spare = (await reopened.update.execute({ items: [{ text: "spare", status: "active" }] })).added[0];
	await reopened.update.execute({ id: spare.id, status: "done", result: "已核对", proof: "uploads/B99151-inbox.png" });
	const proved = reopened.checklist.phoneSnapshot().project.find(row => row.id === spare.id)!;
	assert.equal(proved.proof, "uploads/B99151-inbox.png");
	assert.doesNotMatch(reopened.checklist.prompt(), /Latest task book/);
	// A draft can depend on another new requirement by a local key; approval turns it into real task IDs.
	const depDraft = taskDraftAction(reopened.session, reopened.checklist, { active: true });
	const depRead = await depDraft.execute({ read: true }) as { revision: string; previous: string | null };
	const depDetail = "点开需求就能看到结果。输入编号会立刻返回对应内容，查不到时明确说明原因。怎么算对：能查到正确结果且不报错。";
	const depBranch = (requirements: unknown[]) => ({ revision: depRead.revision, previous: depRead.previous, requirements });
	await assert.rejects(async () => depDraft.execute(depBranch([
		{ key: "a", goal: "前置", outcome: depDetail, steps: ["准备"], acceptance: ["可见"], depends: ["missing"] },
	])), /不存在/);
	await assert.rejects(async () => depDraft.execute(depBranch([
		{ key: "a", goal: "甲", outcome: depDetail, steps: ["甲步"], acceptance: ["甲成"], depends: ["b"] },
		{ key: "b", goal: "乙", outcome: depDetail, steps: ["乙步"], acceptance: ["乙成"], depends: ["a"] },
	])), /循环/);
	await depDraft.execute(depBranch([
		{ key: "first", goal: "前置任务", outcome: depDetail, steps: ["做前置"], acceptance: ["前置完成"] },
		{ key: "second", goal: "后续任务", outcome: depDetail, steps: ["做后续"], acceptance: ["后续完成"], depends: ["first"] },
		{ id: "T01", goal: "查询", outcome: depDetail, steps: ["读取"], acceptance: ["结果可见"], depends: ["second"] },
	]));
	assert.deepEqual(reopened.checklist.phoneSnapshot().plan?.requirements[1].depends, ["first"]);
	reopened.checklist.approveDraft(reopened.session, reopened.checklist.plan!, "仅批准");
	const depRows = reopened.checklist.snapshot().project;
	const depFirst = depRows.find(row => row.text === "前置任务")!;
	const depSecond = depRows.find(row => row.text === "后续任务")!;
	assert.match(depFirst.id, /^U[0-9]{6}$/);
	assert.deepEqual(depSecond.depends, [depFirst.id]);
	assert.deepEqual(depRows.find(row => row.id === "T01")?.depends, [depSecond.id]);
	assert.ok(depRows.some(row => row.parent === depSecond.id && row.text === "做后续"));
	reopened.session.dispose();
	const reloaded = await open(SessionManager.open(file));
	assert.equal(reloaded.checklist.phoneSnapshot().project.find(row => row.id === spare.id)?.proof, "uploads/B99151-inbox.png");
	assert.equal(reloaded.checklist.phoneSnapshot().book, undefined);
	assert.deepEqual(reloaded.checklist.snapshot().project.find(row => row.text === "后续任务")?.depends, [depFirst.id]);
	reloaded.session.dispose();
	console.log("PASS persisted task board across compaction, branch switch, reload and incremental AI editing");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
