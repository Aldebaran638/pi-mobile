// The settings behind the prompt manager: editable text with its default, templates with their variables,
// runtime data that is produced per turn, and program guards that no text can change.
import {
	FETCH_DESCRIPTION,
	TOOL_USE_INTRO,
	SUMMARIZATION_PROMPT,
	SUMMARIZATION_SYSTEM_PROMPT,
	TURN_PREFIX_SUMMARIZATION_PROMPT,
	UPDATE_SUMMARIZATION_PROMPT,
} from "@earendil-works/pi-coding-agent";
import {
	CHAT_GUIDANCE,
	PLAN_MODE_RULE,
	RESUME_AFTER_CRASH,
	RESUME_AFTER_MAINTENANCE,
	RESUME_AFTER_TOOLS,
	TASK_ASK_GOAL,
	TASK_BLOCKERS,
	TASK_MODE_OFF,
	TASK_MODE_ON_IDLE,
	TASK_MODE_ON_RUNNING,
	TASK_STEPS,
	TASK_VERIFY,
	STALL_PAUSE,
	nudgeContinue,
	nudgeReplan,
	resumeTailNotice,
	resumeUpdateFailed,
} from "./prompt-defaults.mts";

export type SettingKind = "text" | "template" | "runtime" | "guard";
export type SettingScope = "global" | "mode" | "session";

export interface PromptSetting {
	id: string;
	label: string;
	kind: SettingKind;
	scope: SettingScope;
	/** Where it lands in a request: system text, tool declarations, or an extra message. */
	layer: "system" | "tools" | "messages";
	/** Editable text with its default. Absent for runtime data and guards, which have no editable text. */
	defaultText?: string;
	/** Placeholders a template must keep, written as {{name}}. */
	variables?: string[];
	/** For runtime data: the code that produces the value each turn. */
	producedBy?: string;
	/** For guards: the code that enforces the rule whatever any text says. */
	enforcedBy?: string;
}

export interface SettingView extends PromptSetting {
	/** The text that would be used now: the override when set, else the default. */
	text?: string;
	overridden: boolean;
}

/** Overrides by setting id. Empty means every setting keeps its default. */
export type PromptOverrides = Record<string, string>;

const text = (
	id: string,
	label: string,
	scope: SettingScope,
	layer: PromptSetting["layer"],
	defaultText: string,
): PromptSetting => ({ id, label, kind: "text", scope, layer, defaultText });

export const PROMPT_SETTINGS: PromptSetting[] = [
	text("chat-guidance", "进度汇报要求", "global", "messages", CHAT_GUIDANCE),
	text("plan-mode-rule", "计划模式规则", "mode", "messages", PLAN_MODE_RULE),
	text("task-ask-goal", "提问与预期结果要求", "mode", "messages", TASK_ASK_GOAL),
	text("task-verify", "逐项验收与证据要求", "mode", "messages", TASK_VERIFY),
	text("task-steps", "步骤拆分与进度记录要求", "mode", "messages", TASK_STEPS),
	text("task-blockers", "允许标记阻塞的范围", "mode", "messages", TASK_BLOCKERS),
	text("task-mode-on-running", "任务模式运行中说明", "mode", "messages", TASK_MODE_ON_RUNNING),
	text("task-mode-on-idle", "任务模式已开启未运行说明", "mode", "messages", TASK_MODE_ON_IDLE),
	text("task-mode-off", "任务模式关闭说明", "mode", "messages", TASK_MODE_OFF),
	text("resume-after-crash", "中断恢复：崩溃后接续", "session", "messages", RESUME_AFTER_CRASH),
	text("resume-after-maintenance", "中断恢复：维护暂停后接续", "session", "messages", RESUME_AFTER_MAINTENANCE),
	text("resume-after-tools", "中断恢复：维护结束继续", "session", "messages", RESUME_AFTER_TOOLS),
	text("tool-fetch-description", "fetch 工具说明", "global", "tools", FETCH_DESCRIPTION),
	text("tool-use-intro", "tool_use 动作声明开头", "global", "tools", TOOL_USE_INTRO),
	text("compaction-system", "压缩摘要：系统提示", "global", "messages", SUMMARIZATION_SYSTEM_PROMPT),
	text("compaction-initial", "压缩摘要：初始指令", "global", "messages", SUMMARIZATION_PROMPT),
	text("compaction-update", "压缩摘要：合并指令", "global", "messages", UPDATE_SUMMARIZATION_PROMPT),
	text("compaction-turn-prefix", "压缩摘要：轮次前缀", "global", "messages", TURN_PREFIX_SUMMARIZATION_PROMPT),
	{
		id: "resume-tail-notice",
		label: "中断恢复：已显示回复末尾提示",
		kind: "template",
		scope: "session",
		layer: "messages",
		// The same text the running code builds, with the value left as a placeholder.
		defaultText: resumeTailNotice("{{tail}}"),
		variables: ["tail"],
	},
	{
		id: "resume-update-failed",
		label: "中断恢复：更新未切换",
		kind: "template",
		scope: "session",
		layer: "messages",
		defaultText: resumeUpdateFailed("{{reason}}"),
		variables: ["reason"],
	},
	{
		id: "nudge-continue",
		label: "自动催促：正常一轮",
		kind: "template",
		scope: "session",
		layer: "messages",
		defaultText: nudgeContinue("{{target}}"),
		variables: ["target"],
	},
	{
		id: "nudge-replan",
		label: "自动催促：停滞自查一轮",
		kind: "template",
		scope: "session",
		layer: "messages",
		defaultText: nudgeReplan("{{target}}"),
		variables: ["target"],
	},
	{
		id: "stall-pause",
		label: "停滞暂停原因",
		kind: "text",
		scope: "session",
		layer: "messages",
		defaultText: STALL_PAUSE("三"),
	},
	{
		id: "task-backlog",
		label: "任务表正文",
		kind: "runtime",
		scope: "mode",
		layer: "messages",
		producedBy: "pi-mobile/server/checklist.mts（prompt 中的 render(project)）",
	},
	{
		id: "nudge-target",
		label: "催办目标与停滞原因",
		kind: "runtime",
		scope: "session",
		layer: "messages",
		producedBy: "pi-mobile/server/task-run.mts / task-stall.mts",
	},
	{
		id: "tool-declarations",
		label: "工具声明正文",
		kind: "runtime",
		scope: "global",
		layer: "tools",
		producedBy: "packages/coding-agent/src/core/tool-use.ts 与各工具 definition",
	},
	{
		id: "guard-permissions",
		label: "权限与审批判定",
		kind: "guard",
		scope: "session",
		layer: "tools",
		enforcedBy: "pi-mobile/server/collaboration.mts（approve 与未注册动作拒绝）",
	},
	{
		id: "guard-plan-tools",
		label: "计划模式工具限制",
		kind: "guard",
		scope: "mode",
		layer: "tools",
		enforcedBy: "packages/coding-agent/src/modes/interactive/collaboration-controls.ts",
	},
	{
		id: "guard-host-update",
		label: "宿主更新保护",
		kind: "guard",
		scope: "global",
		layer: "tools",
		enforcedBy: "pi-mobile/server/restart-gate.mts / handoff.mts",
	},
	{
		id: "guard-task-validation",
		label: "任务表提交校验",
		kind: "guard",
		scope: "mode",
		layer: "tools",
		enforcedBy: "pi-mobile/server/task-edit.mts（validateTree）与 checklist.mts 验收校验",
	},
];

