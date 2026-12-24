// Task-mode nudges: who gets asked to continue, how often, and when the loop stops on its own.
// The stub session keeps this independent of the guardian suite's exact call ordering.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TaskRun } from "../server/tasks/task-run.mts";
import { layerPaths, writeLayer } from "../server/prompts/prompt-layers.mts";

type Row = { parent?: string; acceptance?: string[]; id: string; group: string; text: string; status: "pending" | "active" | "blocked" | "done"; result?: string };

function harness(initial: Row[], { enabled = true, blocked, cwd }: { enabled?: boolean; blocked?: () => string | undefined; cwd?: string } = {}) {
	const entries: { customType: string; data: unknown }[] = [];
	const notes: string[] = [];
	const session = {
		cwd,
		messages: [{ role: "user", content: "go" }] as unknown[],
		isIdle: true,
		pendingMessageCount: 0,
		isCompacting: false,
		appendCustomEntry: (customType: string, data: unknown) => entries.push({ customType, data }),
		sendCustomMessage: async (message: { content: string }) => {
			notes.push(message.content);
			// A new turn replaces the last message, exactly like a real prompt round.
			session.messages = [message];
		},
		abort: async () => undefined,
	};
	let project = initial.map((row) => ({ ...row }));
	const run = new TaskRun(
		session as never,
		undefined,
		() => ({ revision: "r", project, steps: [] }) as never,
		() => undefined,
		() => blocked?.(),
		() => enabled,
	);
	return {
		run,
		notes,
		entries,
		current: () => (run as unknown as { current?: { state?: string; scope?: string[] } }).current,
		status: () => (entries.at(-1)?.data ?? {}) as { state?: string; reason?: string },
		setRows(next: Row[]) {
			project = next.map((row) => ({ ...row }));
		},
		/** A checklist update only counts as a standing instruction after a user turn. */
		arm() {
			run.userInput();
			run.stepsUpdated();
		},
		/** Let the deferred continuation run, then report the reminder count. */
		settle: async () => {
			run.observeStop("stop");
			run.settled();
			await new Promise((resolve) => setTimeout(resolve, 40));
		},
	};
}

// 1. Each nudge names a row that can actually be worked on, and a finished scope stops for good.
{
	const h = harness([
		{ id: "A1", group: "T · Test", text: "first", status: "pending" },
		{ id: "A2", group: "T · Test", text: "second", status: "pending" },
	]);
	h.arm();
	assert.equal(h.current()?.state, "running", "the run started");
	await h.settle();
	assert.match(h.notes.at(-1)!, /任务 · A1\b/, "the same scope is asked again only while it is unchanged");
	h.setRows([{ id: "A1", group: "T · Test", text: "first", status: "done", result: "done" }]);
	await h.settle();
	assert.equal(h.status().state, "finished", "nothing left to do finishes the run");
	const notesAfter = h.notes.length;
	await h.settle();
	assert.equal(h.notes.length, notesAfter, "a finished run never asks again");
}

// 2. No progress pauses the loop instead of nudging forever, and the pause names the round count.
{
	const h = harness([{ id: "B1", group: "T · Test", text: "stuck", status: "pending" }]);
	h.arm();
	const start = h.notes.length;
	await h.settle();
	await h.settle();
	await h.settle();
	assert.equal(h.status().state, "paused");
	assert.match(h.status().reason ?? "", /连续三/);
	const asked = h.notes.length;
	await h.settle();
	assert.equal(h.notes.length, asked, "a paused run stays silent");
	assert.ok(asked - start <= 3, "at most one nudge per round");
}

// 3. A scope with nothing runnable never starts a turn, so it cannot spin.
{
	const h = harness([
		{ id: "C1", group: "T · Test", text: "done", status: "done" },
		{ id: "C2", group: "T · Test", text: "needs approval", status: "blocked" },
	]);
	h.arm();
	await h.settle();
	assert.equal(h.notes.length, 0, "nothing runnable means no model call");
	assert.equal(h.status().state, undefined, "and no run record is opened");
}

