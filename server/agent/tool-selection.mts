// Turning a tool on or off for one conversation: it changes only which registered tools are offered to
// the model. It never changes registration, and it cannot switch off a permission or host guard.

/** Names that are never a tool but an action or a guard; listing them here keeps the refusal readable. */
export const PROTECTED_NAMES = new Set(["mobile.restart", "mobile.validate"]);

export interface ToolSelectionRequest {
	enable?: string[];
	disable?: string[];
}

export interface ToolSelectionResult {
	/** Active tool names after the change; this is what the next request offers the model. */
	active: string[];
	/** Names the request asked for that could not be applied, with the reason. */
	rejected: { name: string; reason: string }[];
	changed: boolean;
}

export interface SelectionTarget {
	getAllTools(): { name: string }[];
	getActiveToolNames(): string[];
	setActiveToolsByName(names: string[]): void;
}

/**
 * Apply one conversation's selection. Unknown tools are rejected instead of invented, protected names are
 * refused with a reason, and guards keep working whatever the selection says.
 */
export function applyToolSelection(session: SelectionTarget, request: ToolSelectionRequest): ToolSelectionResult {
	const registered = new Set(session.getAllTools().map((tool) => tool.name));
	const active = new Set(session.getActiveToolNames());
	const rejected: ToolSelectionResult["rejected"] = [];
	const before = [...active].sort();

	const check = (name: string): boolean => {
		if (PROTECTED_NAMES.has(name)) {
			rejected.push({ name, reason: "程序保护：属于宿主管理动作，不能用启停打开或关闭" });
			return false;
		}
		if (!registered.has(name)) {
			rejected.push({ name, reason: "未在此会话注册" });
			return false;
		}
		return true;
	};

	for (const name of request.disable ?? []) if (check(name)) active.delete(name);
	for (const name of request.enable ?? []) if (check(name)) active.add(name);

	const next = [...active].sort();
	const changed = before.length !== next.length || before.some((name, index) => name !== next[index]);
	if (changed) session.setActiveToolsByName(next);
	return { active: next, rejected, changed };
}