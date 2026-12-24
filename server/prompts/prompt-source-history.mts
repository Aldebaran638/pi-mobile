// Version history for edits to source files (AGENTS.md, SYSTEM.md, ...). The history lives in the agent
// directory, never next to the project file, and a restore goes through the same atomic write.
import fs from "node:fs";
import path from "node:path";

export interface SourceEdit {
	at: string;
	/** Absolute path of the edited file. */
	file: string;
	/** Catalog id of the source, so the screen can group by it. */
	id: string;
	actor: "user" | "restore";
	/** Content before and after; an empty string means the file did not exist yet. */
	before: string;
	after: string;
}

export function sourceHistoryPath(agentDir: string): string {
	return path.join(agentDir, "prompts-source-history.jsonl");
}

/** Write through a sibling file and rename, so a failed write never truncates the file being edited. */
export function writeFileAtomic(file: string, text: string): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tmp = `${file}.tmp`;
	try {
		fs.writeFileSync(tmp, text);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// A leftover temporary file is harmless.
		}
		throw error;
	}
}

export function recordSourceEdit(agentDir: string, edit: Omit<SourceEdit, "at"> & { at?: string }): SourceEdit {
	const entry: SourceEdit = { at: edit.at ?? new Date().toISOString(), ...edit };
	fs.mkdirSync(agentDir, { recursive: true });
	fs.appendFileSync(sourceHistoryPath(agentDir), `${JSON.stringify(entry)}\n`);
	return entry;
}

/** Newest first; a torn line is skipped so one bad write does not hide the rest. */
export function listSourceHistory(agentDir: string, id?: string, limit = 20): SourceEdit[] {
	let raw: string;
	try {
		raw = fs.readFileSync(sourceHistoryPath(agentDir), "utf8");
	} catch {
		return [];
	}
	const entries: SourceEdit[] = [];
	for (const line of raw.split("\n")) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as SourceEdit;
			if (typeof entry.file !== "string" || typeof entry.before !== "string") continue;
			if (id !== undefined && entry.id !== id) continue;
			entries.push(entry);
		} catch {
			// Ignore a torn line.
		}
	}
	return entries.reverse().slice(0, limit);
}

/** Put a historical version back. The restore is recorded too, so it can itself be undone. */
export function restoreSource(agentDir: string, entry: SourceEdit): void {
	writeFileAtomic(entry.file, entry.before);
	recordSourceEdit(agentDir, { file: entry.file, id: entry.id, actor: "restore", before: entry.after, after: entry.before });
}