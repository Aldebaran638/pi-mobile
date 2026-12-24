// Local Qwen Token Plan usage from Pi's own session logs. No network, no credentials.
import fs from "node:fs";
import path from "node:path";

export const PROVIDER_PREFIX = "qwen-token-plan";
const DAYS = 7;
const MAX_BYTES = 512 * 1024 * 1024;

export type Usage = {
	days: { date: string; requests: number; input: number; output: number; cacheRead: number; total: number }[];
	models: { model: string; requests: number; input: number; output: number; total: number }[];
	lastAt: string | null;
	scannedBytes: number;
	truncated: boolean;
};

type Entry = { message?: { role?: string; provider?: string; model?: string; timestamp?: string | number; usage?: Record<string, unknown> } };

/** Session timestamps are epoch milliseconds; older files may carry ISO strings. */
const timeOf = (value: unknown) => {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") return Date.parse(value);
	return Number.NaN;
};
const localDate = (time: number) => {
	const date = new Date(time);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const counted = (usage: unknown, key: string) => {
	const value = usage && typeof usage === "object" ? (usage as Record<string, unknown>)[key] : undefined;
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
};

/** Collects session files newest first and stops once the byte budget is spent. */
function sessionFiles(root: string, since: number) {
	const dir = path.join(root, "sessions");
	const files: { path: string; size: number; mtime: number }[] = [];
	const walk = (current: string) => {
		for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
			const full = path.join(current, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.name.endsWith(".jsonl")) {
				const info = fs.statSync(full, { throwIfNoEntry: false });
				if (info?.isFile() && info.mtimeMs >= since) files.push({ path: full, size: info.size, mtime: info.mtimeMs });
			}
		}
	};
	if (fs.existsSync(dir)) walk(dir);
	return files.sort((a, b) => b.mtime - a.mtime);
}

export function qwenUsage(root: string, now = Date.now()): Usage {
	const since = now - DAYS * 24 * 3600 * 1000;
	const days = new Map<string, Usage["days"][number]>();
	const models = new Map<string, Usage["models"][number]>();
	let lastAt: string | null = null;
	let scanned = 0;
	let truncated = false;
	for (const file of sessionFiles(root, since)) {
		if (scanned + file.size > MAX_BYTES) {
			truncated = true;
			break;
		}
		scanned += file.size;
		const text = fs.readFileSync(file.path, "utf8");
		for (const line of text.split("\n")) {
			if (!line.includes(PROVIDER_PREFIX)) continue;
			let entry: Entry;
			try {
				entry = JSON.parse(line) as Entry;
			} catch {
				continue;
			}
			const message = entry.message;
			if (message?.role !== "assistant" || !message.provider?.startsWith(PROVIDER_PREFIX)) continue;
			const time = timeOf(message.timestamp);
			if (!Number.isFinite(time) || time < since) continue;
			const at = new Date(time).toISOString();
			const input = counted(message.usage, "input");
			const output = counted(message.usage, "output");
			const total = input + output + counted(message.usage, "cacheRead") + counted(message.usage, "cacheWrite");
			const date = localDate(time);
			const day = days.get(date) ?? { date, requests: 0, input: 0, output: 0, cacheRead: 0, total: 0 };
			day.requests += 1;
			day.input += input;
			day.output += output;
			day.cacheRead += counted(message.usage, "cacheRead");
			day.total += total;
			days.set(date, day);
			const model = models.get(message.model ?? "未知模型") ?? { model: message.model ?? "未知模型", requests: 0, input: 0, output: 0, total: 0 };
			model.requests += 1;
			model.input += input;
			model.output += output;
			model.total += total;
			models.set(model.model, model);
			if (!lastAt || at > lastAt) lastAt = at;
		}
	}
	return {
		days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
		models: [...models.values()].sort((a, b) => b.total - a.total),
		lastAt,
		scannedBytes: scanned,
		truncated,
	};
}