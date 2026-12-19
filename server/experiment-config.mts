// The experiment's editable configuration and the capability hints that tell the user, before they
// act, which of those options the current model and setup actually support. Editing is validated:
// an unsupported option is rejected with a reason instead of being silently ignored, and a model
// that is not available is refused rather than swapped. Nothing here changes a session; it only
// computes what would happen so the UI can show it and the caller can apply it.

export interface ExperimentModelInfo {
	provider: string;
	id: string;
	name?: string;
	/** Whether the model reasons at all; a non-reasoning model has no thinking tiers. */
	reasoning: boolean;
	/** A level mapped to null is not offered, matching the session's getSupportedThinkingLevels. */
	thinkingLevelMap?: Record<string, string | null>;
	contextWindow?: number;
	maxTokens?: number;
}

export interface ExperimentToolInfo {
	/** Every tool registered in this session (offered when active). */
	registered: string[];
	/** The tools currently active; this is what the next request offers the model. */
	active: string[];
	/** Names that are guards, not switchable tools; they can never be enabled or disabled. */
	protected: string[];
}

export interface ExperimentConfig {
	model: ExperimentModelInfo;
	thinkingLevel: string;
	temperature?: number;
	/** The full available model list, so a model edit can be checked against what is selectable. */
	availableModels: ExperimentModelInfo[];
	tools: ExperimentToolInfo;
	systemPrompt?: string;
}

export type ExperimentParam = "thinkingLevel" | "temperature" | "model" | "tools" | "systemPrompt";

export interface CapabilityHint {
	param: ExperimentParam;
	supported: boolean;
	/** The concrete values that are supported, empty when the param is a switch or unsupported. */
	available: string[];
	/** A human-readable one-liner for the UI. */
	detail: string;
}

function availableThinkingLevels(model: ExperimentModelInfo): string[] {
	if (!model.reasoning) return [];
	return Object.keys(model.thinkingLevelMap ?? {})
		.filter((level) => model.thinkingLevelMap?.[level] !== null);
}

/**
 * Derive the capability hints from the config. A hint says whether a param is supported and lists the
 * concrete values that are. A non-reasoning model has no thinking tiers; a level mapped to null in the
 * model's thinkingLevelMap is not offered; guarded tool names are never switchable.
 */
export function capabilityHints(config: ExperimentConfig): CapabilityHint[] {
	const levels = availableThinkingLevels(config.model);
	return [
		{
			param: "thinkingLevel",
			supported: config.model.reasoning,
			available: levels,
			detail: config.model.reasoning ? `支持 ${levels.length} 个思考档` : "此模型不支持思考档",
		},
		{
			param: "model",
			supported: true,
			available: config.availableModels.map((model) => `${model.provider}/${model.id}`),
			detail: `${config.availableModels.length} 个可用模型`,
		},
		{ param: "temperature", supported: true, available: [], detail: "温度可调" },
		{
			param: "tools",
			supported: true,
			available: config.tools.registered,
			detail: `${config.tools.active.length}/${config.tools.registered.length} 个工具启用，${config.tools.protected.length} 个受保护`,
		},
		{ param: "systemPrompt", supported: true, available: [], detail: "系统提示词可编辑" },
	];
}

export interface ProposedExperimentEdit {
	model?: { provider: string; id: string };
	thinkingLevel?: string;
	temperature?: number;
	enableTools?: string[];
	disableTools?: string[];
	systemPrompt?: string;
}

export interface ExperimentEditResult {
	applied: { param: ExperimentParam; value: unknown }[];
	/** Every requested change that could not be applied, with the reason. Never silent. */
	rejected: { param: ExperimentParam; reason: string }[];
	/** True only when the model actually changed to a different one. */
	modelSwapped: boolean;
	nextConfig: ExperimentConfig;
}

/**
 * Validate a proposed edit against the config and return the resulting config plus an explicit record
 * of what was applied and what was rejected. An unsupported option is rejected with a reason, never
 * silently ignored; a model not in the available list is refused, and the model is never swapped to a
 * different one just to make the edit work.
 */
export function applyExperimentEdit(config: ExperimentConfig, edit: ProposedExperimentEdit): ExperimentEditResult {
	const applied: ExperimentEditResult["applied"] = [];
	const rejected: ExperimentEditResult["rejected"] = [];
	const next: ExperimentConfig = {
		...config,
		availableModels: [...config.availableModels],
		tools: {
			registered: [...config.tools.registered],
			active: [...config.tools.active],
			protected: [...config.tools.protected],
		},
	};
	let modelSwapped = false;

	if (edit.model) {
		const found = next.availableModels.find((model) => model.provider === edit.model!.provider && model.id === edit.model!.id);
		if (!found) {
			rejected.push({ param: "model", reason: `模型不可用：${edit.model.provider}/${edit.model.id} 不在可用列表` });
		} else if (found.provider !== config.model.provider || found.id !== config.model.id) {
			next.model = { ...found };
			modelSwapped = true;
			applied.push({ param: "model", value: `${found.provider}/${found.id}` });
		}
	}
	if (edit.thinkingLevel !== undefined) {
		const levels = availableThinkingLevels(next.model);
		if (!next.model.reasoning) {
			rejected.push({ param: "thinkingLevel", reason: "此模型不支持思考档" });
		} else if (!levels.includes(edit.thinkingLevel)) {
			rejected.push({ param: "thinkingLevel", reason: `此模型无「${edit.thinkingLevel}」档` });
		} else {
			next.thinkingLevel = edit.thinkingLevel;
			applied.push({ param: "thinkingLevel", value: edit.thinkingLevel });
		}
	}
	if (edit.temperature !== undefined) {
		next.temperature = edit.temperature;
		applied.push({ param: "temperature", value: edit.temperature });
	}
	const checkTool = (name: string): boolean => {
		if (config.tools.protected.includes(name)) {
			rejected.push({ param: "tools", reason: `程序保护：${name} 是宿主动作，不能启停` });
			return false;
		}
		if (!config.tools.registered.includes(name)) {
			rejected.push({ param: "tools", reason: `未在此会话注册：${name}` });
			return false;
		}
		return true;
	};
	for (const name of edit.disableTools ?? []) {
		if (checkTool(name)) next.tools.active = next.tools.active.filter((kept) => kept !== name);
	}
	for (const name of edit.enableTools ?? []) {
		if (checkTool(name) && !next.tools.active.includes(name)) next.tools.active.push(name);
	}
	if (edit.systemPrompt !== undefined) {
		next.systemPrompt = edit.systemPrompt;
		applied.push({ param: "systemPrompt", value: "<set>" });
	}
	return { applied, rejected, modelSwapped, nextConfig: next };
}
