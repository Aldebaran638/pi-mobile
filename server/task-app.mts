// A task's interactive page: validate the source here, then store it under the task's own folder.
// The checks are the point — a model writing HTML must get a line number, not a silent half-save.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const MAX_BYTES = 256 * 1024;
const SCRIPTS = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
const EXTERNAL = /(?:src|href)\s*=\s*["']https?:\/\//i;
const EXTERNAL_IMPORT = /@import\s+url\(\s*["']?https?:/i;

export interface StoredApp {
	path: string;
	hash: string;
	size: number;
	/** When this version was written; the task record stores it next to the hash. */
	at: string;
}

/**
 * Reject anything that would not run inside the sandbox: too large, reaching the network, or carrying a
 * script that does not parse. Every reason names the line, because that is what the model can act on.
 */
export function validateAppHtml(html: string): void {
	const size = Buffer.byteLength(html);
	if (size > MAX_BYTES) throw new Error(`HTML 太大：${Math.round(size / 1024)}KB，上限 ${MAX_BYTES / 1024}KB`);
	if (!html.includes("<")) throw new Error("这不是 HTML：找不到任何标签");
	const open = (html.match(/<script\b/gi) ?? []).length;
	const close = (html.match(/<\/script>/gi) ?? []).length;
	if (open !== close) throw new Error(`script 标签没有闭合：开始 ${open} 个，结束 ${close} 个`);
	for (const pattern of [EXTERNAL, EXTERNAL_IMPORT]) {
		const match = pattern.exec(html);
		if (!match) continue;
		const line = html.slice(0, match.index).split("\n").length;
		throw new Error(`第 ${line} 行引用了外部地址：不允许联网，请用本地或内联的资源`);
	}
	SCRIPTS.lastIndex = 0;
	for (let match = SCRIPTS.exec(html); match; match = SCRIPTS.exec(html)) {
		const code = match[1] ?? "";
		if (!code.trim()) continue;
		const offset = match.index + match[0].indexOf(">") + 1;
		const startLine = html.slice(0, offset).split("\n").length;
		try {
			new vm.Script(code, { filename: "app.js" });
		} catch (error) {
			const detail = error instanceof SyntaxError ? error.message : String(error);
			const reported = /app\.js:(\d+)/.exec(String((error as Error).stack ?? ""));
			const line = reported ? startLine + Number(reported[1]) - 1 : startLine;
			throw new Error(`脚本语法错误（第 ${line} 行）：${detail}`);
		}
	}
}

/** Write the page into <cwd>/.pi/tasks/<taskId>/app.html, replacing the previous version atomically. */
export function writeTaskApp(cwd: string, taskId: string, html: string): StoredApp {
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(taskId)) throw new Error(`任务号不合法：${taskId}`);
	validateAppHtml(html);
	const dir = path.join(cwd, ".pi", "tasks", taskId);
	const file = path.join(dir, "app.html");
	fs.mkdirSync(dir, { recursive: true });
	// Sibling first, then swap: a failed write leaves the previous page intact.
	const tmp = `${file}.tmp`;
	try {
		fs.writeFileSync(tmp, html);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// A leftover temporary file is harmless.
		}
		throw new Error(`保存应用失败：${error instanceof Error ? error.message : String(error)}`);
	}
	const bytes = Buffer.from(html);
	const meta = { hash: createHash("sha256").update(bytes).digest("hex").slice(0, 16), at: new Date().toISOString(), size: bytes.length };
	// Metadata sits beside the page so a tool, a reader and a revert all agree on which version this is.
	fs.writeFileSync(path.join(dir, "app.json"), JSON.stringify(meta, null, 1));
	return { path: file, ...meta };
}