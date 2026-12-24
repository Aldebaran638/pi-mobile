// One catalog of everything that shapes a request: Pi, the project, Mobile's own text, modes and tools.
import fs from "node:fs";
import path from "node:path";

export type SourceKind = "pi-system" | "mobile-system" | "project-rules" | "skill" | "mode" | "automation" | "compaction" | "tool";

export interface PromptSource {
	id: string;
	label: string;
	kind: SourceKind;
	/** Where it applies: Pi itself, a global agent dir, this project, a mode, or one request. */
	scope: "pi" | "global" | "project" | "session" | "mode";
	/** File path or code location, so the reader can verify the claim. */
	location: string;
	/** True when the source is a file that exists right now. */
	present: boolean;
	/** Written text, when the source is a readable file. */
	text?: string;
	/** Whether the prompt manager will be allowed to edit it (reported now, enforced later). */
	editable: boolean;
	/** Position in the request as Pi builds it: system text first, then tool declarations, then extra messages. */
	order: number;
	layer: "system" | "tools" | "messages";
	/** Set when another source replaces this one, naming the winner. */
	shadowedBy?: string;
	/** Set when the same name exists in more than one scope. */
	conflict?: string;
	/** True when the content changes per turn or per session. */
	dynamic?: boolean;
	/** Set when the file exists but could not be read. */
	error?: string;
}

export interface CatalogOptions {
	cwd: string;
	agentDir: string;
	/** Skill files discovered for this environment, as label -> absolute path. */
	skills?: { name: string; path: string }[];
}

const FILE_SOURCES: { id: string; label: string; kind: SourceKind; scope: PromptSource["scope"]; editable: boolean; order: number; file: (cwd: string, agentDir: string) => string }[] = [
	{ id: "pi-system", order: 10, label: "Pi 基础系统提示词", kind: "pi-system", scope: "pi", editable: false, file: () => "packages/coding-agent/src/core/system-prompt.ts" },
	{ id: "system-global", order: 20, label: "全局 SYSTEM.md", kind: "pi-system", scope: "global", editable: true, file: (_cwd, agentDir) => path.join(agentDir, "SYSTEM.md") },
	{ id: "system-project", order: 25, label: "项目 SYSTEM.md", kind: "pi-system", scope: "project", editable: true, file: cwd => path.join(cwd, ".pi", "SYSTEM.md") },
	{ id: "append-global", order: 30, label: "全局 APPEND_SYSTEM.md", kind: "pi-system", scope: "global", editable: true, file: (_cwd, agentDir) => path.join(agentDir, "APPEND_SYSTEM.md") },
	{ id: "append-project", order: 35, label: "项目 APPEND_SYSTEM.md", kind: "pi-system", scope: "project", editable: true, file: cwd => path.join(cwd, ".pi", "APPEND_SYSTEM.md") },
	{ id: "agents-override", order: 40, label: "项目 AGENTS.override.md", kind: "project-rules", scope: "project", editable: true, file: cwd => path.join(cwd, "AGENTS.override.md") },
	{ id: "agents", order: 45, label: "项目 AGENTS.md", kind: "project-rules", scope: "project", editable: true, file: cwd => path.join(cwd, "AGENTS.md") },
	{ id: "claude", order: 50, label: "项目 CLAUDE.md", kind: "project-rules", scope: "project", editable: true, file: cwd => path.join(cwd, "CLAUDE.md") },
];

/**
 * Report what replaces what. A project file wins over the global one; AGENTS.override wins over AGENTS.md.
 * Nothing is dropped from the list: a replaced source still shows where it would have applied.
 */
function applyShadows(sources: PromptSource[]): void {
	const present = new Set(sources.filter(item => item.present).map(item => item.id));
	const shadow = (loserId: string, winnerId: string) => {
		const loser = sources.find(item => item.id === loserId);
		if (loser && present.has(winnerId)) loser.shadowedBy = winnerId;
	};
	shadow("system-global", "system-project");
	shadow("append-global", "append-project");
	shadow("agents", "agents-override");
	shadow("claude", "agents");
	// Two skills may share a name, so mark the entries themselves: an id lookup would only find the first.
	const names = new Map<string, PromptSource[]>();
	for (const source of sources.filter(item => item.kind === "skill")) {
		const name = source.label.replace("Skill · ", "");
		names.set(name, [...(names.get(name) ?? []), source]);
	}
	for (const [name, entries] of names) {
		if (entries.length < 2) continue;
		for (const entry of entries) entry.conflict = `同名 Skill 出现 ${entries.length} 次：${name}`;
	}
}

