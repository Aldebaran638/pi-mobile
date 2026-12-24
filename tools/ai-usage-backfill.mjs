#!/usr/bin/env node
// 增量补录本 Mobile 的历史模型调用到 ~/.pi-mobile/usage/records.jsonl。
// 来源凭据: 会话文件含 mobile-* 自定义条目, 或在 ~/.pi-mobile/sessions 注册表里。
// 来源不明的会话写入单独的 records-unattributed.jsonl, 不混入总数。
// 每个会话文件记住已读偏移量, 重复运行不重复计数(去重键还在 UsageRecorder 里)。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { UsageRecorder } from "../server/usage/ai-usage.mts";

const HOME = os.homedir();
const STATE_FILE = process.env.PI_MOBILE_USAGE_STATE ?? path.join(HOME, ".pi-mobile", "usage", "backfill-state.json");
const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? path.join(HOME, ".pi", "agent");
const REGISTRY_DIR = path.join(HOME, ".pi-mobile", "sessions");
const DRY_RUN = process.argv.includes("--dry-run");

const MARKER = String.raw`"customType":"mobile-`;
const ASSISTANT = String.raw`"role":"assistant"`;

const usageDir = path.dirname(STATE_FILE);
fs.mkdirSync(usageDir, { recursive: true });
const recorder = new UsageRecorder(usageDir);
const unattributed = path.join(usageDir, "records-unattributed.jsonl");
let state = {};
try { state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { /* 没有状态文件就从零开始 */ }

// 注册表里的会话文件集合
const registryFiles = new Set();
if (fs.existsSync(REGISTRY_DIR)) {
	for (const name of fs.readdirSync(REGISTRY_DIR)) {
		if (!name.endsWith(".json")) continue;
		try {
			const data = JSON.parse(fs.readFileSync(path.join(REGISTRY_DIR, name), "utf8"));
			for (const record of data.sessions ?? []) if (typeof record.file === "string") registryFiles.add(record.file);
		} catch { /* 坏注册表跳过 */ }
	}
}

const files = [];
const walk = (dir) => {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) walk(full);
		else if (entry.name.endsWith(".jsonl")) files.push(full);
	}
};
const sessionsDir = path.join(AGENT_DIR, "sessions");
if (fs.existsSync(sessionsDir)) walk(sessionsDir);

let added = 0, unattr = 0;
const seen = new Set();
for (const file of files) {
	const info = fs.statSync(file);
	const prev = state[file] ?? { offset: 0, mobile: null };
	if (info.size < prev.offset) continue; // 文件被截断(压缩重写等): 从头再读, 去重兜底
	const start = info.size === prev.offset ? prev.offset : 0;
	const fd = fs.openSync(file, "r");
	const buf = Buffer.alloc(Math.min(info.size - start, 8 * 1024 * 1024));
	const read = fs.readSync(fd, buf, 0, buf.length, start);
	fs.closeSync(fd);
	const text = buf.toString("utf8", 0, read);
	const cut = text.lastIndexOf("\n");
	if (cut < 0) continue; // 没有完整行
	const chunk = text.slice(0, cut);
	const lines = chunk.split("\n");
	if (prev.mobile === null) prev.mobile = chunk.includes(MARKER) || registryFiles.has(file);
	for (const line of lines) {
		if (!line.includes(ASSISTANT)) continue;
		let entry;
		try { entry = JSON.parse(line); } catch { continue; }
		const message = entry.message;
		if (!message || message.role !== "assistant" || !entry.id) continue;
		const key = `${file}\0${entry.id}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const record = {
			t: typeof message.timestamp === "number" ? message.timestamp : (Date.parse(message.timestamp) || Date.now()),
			file, entry: entry.id,
			provider: message.provider ?? "unknown", model: message.model ?? "unknown",
			purpose: "chat",
			status: message.usage ? "ok" : "no-usage",
			usage: message.usage
				? { input: message.usage.input ?? 0, output: message.usage.output ?? 0, cacheRead: message.usage.cacheRead ?? 0, cacheWrite: message.usage.cacheWrite ?? 0, reasoning: message.usage.reasoning }
				: undefined,
		};
	if (prev.mobile) {
			if (!DRY_RUN && recorder.record(record)) added++;
		} else if (start === 0) {
			// 来源不明: 整份文件确认没有 Mobile 标记才写入未归类
			if (!DRY_RUN && !seen.has(`u${key}`)) { fs.appendFileSync(unattributed, JSON.stringify(record) + "\n"); seen.add(`u${key}`); unattr++; }
		}
	}
	state[file] = { offset: start + cut + 1, mobile: prev.mobile };
}
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
console.log(DRY_RUN ? `[dry-run] 会新增 ${added} 条 Mobile 调用, ${unattr} 条未归类` : `新增 ${added} 条 Mobile 调用, ${unattr} 条未归类 -> ${usageDir}`);
