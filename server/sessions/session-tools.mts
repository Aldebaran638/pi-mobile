// What this running session actually holds: registered tools with their origin, and the events each
// extension really registered. A supported event name that nobody registered is not shown.

interface SourceInfo {
	path: string;
	source: string;
	scope: string;
	origin: string;
}

interface RawTool {
	name: string;
	description: string;
	sourceInfo: SourceInfo;
}

interface RawExtension {
	path: string;
	sourceInfo: SourceInfo;
	handlers: Map<string, unknown[]>;
	tools: Map<string, unknown>;
	commands: Map<string, unknown>;
}

interface RawExtensionResult {
	extensions: RawExtension[];
	errors?: { path: string; error: string }[];
	warnings?: { path: string; warning: string }[];
}

/** The parts of a running session this view needs; a stub of this shape is enough to test it. */
export interface SessionLike {
	getAllTools(): RawTool[];
	getActiveToolNames(): string[];
	resourceLoader: { getExtensions(): RawExtensionResult };
}

export interface SessionTool {
	name: string;
	description: string;
	/** True when the tool is currently offered to the model. */
	active: boolean;
	/** Built-in tools carry a `builtin:` path; everything else came from an extension or the SDK. */
	builtin: boolean;
	sourcePath: string;
	source: string;
	scope: string;
	origin: string;
}

export interface SessionExtension {
	path: string;
	source: string;
	scope: string;
	/** Event names this extension registered a handler for, taken from its own handler map. */
	events: string[];
	tools: string[];
	commands: string[];
}

/** Mobile's own handling: code that runs around a turn, never an extension and never switchable here. */
export interface MobileHandler {
	id: string;
	label: string;
	/** When it runs, in the words a reader can check. */
	timing: string;
	source: string;
}

export const MOBILE_HANDLERS: MobileHandler[] = [
	{ id: "approval", label: "工具审批", timing: "工具执行前", source: "pi-mobile/server/agent/collaboration.mts（approve）" },
	{ id: "nudge", label: "自动催促", timing: "每轮结束且会话空闲后", source: "pi-mobile/server/tasks/task-run.mts（wake）" },
	{ id: "backlog", label: "任务表注入", timing: "每轮构建提示词时", source: "pi-mobile/server/tasks/checklist.mts（prompt）" },
	{ id: "resume", label: "中断恢复", timing: "重启、更新或重连后", source: "pi-mobile/server/sessions/handoff.mts（resume）" },
	{ id: "compaction", label: "上下文压缩摘要", timing: "上下文接近上限时", source: "packages/coding-agent/src/core/compaction/compaction.ts" },
];

export interface SessionTools {
	tools: SessionTool[];
	extensions: SessionExtension[];
	/** Mobile's built-in handling, listed apart so it is never mistaken for an extension. */
	handlers: MobileHandler[];
	errors: { path: string; error: string }[];
	warnings: { path: string; warning: string }[];
}

/** Snapshot of the session: built-ins first, then extensions, each group sorted by name. */
export function listSessionTools(session: SessionLike): SessionTools {
	const active = new Set(session.getActiveToolNames());
	const tools = session.getAllTools()
		.map((tool) => ({
			name: tool.name,
			description: tool.description,
			active: active.has(tool.name),
			builtin: tool.sourceInfo.path.startsWith("builtin:") || tool.sourceInfo.source === "builtin",
			sourcePath: tool.sourceInfo.path,
			source: tool.sourceInfo.source,
			scope: tool.sourceInfo.scope,
			origin: tool.sourceInfo.origin,
		}))
		.sort((left, right) => Number(right.builtin) - Number(left.builtin) || left.name.localeCompare(right.name));
	const loaded = session.resourceLoader.getExtensions();
	const extensions = loaded.extensions
		.map((extension) => ({
			path: extension.path,
			source: extension.sourceInfo.source,
			scope: extension.sourceInfo.scope,
			// Only what this extension registered: the runner supports far more events than any extension uses.
			events: [...extension.handlers.keys()].sort(),
			tools: [...extension.tools.keys()].sort(),
			commands: [...extension.commands.keys()].sort(),
		}))
		.sort((left, right) => left.path.localeCompare(right.path));
	return { tools, extensions, handlers: MOBILE_HANDLERS, errors: loaded.errors ?? [], warnings: loaded.warnings ?? [] };
}