/** Text Mobile appends to the system prompt; it is code today and becomes manageable with the prompt editor. */
const MOBILE_TEXT: { id: string; label: string; kind: SourceKind; scope: PromptSource["scope"]; location: string; editable: boolean; order: number; layer: PromptSource["layer"]; dynamic?: boolean }[] = [
	{ id: "mobile-file-send", order: 15, layer: "system", label: "Mobile 运行环境与文件发送说明", kind: "mobile-system", scope: "pi", location: "pi-mobile/server/server.mts（FILE_SEND_INSTRUCTION）", editable: false },
	{ id: "mobile-plan-mode", order: 70, layer: "messages", dynamic: true, label: "计划模式规则", kind: "mode", scope: "mode", location: "pi-mobile/server/agent/plan-draft.mts（planPrompt）", editable: false },
	{ id: "mobile-task-mode", order: 71, layer: "messages", dynamic: true, label: "任务模式与验收规则", kind: "mode", scope: "mode", location: "pi-mobile/server/tasks/checklist.mts（prompt）", editable: false },
	{ id: "mobile-tool-feedback", order: 72, layer: "messages", dynamic: true, label: "工具反馈提醒", kind: "automation", scope: "session", location: "pi-mobile/server/prompts/prompt-defaults.mts（TOOL_FEEDBACK）", editable: false },
	{ id: "mobile-nudge", order: 80, layer: "messages", dynamic: true, label: "自动催促与停滞判断", kind: "automation", scope: "session", location: "pi-mobile/server/tasks/task-run.mts / task-stall.mts", editable: false },
	{ id: "mobile-resume", order: 81, layer: "messages", dynamic: true, label: "中断恢复与队列说明", kind: "automation", scope: "session", location: "pi-mobile/server/sessions/handoff.mts / queue-resume.mts", editable: false },
	{ id: "compaction", order: 85, layer: "messages", dynamic: true, label: "上下文压缩与摘要指令", kind: "compaction", scope: "pi", location: "packages/coding-agent/src/core/compaction/compaction.ts", editable: false },
	{ id: "tool-use", order: 60, layer: "tools", label: "tool_use 动作声明", kind: "tool", scope: "pi", location: "packages/coding-agent/src/core/tool-use.ts（description）", editable: false },
	{ id: "tool-fetch", order: 61, layer: "tools", label: "fetch 工具说明", kind: "tool", scope: "pi", location: "packages/coding-agent/src/core/tools/fetch.ts", editable: false },
	{ id: "tool-feedback", order: 62, layer: "tools", label: "feedback.submit 工具说明", kind: "tool", scope: "pi", location: "pi-mobile/server/agent/collaboration.mts（feedback.submit）", editable: false },
];

/**
 * Build the catalog for one environment. File sources report presence and text; code sources report their
 * location only, so nothing here claims to have read text it does not have.
 */
export function listPromptSources(options: CatalogOptions): PromptSource[] {
	const sources: PromptSource[] = [];
	for (const entry of FILE_SOURCES) {
		const location = entry.file(options.cwd, options.agentDir);
		let text: string | undefined;
		try {
			text = fs.readFileSync(location, "utf8");
		} catch {
			text = undefined;
		}
		sources.push({
			id: entry.id,
			label: entry.label,
			kind: entry.kind,
			scope: entry.scope,
			location,
			present: text !== undefined,
			...(text !== undefined ? { text } : {}),
			editable: entry.editable,
			order: entry.order,
			layer: "system",
		});
	}
	for (const entry of MOBILE_TEXT) {
		sources.push({ ...entry, present: true });
	}
	applyShadows(sources);
	for (const skill of options.skills ?? []) {
		let text: string | undefined;
		try {
			text = fs.readFileSync(skill.path, "utf8");
		} catch {
			text = undefined;
		}
		sources.push({
			id: `skill:${skill.name}`,
			label: `Skill · ${skill.name}`,
			kind: "skill",
			scope: path.isAbsolute(skill.path) && skill.path.includes(`${path.sep}.pi${path.sep}`) ? "project" : "global",
			location: skill.path,
			present: text !== undefined,
			...(text !== undefined ? { text } : {}),
			editable: true,
			order: 55,
			layer: "system",
		});
	}
	applyShadows(sources);
	return sources;
}

/**
 * Where a file-backed source lives, so the editor writes the real file instead of a layer override.
 * Code-held text has no path: it is edited as a setting, not as a file.
 */
export function fileSourcePath(id: string, cwd: string, agentDir: string): string | undefined {
	return FILE_SOURCES.find((entry) => entry.id === id)?.file(cwd, agentDir);
}
