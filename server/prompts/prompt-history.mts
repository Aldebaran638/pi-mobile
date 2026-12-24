// Version history for prompt settings: every write records what changed, by whom, and can be restored.
import fs from "node:fs";
import path from "node:path";
import type { LayerEntry } from "./prompt-layers.mts";

export type Actor = "user" | "ai" | "external" | "restore";

export interface HistoryEntry {
	at: string;
	/** The layer file the change went to, so a restore knows where to put it back. */
	file: string;
	id: string;
	actor: Actor;
	/** null means the entry did not exist in that layer before the change. */
	before: LayerEntry | null;
	/** null means the change removed the entry. */
	after: LayerEntry | null;
}

/** One history file next to the layer file it belongs to. */
export function historyPath(layerFile: string): string {
	return path.join(path.dirname(layerFile), "prompts.history.jsonl");
}

export function appendHistory(entry: HistoryEntry): void {
	const file = historyPath(entry.file);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

/** Newest first. A torn line is skipped: the rest of the history is still usable. */
export function listHistory(layerFile: string, id?: string, limit = 50): HistoryEntry[] {
	const file = historyPath(layerFile);
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch {
		return [];
	}
	const entries: HistoryEntry[] = [];
	for (const line of raw.split("\n")) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as HistoryEntry;
			if (typeof entry.id !== "string" || typeof entry.file !== "string") continue;
			if (id !== undefined && entry.id !== id) continue;
			entries.push(entry);
		} catch {
			// Ignore a torn line.
		}
	}
	return entries.reverse().slice(0, limit);
}

/** What a layer holds right now for one setting, so a writer can refuse to overwrite a change it never saw. */
export function fingerprint(entry: LayerEntry | undefined): string {
	return entry ? JSON.stringify({ mode: entry.mode, text: entry.text }) : "absent";
}

export interface WriteOptions {
	actor?: Actor;
	/**
	 * The fingerprint the writer last saw. When the layer moved on since then the write is refused,
	 * so two phones (or a phone and the AI) cannot silently overwrite each other.
	 */
	expect?: string;
}

/** Text-level difference, one entry per changed line: enough for a phone screen, no diff engine. */
export function diffText(before: string, after: string): { removed: string[]; added: string[] } {
	// Blank lines carry no meaning for an editor diff, and an absent version would otherwise show as "- ".
	const oldLines = before.split("\n").filter((line) => line.trim());
	const newLines = after.split("\n").filter((line) => line.trim());
	const remaining = new Map<string, number>();
	for (const line of newLines) remaining.set(line, (remaining.get(line) ?? 0) + 1);
	const removed: string[] = [];
	for (const line of oldLines) {
		const count = remaining.get(line) ?? 0;
		if (count > 0) remaining.set(line, count - 1);
		else removed.push(line);
	}
	const added: string[] = [];
	for (const line of newLines) {
		const count = remaining.get(line) ?? 0;
		if (count > 0) {
			added.push(line);
			remaining.set(line, count - 1);
		}
	}
	return { removed, added };
}

/** Put one historical entry back. The caller writes it through writeLayer with actor "restore",
 * so the restore is recorded too and can itself be undone. */
export function restoreTarget(entry: HistoryEntry): { file: string; id: string; before: LayerEntry | null } {
	return { file: entry.file, id: entry.id, before: entry.before };
}