function find(id: string): PromptSetting {
	const setting = PROMPT_SETTINGS.find((item) => item.id === id);
	if (!setting) throw new Error(`未知的配置项：${id}`);
	return setting;
}

/** Placeholders a text has to keep, so an edit cannot silently drop a value the code fills in. */
export function templateVariables(value: string): string[] {
	return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1] as string);
}

function assertVariables(setting: PromptSetting, value: string): void {
	const kept = new Set(templateVariables(value));
	const missing = (setting.variables ?? []).filter((name) => !kept.has(name));
	if (missing.length) {
		throw new Error(`${setting.label} 缺少模板变量：${missing.map((name) => `{{${name}}}`).join("、")}`);
	}
}

/** Every setting with the text that would be used now. Guards and runtime data never carry text. */
export function listPromptSettings(overrides: PromptOverrides = {}): SettingView[] {
	return PROMPT_SETTINGS.map((setting) => {
		if (setting.defaultText === undefined) return { ...setting, overridden: false };
		const override = overrides[setting.id];
		const value = override ?? setting.defaultText;
		if (override !== undefined) assertVariables(setting, override);
		return { ...setting, text: value, overridden: override !== undefined };
	});
}

/** Reject a value a setting cannot take: unknown id, guard/runtime text, or a dropped template variable. */
export function assertSettingText(id: string, value: string): void {
	const setting = find(id);
	if (setting.defaultText === undefined) {
		throw new Error(setting.kind === "guard" ? `${setting.label} 由程序强制，没有可编辑文本` : `${setting.label} 是运行数据，按当轮内容生成`);
	}
	if (!value.trim()) throw new Error(`${setting.label} 不能是空文本`);
	assertVariables(setting, value);
}

/**
 * The text in force for one setting: the override when present, else the default.
 * Runtime data is produced per turn and guards are enforced in code, so both refuse to return text.
 */
export function promptSettingText(id: string, overrides: PromptOverrides = {}): string {
	const setting = find(id);
	if (setting.defaultText === undefined) {
		throw new Error(setting.kind === "guard" ? `${setting.label} 由程序强制，没有可编辑文本` : `${setting.label} 是运行数据，按当轮内容生成`);
	}
	const override = overrides[id];
	if (override === undefined) return setting.defaultText;
	assertVariables(setting, override);
	return override;
}

/** Fill a template with its values; a placeholder without a value is a caller error, never silent. */
export function renderPromptTemplate(id: string, values: Record<string, string>, overrides: PromptOverrides = {}): string {
	const setting = find(id);
	if (setting.kind !== "template") throw new Error(`${setting.label} 不是模板`);
	const template = promptSettingText(id, overrides);
	return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
		const value = values[name];
		if (value === undefined) throw new Error(`${setting.label} 缺少取值：${name}`);
		return value;
	});
}