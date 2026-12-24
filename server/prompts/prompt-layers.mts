// Four layers of prompt settings resolved the way Pi loads its resources: session wins over project,
// project wins over global, and nothing overrides the default until someone sets it.
import fs from "node:fs";
import path from "node:path";
import { PROMPT_SETTINGS, assertSettingText, promptSettingText } from "./prompt-config.mts";
import { appendHistory, fingerprint, type WriteOptions } from "./prompt-history.mts";

export type SettingMode = "replace" | "append" | "disable";
export type LayerName = "global" | "project" | "session";

export interface LayerEntry {
	mode: SettingMode;
	text: string;
}

/** One layer's file: only the settings that layer actually changes. */
export interface LayerSet {
	settings: Record<string, LayerEntry>;
}

export interface LayerPaths {
	/** Personal, machine-wide: the agent dir of this user. */
	global: string;
	/** This project: `.pi/prompts.json` under the working directory. */
	project: string;
	/** One conversation, when the caller keeps its own file. */
	session?: string;
}

export interface Resolved {
	/** Text to inject. Absent when the setting is disabled for this conversation. */
	text?: string;
	/** The layer that decided the current text, or "default". */
	effective: "default" | LayerName;
	disabled: boolean;
	/** Every layer that changed anything, in load order, so the screen can show the impact. */
	chain: { layer: LayerName; mode: SettingMode }[];
	/** One sentence a phone can show without recomputing the chain. */
	summary: string;
}

const LAYER_LABEL: Record<LayerName | "default", string> = { default: "默认", global: "个人全局", project: "项目", session: "会话" };
const MODE_LABEL: Record<SettingMode, string> = { replace: "替换", append: "追加", disable: "停用" };
const ORDER: LayerName[] = ["global", "project", "session"];

export function layerPaths(cwd: string, agentDir: string, sessionFile?: string): LayerPaths {
	return {
		global: path.join(agentDir, "prompts.json"),
		project: path.join(cwd, ".pi", "prompts.json"),
		...(sessionFile ? { session: `${sessionFile}.prompts.json` } : {}),
	};
}

export function emptyLayer(): LayerSet {
	return { settings: {} };
}

/** Read one layer. A missing file is an empty layer; a broken file is reported, never silently dropped. */
export function readLayer(file: string): LayerSet {
	if (!fs.existsSync(file)) return emptyLayer();
	let raw: unknown;
	try {
		raw = JSON.parse(fs.readFileSync(file, "utf8"));
	} catch (error) {
		throw new Error(`提示词层文件损坏：${file}（${error instanceof Error ? error.message : String(error)}）`);
	}
	return validateLayer(raw, file);
}

function validateLayer(raw: unknown, where: string): LayerSet {
	if (typeof raw !== "object" || raw === null) throw new Error(`提示词层格式不对：${where}`);
	const settings = (raw as { settings?: unknown }).settings;
	if (typeof settings !== "object" || settings === null) throw new Error(`提示词层缺少 settings：${where}`);
	const out: Record<string, LayerEntry> = {};
	for (const [id, value] of Object.entries(settings as Record<string, unknown>)) {
		if (typeof value !== "object" || value === null) throw new Error(`提示词层条目格式不对：${where} → ${id}`);
		const mode = (value as { mode?: unknown }).mode;
		const text = (value as { text?: unknown }).text;
		if (mode !== "replace" && mode !== "append" && mode !== "disable") {
			throw new Error(`提示词层条目 mode 只能是 replace、append 或 disable：${where} → ${id}`);
		}
		if (typeof text !== "string") throw new Error(`提示词层条目缺少 text：${where} → ${id}`);
		out[id] = { mode, text };
	}
	return { settings: out };
}

export function readLayers(paths: LayerPaths): Partial<Record<LayerName, LayerSet>> {
	const layers: Partial<Record<LayerName, LayerSet>> = { global: readLayer(paths.global), project: readLayer(paths.project) };
	if (paths.session) layers.session = readLayer(paths.session);
	return layers;
}

/**
 * Set or revoke one setting in one layer. Revoking removes the entry, so a lower layer applies again;
 * it never writes to the source file of a setting (that is a separate, explicit edit).
 * Every write is recorded in the layer's history with who did it and what it replaced.
 */
