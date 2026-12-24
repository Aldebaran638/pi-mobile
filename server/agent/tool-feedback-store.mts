// 工具反馈的全局汇总池：~/.pi-mobile/tool-feedback/feedback.json，开关在同目录 settings.json。
// 不随项目走：模型对工具的意见是跨项目的；默认关闭，用户在手机上打开后才生效。
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type ToolFeedbackStatus = "open" | "accepted" | "ignored";
export const TOOL_FEEDBACK_KINDS = ["missing-param", "unclear-description", "redundant-step", "other"] as const;
export type ToolFeedbackKind = (typeof TOOL_FEEDBACK_KINDS)[number];

export interface ToolFeedbackItem {
	id: string;
	text: string;
	status: ToolFeedbackStatus;
	at: number;
	tool?: string;
	kind?: ToolFeedbackKind;
	cwd?: string;
	sessionFile?: string;
}

export interface ToolFeedbackPool {
	/** 内容指纹：并发写入与接口刷新用它判断有没有变。 */
	revision: string;
	items: ToolFeedbackItem[];
	enabled: boolean;
}

const MAX_ITEMS = 200;
const MAX_TEXT = 2000;
const MAX_TOOL = 64;
const MAX_BYTES = 1024 * 1024;

/** 目录可通过环境变量覆盖，测试与隔离运行各用各的。 */
export function toolFeedbackDir(): string {
	return process.env.PI_MOBILE_FEEDBACK_DIR ?? path.join(os.homedir(), ".pi-mobile", "tool-feedback");
}
export function feedbackFile(): string {
	return path.join(toolFeedbackDir(), "feedback.json");
}
export function feedbackSettingsFile(): string {
	return path.join(toolFeedbackDir(), "settings.json");
}

function revisionOf(items: ToolFeedbackItem[]): string {
	return createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 16);
}

/** 原子替换 + 0600：写失败不能毁掉原来的文件。 */
function writePrivate(file: string, body: string): void {
	const dir = path.dirname(file);
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	const tmp = `${file}.tmp`;
	try {
		fs.writeFileSync(tmp, body, { mode: 0o600 });
		fs.chmodSync(tmp, 0o600);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// 残留的临时文件无害。
		}
		throw new Error(`写入工具反馈失败（${file}）：${error instanceof Error ? error.message : String(error)}`);
	}
}

function parseKind(value: unknown): ToolFeedbackKind | undefined {
	return typeof value === "string" && (TOOL_FEEDBACK_KINDS as readonly string[]).includes(value)
		? (value as ToolFeedbackKind)
		: undefined;
}

function parseStatus(value: unknown): ToolFeedbackStatus {
	return value === "accepted" || value === "ignored" ? value : "open";
}

/**
 * 读整个池。缺文件是空池；损坏的文件报出原因而不是当空覆盖。
 * 开关缺省为关闭（默认关），设置文件损坏也按关闭处理（安全的一侧）。
 */
export function readToolFeedback(): ToolFeedbackPool {
	let enabled = false;
	try {
		const rawSettings = fs.readFileSync(feedbackSettingsFile(), "utf8");
		const parsedSettings: unknown = JSON.parse(rawSettings);
		enabled = (parsedSettings as { enabled?: unknown })?.enabled === true;
	} catch {
		enabled = false;
	}
	const file = feedbackFile();
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { revision: revisionOf([]), items: [], enabled };
		throw new Error(`读取工具反馈失败（${file}）：${error instanceof Error ? error.message : String(error)}`);
	}
	if (raw.length > MAX_BYTES) throw new Error(`工具反馈文件超过 ${Math.round(MAX_BYTES / 1024)}KB，请先清理`);
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		throw new Error(`工具反馈文件损坏（${file}）：${error instanceof Error ? error.message : String(error)}`);
	}
	const listed = (parsed as { items?: unknown })?.items;
	if (!Array.isArray(listed)) throw new Error(`工具反馈文件格式不对（${file}）：items 不是数组`);
	const items: ToolFeedbackItem[] = [];
	for (const entry of listed) {
		if (!entry || typeof entry !== "object") continue;
		const row = entry as Record<string, unknown>;
		if (typeof row.id !== "string" || typeof row.text !== "string") continue;
		const kind = parseKind(row.kind);
		items.push({
			id: row.id,
			text: row.text,
			status: parseStatus(row.status),
			at: typeof row.at === "number" ? row.at : 0,
			...(typeof row.tool === "string" && row.tool ? { tool: row.tool } : {}),
			...(kind ? { kind } : {}),
			...(typeof row.cwd === "string" && row.cwd ? { cwd: row.cwd } : {}),
			...(typeof row.sessionFile === "string" && row.sessionFile ? { sessionFile: row.sessionFile } : {}),
		});
	}
	return { revision: revisionOf(items), items, enabled };
}

