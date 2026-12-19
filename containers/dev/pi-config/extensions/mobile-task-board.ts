// Mobile task-board extension for the dev container's Pi. Reads a requirement tree from a
// file in the container's own workspace volume, injects it into the system prompt, and
// registers a task_board tool so the model can read and update it. The file lives in the
// container's volume, so the container's task board never cross-writes with the host's.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const TASK_BOARD_FILE = "/workspace/.pi-mobile/task-board.json";

interface TaskItem {
	id: string;
	text: string;
	status: "pending" | "active" | "done" | "blocked";
}
interface TaskBoard {
	items: TaskItem[];
}

function readBoard(): TaskBoard {
	try {
		if (existsSync(TASK_BOARD_FILE)) {
			const parsed = JSON.parse(readFileSync(TASK_BOARD_FILE, "utf8")) as TaskBoard;
			if (Array.isArray(parsed.items)) return parsed;
		}
	} catch {
		// A corrupt board must not break the session; start empty.
	}
	return { items: [] };
}

function writeBoard(board: TaskBoard): void {
	mkdirSync(dirname(TASK_BOARD_FILE), { recursive: true });
	writeFileSync(TASK_BOARD_FILE, JSON.stringify(board, null, 2) + "\n", "utf8");
}

function render(board: TaskBoard): string {
	const markers: Record<TaskItem["status"], string> = { pending: "待办", active: "进行中", done: "完成", blocked: "阻塞" };
	if (!board.items.length) return "（容器任务表为空）";
	return board.items
		.map((item) => `${item.id} [${markers[item.status]}] ${item.text}`)
		.join("\n");
}

export default function (pi: ExtensionAPI) {
	// Inject the container's task board into the system prompt every turn.
	pi.on("before_agent_start", (event) => {
		const board = readBoard();
		const section = `\n\n<container_task_board>\n${render(board)}\n</container_task_board>`;
		return { systemPrompt: event.systemPrompt + section };
	});

	// The model reads or updates the container's task board through this tool.
	pi.registerTool({
		name: "task_board",
		description:
			"Read or update the dev container's task board. Read it to see the current requirements; " +
			"pass items to add, update, or mark done. The board is stored in the container's own workspace volume.",
		parameters: {
			type: "object",
			properties: {
				mode: { type: "string", enum: ["read", "set"] },
				items: {
					type: "array",
					items: {
						type: "object",
						properties: {
							id: { type: "string" },
							text: { type: "string" },
							status: { type: "string", enum: ["pending", "active", "done", "blocked"] },
						},
						required: ["id", "text", "status"],
					},
				},
			},
			required: ["mode"],
		},
		execute: async (_id, params: { mode: "read" | "set"; items?: TaskItem[] }) => {
			if (params.mode === "read") {
				return { content: [{ type: "text", text: render(readBoard()) }] };
			}
			const board: TaskBoard = { items: Array.isArray(params.items) ? params.items : [] };
			writeBoard(board);
			return { content: [{ type: "text", text: `已更新容器任务表（${board.items.length} 项）：\n${render(board)}` }] };
		},
	});
}