export function writeLayer(file: string, id: string, change: LayerEntry | null, options: WriteOptions = {}): LayerSet {
	assertKnownSetting(id);
	if (change) {
		if (change.mode !== "disable") assertSettingText(id, change.text);
		const setting = PROMPT_SETTINGS.find((item) => item.id === id);
		if (change.mode === "append" && setting?.kind === "template") {
			throw new Error(`${setting.label} 是模板，只能替换或停用，不能追加`);
		}
	}
	const layer = readLayer(file);
	const before = layer.settings[id] ?? null;
	if (options.expect !== undefined && options.expect !== fingerprint(before ?? undefined)) {
		throw new Error("这一项已被别处改过，请刷新后再改");
	}
	if (change) layer.settings[id] = change;
	else delete layer.settings[id];
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const ordered: Record<string, LayerEntry> = {};
	for (const key of Object.keys(layer.settings).sort()) ordered[key] = layer.settings[key] as LayerEntry;
	const body: LayerSet = { settings: ordered };
	// Write a sibling first, then swap it in: a failed write (disk full, read-only directory) must leave
	// the previous content untouched instead of truncating it.
	const tmp = `${file}.tmp`;
	try {
		fs.writeFileSync(tmp, `${JSON.stringify(body, null, 2)}\n`);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// A leftover temporary file is harmless; the layer itself is intact.
		}
		throw error;
	}
	appendHistory({ at: new Date().toISOString(), file, id, actor: options.actor ?? "user", before, after: change });
	return body;
}

function assertKnownSetting(id: string): void {
	if (!PROMPT_SETTINGS.some((setting) => setting.id === id)) throw new Error(`未知的配置项：${id}`);
}

/**
 * Resolve one setting across layers. A higher layer replaces what lower layers decided and clears their
 * appends; a disable stays in force until a higher layer replaces the text again.
 */
export function resolveSetting(id: string, layers: Partial<Record<LayerName, LayerSet>>): Resolved {
	assertKnownSetting(id);
	const setting = PROMPT_SETTINGS.find((item) => item.id === id)!;
	if (setting.kind === "guard" || setting.kind === "runtime") {
		return {
			effective: "default",
			disabled: false,
			chain: [],
			summary: setting.kind === "guard" ? "由程序强制，不受任何层影响" : "按当轮内容生成，不受任何层影响",
		};
	}
	let base = promptSettingText(id);
	let effective: Resolved["effective"] = "default";
	let disabled = false;
	const appends: string[] = [];
	const chain: Resolved["chain"] = [];
	for (const layer of ORDER) {
		const entry = layers[layer]?.settings[id];
		if (!entry) continue;
		chain.push({ layer, mode: entry.mode });
		if (entry.mode === "disable") {
			disabled = true;
			base = "";
			appends.length = 0;
			effective = layer;
			continue;
		}
		if (entry.mode === "replace") {
			base = entry.text;
			appends.length = 0;
			disabled = false;
			effective = layer;
			continue;
		}
		// An append cannot revive a disabled setting: only a higher replace can.
		if (disabled) continue;
		appends.push(entry.text);
		effective = layer;
	}
	const text = disabled ? undefined : base + appends.join("");
	return { ...(text === undefined ? {} : { text }), effective, disabled, chain, summary: summarize(chain, disabled, effective) };
}

function summarize(chain: Resolved["chain"], disabled: boolean, effective: Resolved["effective"]): string {
	if (!chain.length) return "使用默认文本";
	const parts = chain.map((step) => `${LAYER_LABEL[step.layer]}${MODE_LABEL[step.mode]}`);
	if (disabled) return `${parts.join("，")}：这一项不注入`;
	return `${parts.join("，")}：当前生效的是${LAYER_LABEL[effective]}`;
}

/** Every setting with its resolved text, for the manager screen. */
export function resolveAll(layers: Partial<Record<LayerName, LayerSet>>): {
	id: string;
	label: string;
	kind: string;
	resolved: Resolved;
	text?: string;
}[] {
	return PROMPT_SETTINGS.map((setting) => {
		const resolved = resolveSetting(setting.id, layers);
		return {
			id: setting.id,
			label: setting.label,
			kind: setting.kind,
			resolved,
			...(resolved.text === undefined ? {} : { text: resolved.text }),
		};
	});
}