// Move the per-session idea pools into the per-directory ones. Runs read-only by default and never
// touches a session file: an idea lived in ~/.pi-mobile/ideas/<hash>.json, keyed by the session it came from.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readIdeas, saveIdeas, type IdeaItem } from "../server/ideas/ideas-store.mts";

export interface MigrateOptions {
	/** Where pi keeps *.jsonl session files. */
	sessionsDir: string;
	/** The old pool directory, usually ~/.pi-mobile/ideas. */
	legacyDir: string;
	/** false reports what would happen without writing anything. */
	apply: boolean;
}

export interface MigrateReport {
	scanned: number;
	found: number;
	written: { cwd: string; added: number; total: number }[];
	conflicts: { cwd: string; id: string; kept: string; dropped: string }[];
	skipped: { file: string; reason: string }[];
}

function sessionFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];
	const out: string[] = [];
	const walk = (current: string) => {
		for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
			const full = path.join(current, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.name.endsWith(".jsonl")) out.push(full);
		}
	};
	walk(dir);
	return out;
}

/** The same key private-ideas used: sha256(session file path, then session id). */
function poolKey(sessionFile: string, sessionId: string): string {
	return createHash("sha256").update(sessionFile).update(sessionId).digest("hex");
}

/** The newest snapshot in one legacy pool file, or undefined when the file is unusable. */
function legacyItems(file: string): IdeaItem[] | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
	if (!Array.isArray(parsed)) return undefined;
	for (let index = parsed.length - 1; index >= 0; index--) {
		const row = parsed[index] as [string, { items?: unknown }] | undefined;
		const items = row?.[1]?.items;
		if (!Array.isArray(items)) continue;
		return items.filter((item): item is IdeaItem =>
			!!item && typeof item === "object" && typeof (item as IdeaItem).id === "string" && typeof (item as IdeaItem).text === "string");
	}
	return undefined;
}

/**
 * Merge every legacy pool into the pool of the directory its session belonged to. The same id keeps one
 * row: a finished copy wins over an unfinished one, and a real text change is reported instead of hidden.
 */
export function migrateIdeas(options: MigrateOptions): MigrateReport {
	const report: MigrateReport = { scanned: 0, found: 0, written: [], conflicts: [], skipped: [] };
	const byCwd = new Map<string, Map<string, IdeaItem>>();
	for (const file of sessionFiles(options.sessionsDir)) {
		report.scanned++;
		let header: { type?: string; id?: string; cwd?: string };
		try {
			header = JSON.parse(fs.readFileSync(file, "utf8").split("\n")[0] ?? "{}");
		} catch {
			report.skipped.push({ file, reason: "会话头读不出来" });
			continue;
		}
		if (header.type !== "session" || !header.id || !header.cwd) {
			report.skipped.push({ file, reason: "不是会话文件" });
			continue;
		}
		const pool = path.join(options.legacyDir, `${poolKey(file, header.id)}.json`);
		if (!fs.existsSync(pool)) continue;
		const items = legacyItems(pool);
		if (!items) {
			report.skipped.push({ file: pool, reason: "旧灵感文件损坏" });
			continue;
		}
		report.found++;
		const bucket = byCwd.get(header.cwd) ?? new Map<string, IdeaItem>();
		for (const item of items) {
			const existing = bucket.get(item.id);
			if (!existing) {
				bucket.set(item.id, item);
				continue;
			}
			if (existing.text === item.text) {
				if (item.done && !existing.done) bucket.set(item.id, item);
				continue;
			}
			// Same id, different text: keep the finished one so a checked idea is not silently reopened.
			const keep = existing.done || !item.done ? existing : item;
			const drop = keep === existing ? item : existing;
			bucket.set(item.id, keep);
			report.conflicts.push({ cwd: header.cwd, id: item.id, kept: keep.text, dropped: drop.text });
		}
		byCwd.set(header.cwd, bucket);
	}
	for (const [cwd, bucket] of byCwd) {
		if (!fs.existsSync(cwd)) {
			report.skipped.push({ file: cwd, reason: "目录已不存在" });
			continue;
		}
		const current = readIdeas(cwd);
		const merged = [...current.items];
		const seen = new Set(merged.map(item => item.id));
		let added = 0;
		for (const item of bucket.values()) {
			if (seen.has(item.id)) continue;
			merged.push(item);
			seen.add(item.id);
			added++;
		}
		if (options.apply && added > 0) saveIdeas(cwd, merged);
		report.written.push({ cwd, added, total: merged.length });
	}
	return report;
}

// CLI: --sessions <dir> --legacy <dir> [--apply]
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
	const arg = (name: string) => {
		const index = process.argv.indexOf(`--${name}`);
		return index === -1 ? undefined : process.argv[index + 1];
	};
	const home = process.env.HOME ?? "";
	const report = migrateIdeas({
		sessionsDir: arg("sessions") ?? path.join(home, ".pi", "agent", "sessions"),
		legacyDir: arg("legacy") ?? path.join(home, ".pi-mobile", "ideas"),
		apply: process.argv.includes("--apply"),
	});
	console.log(JSON.stringify(report, null, 2));
}