export function isToolFeedbackEnabled(): boolean {
	return readToolFeedback().enabled;
}

export function setToolFeedbackEnabled(enabled: boolean): ToolFeedbackPool {
	writePrivate(feedbackSettingsFile(), JSON.stringify({ enabled }, null, 1));
	return readToolFeedback();
}

function writePool(items: ToolFeedbackItem[]): ToolFeedbackPool {
	const body = JSON.stringify({ version: 1, items }, null, 1);
	if (Buffer.byteLength(body) > MAX_BYTES) throw new Error(`工具反馈文件超过 ${Math.round(MAX_BYTES / 1024)}KB，请先清理`);
	writePrivate(feedbackFile(), body);
	return readToolFeedback();
}

/**
 * 记一条反馈。同一段正文 + 工具不重复堆：已有同内容的条目直接返回它的 id。
 * 满了先清最旧的已处理项（已采纳/已忽略），全都在等处理时明确拒绝。
 */
export function submitToolFeedback(input: {
	text: string;
	tool?: string;
	kind?: string;
	cwd?: string;
	sessionFile?: string;
}): { ok: true; id: string; duplicate: boolean; open: number } {
	const text = input.text.trim();
	if (!text) throw new Error("反馈正文不能为空");
	if (text.length > MAX_TEXT) throw new Error(`反馈正文最多 ${MAX_TEXT} 字`);
	const tool = typeof input.tool === "string" ? input.tool.trim().slice(0, MAX_TOOL) : "";
	if (input.kind !== undefined && input.kind !== "" && !parseKind(input.kind))
		throw new Error(`kind 只能是 ${TOOL_FEEDBACK_KINDS.join(" / ")}`);
	const kind = parseKind(input.kind);
	const current = readToolFeedback();
	const same = current.items.find(item => item.text === text && (item.tool ?? "") === tool);
	if (same) return { ok: true, id: same.id, duplicate: true, open: current.items.filter(item => item.status === "open").length };
	let items = [...current.items];
	if (items.length >= MAX_ITEMS) {
		const handled = items.filter(item => item.status !== "open").sort((a, b) => a.at - b.at);
		const drop = items.length - MAX_ITEMS + 1;
		if (handled.length < drop) throw new Error(`工具反馈已满（${MAX_ITEMS} 条），请先在手机上处理已采纳或已忽略的条目`);
		const removing = new Set(handled.slice(0, drop).map(item => item.id));
		items = items.filter(item => !removing.has(item.id));
	}
	const item: ToolFeedbackItem = {
		id: randomUUID(),
		text,
		status: "open",
		at: Date.now(),
		...(tool ? { tool } : {}),
		...(kind ? { kind } : {}),
		...(input.cwd ? { cwd: input.cwd } : {}),
		...(input.sessionFile ? { sessionFile: input.sessionFile } : {}),
	};
	items.push(item);
	const next = writePool(items);
	return { ok: true, id: item.id, duplicate: false, open: next.items.filter(entry => entry.status === "open").length };
}

/** 采纳 / 忽略 / 重开（open）。找不到 id 时明说。 */
export function setToolFeedbackStatus(id: string, status: ToolFeedbackStatus, expectRevision?: string): ToolFeedbackPool {
	if (status !== "open" && status !== "accepted" && status !== "ignored") throw new Error(`不支持的反馈状态：${String(status)}`);
	const current = readToolFeedback();
	if (expectRevision !== undefined && expectRevision !== current.revision) throw new Error("反馈已变化，请刷新后再试");
	const target = current.items.find(item => item.id === id);
	if (!target) throw new Error("找不到这条反馈，可能已被删除");
	return writePool(current.items.map(item => (item.id === id ? { ...item, status } : item)));
}

export function deleteToolFeedback(id: string, expectRevision?: string): ToolFeedbackPool {
	const current = readToolFeedback();
	if (expectRevision !== undefined && expectRevision !== current.revision) throw new Error("反馈已变化，请刷新后再试");
	return writePool(current.items.filter(item => item.id !== id));
}
