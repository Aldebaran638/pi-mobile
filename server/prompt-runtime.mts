// Read the prompt layers when a request is actually built, so an edit applies to the next turn
// without a restart. A broken layer file must not break the conversation: it falls back to the defaults.
import { homedir } from "node:os";
import path from "node:path";
import {
	SUMMARIZATION_PROMPT,
	SUMMARIZATION_SYSTEM_PROMPT,
	TURN_PREFIX_SUMMARIZATION_PROMPT,
	UPDATE_SUMMARIZATION_PROMPT,
	type SummarizationPrompts,
} from "@earendil-works/pi-coding-agent";
import { PROMPT_SETTINGS } from "./prompt-config.mts";
import { layerPaths, readLayers, resolveSetting } from "./prompt-layers.mts";

export interface PromptTexts {
	/** Text per setting id, already resolved across layers. A disabled setting is absent here. */
	texts: Record<string, string>;
	/** Settings a layer turned off for this project. */
	disabled: string[];
	/** Set when the layers could not be read and the defaults are in force. */
	error?: string;
}

function defaults(): Record<string, string> {
	const texts: Record<string, string> = {};
	for (const setting of PROMPT_SETTINGS) {
		if (setting.defaultText !== undefined) texts[setting.id] = setting.defaultText;
	}
	return texts;
}

/** Resolve every setting for one project. Called per request, so an edit is picked up by the next turn. */
export function promptTexts(cwd: string, agentDir = process.env.PI_CODING_AGENT_DIR ?? path.join(homedir(), ".pi", "agent")): PromptTexts {
	let layers: ReturnType<typeof readLayers>;
	try {
		layers = readLayers(layerPaths(cwd, agentDir));
	} catch (error) {
		// A damaged layer file is reported, never thrown into the conversation.
		return { texts: defaults(), disabled: [], error: `提示词层读取失败，本轮使用默认文本：${error instanceof Error ? error.message : String(error)}` };
	}
	const texts: Record<string, string> = {};
	const disabled: string[] = [];
	for (const setting of PROMPT_SETTINGS) {
		const resolved = resolveSetting(setting.id, layers);
		if (resolved.disabled) {
			disabled.push(setting.id);
			continue;
		}
		if (resolved.text !== undefined) texts[setting.id] = resolved.text;
	}
	return { texts, disabled };
}

/** One setting's text in force now, or "" when a layer disabled it. */
export function promptText(id: string, prompts: PromptTexts): string {
	return prompts.disabled.includes(id) ? "" : (prompts.texts[id] ?? "");
}

/** Render one template with its values. A disabled automation keeps its default text, so a loop never stops
 *  because someone turned a sentence off; a value that is missing stays visible as {{name}}. */
export function renderFrom(id: string, values: Record<string, string>, prompts: PromptTexts): string {
	const template = prompts.disabled.includes(id)
		? (defaults()[id] ?? "")
		: (prompts.texts[id] ?? defaults()[id] ?? "");
	return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) => values[name] ?? match);
}

/**
 * Map the four compaction settings to what Pi accepts. Disabling one keeps its built-in text: a summary
 * with no instruction would be worse than no configuration at all.
 */
export function summarizationPrompts(prompts: PromptTexts): SummarizationPrompts {
	const pick = (id: string, fallback: string) =>
		prompts.disabled.includes(id) ? fallback : (prompts.texts[id] ?? fallback);
	return {
		system: pick("compaction-system", SUMMARIZATION_SYSTEM_PROMPT),
		initial: pick("compaction-initial", SUMMARIZATION_PROMPT),
		update: pick("compaction-update", UPDATE_SUMMARIZATION_PROMPT),
		turnPrefix: pick("compaction-turn-prefix", TURN_PREFIX_SUMMARIZATION_PROMPT),
	};
}
