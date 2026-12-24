// The idea pool of one project: <cwd>/.pi/ideas/ideas.json. It travels with the directory, so every
// session opened there sees the same pool and another project never does.
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface IdeaItem {
	id: string;
	text: string;
	/** Finished ideas stay listed (struck through); they are not removed. */
	done?: boolean;
	/** Archived ideas leave the main list but stay recoverable: accepted (done with) or discarded. */
	archived?: "accepted" | "discarded";
	/** Pictures and files attached to this idea, stored under <cwd>/.pi/ideas/files. */
	files?: IdeaFile[];
	createdAt?: number;
}

export interface IdeaFile {
	name: string;
	/** Absolute path on disk; the phone reads it through the same authenticated file endpoint. */
	path: string;
	size: number;
	mime: string;
}

export interface IdeaPool {
	/** Content hash of the stored items: the optimistic-concurrency token for a save. */
	revision: string;
	items: IdeaItem[];
}

const MAX_ITEMS = 500;
const MAX_TEXT = 4096;
const MAX_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** Attachments live beside the pool; names are sanitized and content-addressed so two uploads coexist. */
export function saveIdeaFile(cwd: string, name: string, mime: string, base64: string): IdeaFile {
	const target = path.resolve(cwd);
	if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error(`目录不存在：${target}`);
	const buffer = Buffer.from(base64, "base64");
	if (buffer.length === 0) throw new Error("附件是空的");
	if (buffer.length > MAX_FILE_BYTES) throw new Error(`附件最多 ${Math.round(MAX_FILE_BYTES / 1024 / 1024)}MB`);
	const dir = path.join(target, ".pi", "ideas", "files");
	fs.mkdirSync(dir, { recursive: true });
	const safe = (name || "file").replace(/[^\w.-]+/g, "_").slice(0, 80);
	const digest = createHash("sha256").update(buffer).digest("hex").slice(0, 16);
	const file = path.join(dir, `${digest}-${safe}`);
	if (!fs.existsSync(file)) fs.writeFileSync(file, buffer);
	return { name: safe, path: file, size: buffer.length, mime: mime || "application/octet-stream" };
}

/** The one file this pool may live in; nothing outside it is ever read or written. */
export function ideasFile(cwd: string): string {
	return path.join(path.resolve(cwd), ".pi", "ideas", "ideas.json");
}

function revisionOf(items: IdeaItem[]): string {
	return createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 16);
}

/**
 * Read the pool of this directory. A missing file is an empty pool; a damaged one is an error, because
 * silently returning empty would let the next save overwrite whatever the user still had.
 */
/**
 * 会话文件头里的目录。灵感池属于目录，读它不需要会话正在内存里：
 * 直接打开 #/ideas 或刷新那一页时，服务端并没有这个会话的实例。
 */
export function sessionCwd(file: string): string | undefined {
	try {
		const header: unknown = JSON.parse(fs.readFileSync(file, "utf8").split("\n")[0] ?? "{}");
		const cwd = (header as { cwd?: unknown })?.cwd;
		return typeof cwd === "string" && cwd ? cwd : undefined;
	} catch {
		return undefined;
	}
}

export function readIdeas(cwd: string): IdeaPool {
	const file = ideasFile(cwd);
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { revision: revisionOf([]), items: [] };
		throw new Error(`读取灵感失败（${file}）：${error instanceof Error ? error.message : String(error)}`);
	}
	if (raw.length > MAX_BYTES) throw new Error(`灵感文件超过 ${Math.round(MAX_BYTES / 1024)}KB，请先清理`);
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		throw new Error(`灵感文件损坏（${file}）：${error instanceof Error ? error.message : String(error)}`);
	}
	const items = (parsed as { items?: unknown }).items;
	if (!Array.isArray(items)) throw new Error(`灵感文件格式不对（${file}）：items 不是数组`);
	const clean: IdeaItem[] = [];
	for (const entry of items) {
		if (!entry || typeof entry !== "object") continue;
		const row = entry as Record<string, unknown>;
		if (typeof row.id !== "string" || typeof row.text !== "string") continue;
		const files = Array.isArray(row.files)
			? row.files.filter((file): file is IdeaFile => !!file && typeof file === "object"
				&& typeof (file as IdeaFile).path === "string" && typeof (file as IdeaFile).name === "string")
			: [];
		clean.push({ id: row.id, text: row.text, ...(files.length > 0 ? { files } : {}), ...(row.done === true ? { done: true } : {}),
			...(row.archived === "accepted" || row.archived === "discarded" ? { archived: row.archived } : {}),
			...(typeof row.createdAt === "number" ? { createdAt: row.createdAt } : {}) });
	}
	return { revision: revisionOf(clean), items: clean };
}

/**
 * Replace the whole pool. The expected revision makes a concurrent edit from another session fail loudly
 * instead of overwriting it; pass the revision that was read.
 */
export function saveIdeas(cwd: string, items: IdeaItem[], expectRevision?: string): IdeaPool {
	const target = path.resolve(cwd);
	if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error(`目录不存在：${target}`);
	if (items.length > MAX_ITEMS) throw new Error(`最多 ${MAX_ITEMS} 条灵感，请先整理`);
	const seen = new Set<string>();
	const clean = items.map((item) => {
		const text = item.text.trim();
		if (!text) throw new Error("灵感内容不能为空");
		if (text.length > MAX_TEXT) throw new Error(`单条灵感最多 ${MAX_TEXT} 字`);
		// Ids are the only stable handle for selection and edits, so a duplicate would make rows ambiguous.
		const id = item.id || randomUUID();
		if (seen.has(id)) throw new Error(`灵感 id 重复：${id}`);
		seen.add(id);
		return { id, text, ...(item.files && item.files.length > 0 ? { files: item.files } : {}), ...(item.done === true ? { done: true } : {}),
			...(item.archived === "accepted" || item.archived === "discarded" ? { archived: item.archived } : {}),
			...(item.createdAt ? { createdAt: item.createdAt } : {}) };
	});
	const current = readIdeas(cwd);
	if (expectRevision !== undefined && expectRevision !== current.revision) {
		throw new Error("灵感已被其他会话修改，未覆盖，请核对后重试");
	}
	const body = JSON.stringify({ version: 1, items: clean }, null, 1);
	if (Buffer.byteLength(body) > MAX_BYTES) throw new Error(`灵感文件超过 ${Math.round(MAX_BYTES / 1024)}KB，请先清理`);
	const file = ideasFile(cwd);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	// Write a sibling first, then swap: a failed write must never destroy the pool that was there.
	const tmp = `${file}.tmp`;
	try {
		fs.writeFileSync(tmp, body);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// A leftover temporary file is harmless.
		}
		throw new Error(`保存灵感失败（${file}）：${error instanceof Error ? error.message : String(error)}`);
	}
	return { revision: revisionOf(clean), items: clean };
}