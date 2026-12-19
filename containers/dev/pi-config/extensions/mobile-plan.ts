// Mobile plan extension for the dev container's Pi. Registers a plan tool so the model can
// propose a plan. When the model calls it, the plan is shown to the user (via the phone) and
// only written to the task board if the user approves. Rejected plans are not written.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const TASK_BOARD_FILE = "/workspace/.pi-mobile/task-board.json";

interface TaskItem {
	id: string;
	text: string;
	status: "pending" | "active" | "done" | "blocked";
}

function readBoard(): TaskItem[] {
	try {
		if (existsSync(TASK_BOARD_FILE)) {
			const parsed = JSON.parse(readFileSync(TASK_BOARD_FILE, "utf8"));
			if (Array.isArray(parsed.items)) return parsed.items;
		}
	} catch {
		// A corrupt board must not break the session; start empty.
	}
	return [];
}

function writeBoard(items: TaskItem[]): void {
	mkdirSync(dirname(TASK_BOARD_FILE), { recursive: true });
	writeFileSync(TASK_BOARD_FILE, JSON.stringify({ items }, null, 2) + "\n", "utf8");
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "plan",
		description:
			"Propose a plan to the user. The plan is shown to the user on their phone; it is only " +
			"written to the task board if they approve it. Use this when you have a multi-step plan " +
			"that the user should review before you start executing.",
		parameters: {
			type: "object",
			properties: {
				items: {
					type: "array",
					description: "The plan items to propose.",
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
			required: ["items"],
		},
		execute: async (_id, params: { items: TaskItem[] }, _signal, _onUpdate, ctx: ExtensionContext) => {
			const items = Array.isArray(params.items) ? params.items : [];
			const summary = items.map((i) => `${i.id} [${i.status}] ${i.text}`).join("\n");
			const approved = await ctx.ui.confirm("批准计划", `计划内容：\n${summary}`, { timeout: undefined });
			if (!approved) {
				return { content: [{ type: "text", text: "用户拒绝了计划，未写入任务表。" }] };
			}
			writeBoard(items);
			return { content: [{ type: "text", text: `计划已批准并写入任务表（${items.length} 项）：\n${summary}` }] };
		},
	});
}
