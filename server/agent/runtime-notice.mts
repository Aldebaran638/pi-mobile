// Tail state notices for plan mode and the tool-feedback switch: the system prompt and tool table stay
// frozen, so only the differences between the last projected notice and the current state are appended.

export interface RuntimeNotice {
	customType: string;
	content: string;
	display: false;
}

export const PLAN_STATE_NOTICE = "mobile-plan-state";
export const TOOL_FEEDBACK_NOTICE = "mobile-tool-feedback";

interface MessageLike {
	role?: string;
	content?: unknown;
}

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter(block => block && typeof block === "object" && (block as { type?: string }).type === "text")
		.map(block => String((block as { text?: string }).text ?? ""))
		.join("\n");
}

/** The newest projected boolean state carried by our own tail tag, if any survives compaction. */
export function lastNoticeState(messages: readonly MessageLike[], tag: string, attribute: string): boolean | undefined {
	const open = new RegExp(`<${tag}\\b[^>]*\\b${attribute}="(true|false)"`);
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index];
		if (message?.role !== "custom") continue;
		const match = open.exec(textOf(message.content));
		if (match) return match[1] === "true";
	}
	return undefined;
}

/** Drop the ask-for-expected-result sentence when the always-on rules already carry that requirement. */
export function dedupePlanRule(rule: string, baseRules: string): string {
	const baseNeedsAsk = baseRules.includes("question.ask") && baseRules.includes("预期结果");
	return rule
		.split(/(?<=。)/)
		.filter(sentence => !(baseNeedsAsk && sentence.includes("question.ask") && sentence.includes("预期结果")))
		.join("")
		.trim();
}

export function planNotice(active: boolean, previous: boolean | undefined, ruleText: string, baseRules: string): RuntimeNotice | undefined {
	if (previous === active || (previous === undefined && !active)) return undefined;
	if (active) {
		const rule = dedupePlanRule(ruleText, baseRules) || "计划模式已开启：只做只读调查并用 tasks.draft 保存草稿，等待批准后再执行。";
		return {
			customType: PLAN_STATE_NOTICE,
			content: `<plan_state active="true">\n${rule}\n计划模式下被拦截的工具不会执行，不要重试。\n</plan_state>`,
			display: false,
		};
	}
	return {
		customType: PLAN_STATE_NOTICE,
		content: `<plan_state active="false">\n已退出计划模式，恢复正常执行权限；可以修改文件并执行已批准的任务。\n</plan_state>`,
		display: false,
	};
}

export function feedbackNotice(enabled: boolean, previous: boolean | undefined, feedbackText: string | null): RuntimeNotice | undefined {
	if (previous === enabled || (previous === undefined && !enabled)) return undefined;
	const body = feedbackText === null
		? ""
		: feedbackText || "工具反馈当前已开启，可用 tool_use 的 feedback.submit 提交对工具本身的意见。";
	return {
		customType: TOOL_FEEDBACK_NOTICE,
		content: enabled
			? `<tool_feedback enabled="true">${body ? `\n${body}` : ""}\n</tool_feedback>`
			: `<tool_feedback enabled="false">\n工具反馈当前已关闭，无需提交，请继续原任务，不要重试 feedback.submit。\n</tool_feedback>`,
		display: false,
	};
}