// 4. A remainder that blocks only after work started pauses with a reason instead of pretending to work.
{
	const h = harness([
		{ id: "E1", group: "T · Test", text: "running", status: "pending" },
		{ id: "E2", group: "T · Test", text: "needs approval", status: "blocked" },
	]);
	h.arm();
	await h.settle();
	h.setRows([
		{ id: "E1", group: "T · Test", text: "running", status: "blocked" },
		{ id: "E2", group: "T · Test", text: "needs approval", status: "blocked" },
	]);
	await h.settle();
	assert.equal(h.status().state, "paused");
	assert.match(h.status().reason ?? "", /阻塞|授权/);
}

// 5. A user turn (an answer or a new message) takes over: the old goal pauses, and it only resumes
//    when task mode is on and the checklist says there is work.
{
	const h = harness([{ id: "F1", group: "T · Test", text: "running", status: "pending" }]);
	h.arm();
	await h.settle();
	h.run.userInput();
	assert.equal(h.status().state, "paused");
	assert.match(h.status().reason ?? "", /收到新消息/);
	const pausedNotes = h.notes.length;
	await h.settle();
	assert.equal(h.notes.length, pausedNotes, "a paused goal does not keep asking");
	h.arm();
	await h.settle();
	assert.equal(h.status().state, "running", "a checked item under task mode resumes");
	assert.ok(h.notes.length > pausedNotes);
}

// 6. With task mode off, an answer does not restart the work.
{
	const h = harness([{ id: "G1", group: "T · Test", text: "running", status: "pending" }], { enabled: false });
	h.arm();
	await h.settle();
	h.run.userInput();
	assert.equal(h.notes.length, 0, "no reminders while task mode is off");
	assert.equal(h.status().state, undefined);
}

// 7. Task mode off means no reminders at all.
{
	const h = harness([{ id: "D1", group: "T · Test", text: "waiting", status: "pending" }], { enabled: false });
	h.arm();
	await h.settle();
	assert.equal(h.notes.length, 0, "task mode off never asks for another turn");
}

// Completing the last approved step must lead to acceptance, not a finished run.
{
	const goal: Row = { id: "T01", group: "测试", text: "查询", acceptance: ["返回结果"], status: "pending" };
	const step: Row = { id: "T02", group: "测试", text: "实现", parent: goal.id, status: "pending" };
	const h = harness([goal, step]);
	h.run.start();
	assert.match(h.notes.at(-1)!, /T02/);
	step.status = "done";
	h.setRows([goal, step]);
	await h.settle();
	assert.equal(h.status().state, "running");
	assert.match(h.notes.at(-1)!, /T01/);
	h.setRows([{ ...goal, status: "blocked" }, step]);
	await h.settle();
	assert.equal(h.status().state, "paused");
}

// The nudge text comes from the prompt layers: an edit applies to the next round, a disable keeps the default.
{
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-nudge-"));
	const agent = path.join(dir, "agent");
	fs.mkdirSync(agent, { recursive: true });
	process.env.PI_CODING_AGENT_DIR = agent;
	const scoped = harness([{ id: "U1", group: "g", text: "do it", status: "pending" }], { cwd: dir });
	writeLayer(layerPaths(dir, agent).project, "nudge-continue", { mode: "replace", text: "改过的催促：下一项 {{target}}" });
	scoped.run.start();
	await new Promise((resolve) => setImmediate(resolve));
	assert.match(scoped.notes.at(-1) ?? "", /改过的催促：下一项 U1/, "the nudge uses the edited text");
	writeLayer(layerPaths(dir, agent).project, "nudge-continue", { mode: "disable", text: "" });
	// A fresh run reads the layers again; the disabled template falls back to its default text.
	const afterDisable = harness([{ id: "U1", group: "g", text: "do it", status: "pending" }], { cwd: dir });
	afterDisable.run.start();
	await new Promise((resolve) => setImmediate(resolve));
	assert.match(afterDisable.notes.at(-1) ?? "", /请从已记录的结果继续/, "disabling the text keeps the default nudge instead of stopping the loop");
	fs.rmSync(dir, { recursive: true, force: true });
}

console.log("PASS task-mode nudges: runnable target, one per round, bounded stall, silent when done or off");
