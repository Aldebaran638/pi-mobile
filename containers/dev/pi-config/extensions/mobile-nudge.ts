// Mobile task-nudge extension for the dev container's Pi. When a task run is active and the
// agent settles without making progress, it sends a nudge that triggers another turn. The run
// state and stall counter live in the container's own workspace volume, so the container's task
// run never cross-writes with the host's.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const RUN_FILE = "/workspace/.pi-mobile/task-run.json";
const STATE_FILE = "/workspace/.pi-mobile/task-run-state.json";
const TASK_BOARD_FILE = "/workspace/.pi-mobile/task-board.json";
const STALL_LIMIT = 3;

type RunState = { state: "running" | "paused" | "cancelled" | "finished" };
type NudgeState = { signature: string; stalled: number };
type TaskItem = { id: string; text: string; status: string };
type TaskBoard = { items: TaskItem[] };

function readJson<T>(file: string): T | undefined {
	try {
		if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as T;
	} catch {
		// A corrupt file must not break the session.
	}
	return undefined;
}

function writeJson(file: string, value: unknown): void {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

/** A progress signature: which items are done and which were just unblocked. Toggling text or
 * merely calling the tool cannot buy a new turn. */
function signature(board: TaskBoard): string {
	const done = board.items.filter((i) => i.status === "done").map((i) => i.id).sort();
	const active = board.items.filter((i) => i.status === "active").map((i) => i.id).sort();
	return JSON.stringify({ done, active });
}

function nudgeText(target: string): string {
	return `任务模式 · 任务 · ${target}。请从已记录的结果继续，不重复已完成的操作。先核实中断的命令，不确定就标为阻塞。按依赖选择可执行项，记录结果和下一步，不代替用户授权。`;
}

function replanText(target: string): string {
	return `任务模式 · 任务 · ${target}。最近几轮没有新增完成项，先自查而不是重复同一操作：哪一步被卡住、能否拆小、能否标为阻塞并转做独立项。记录结果和下一步；确实无法推进就说明原因。`;
}

export default function (pi: ExtensionAPI) {
	pi.on("agent_settled", (event) => {
		// An aborted run is the user stopping; never nudge over an explicit stop.
		if (event.aborted) return;
		const run = readJson<RunState>(RUN_FILE);
		if (!run || run.state !== "running") return;
		const board = readJson<TaskBoard>(TASK_BOARD_FILE);
		if (!board || !Array.isArray(board.items)) return;
		const target =
			board.items.find((i) => i.status === "active")?.id ?? board.items.find((i) => i.status !== "done")?.id;
		if (!target) return;
		const prev = readJson<NudgeState>(STATE_FILE) ?? { signature: "", stalled: 0 };
		const sig = signature(board);
		if (sig !== prev.signature) {
			// New progress: record it and reset the stall counter.
			writeJson(STATE_FILE, { signature: sig, stalled: 0 });
			return;
		}
		const stalled = prev.stalled + 1;
		if (stalled < STALL_LIMIT) {
			writeJson(STATE_FILE, { signature: sig, stalled });
			return;
		}
		// Stalled at the limit: send a nudge and reset. Every other stall gets a replan nudge.
		const content = stalled % 2 === 0 ? replanText(target) : nudgeText(target);
		writeJson(STATE_FILE, { signature: sig, stalled: 0 });
		pi.sendMessage({ customType: "mobile-reminder", content, display: true }, { triggerTurn: true });
	});
}
