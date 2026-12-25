// Fast sidebar metadata: read only the header, the start of the transcript and the tail,
// never the whole session file (large sessions can be hundreds of MB).
import fs from "node:fs/promises";
import path from "node:path";

const HEAD_SCAN_LIMIT = 8 * 1024 * 1024;
const TAIL_READ_SIZE = 256 * 1024;
const CHUNK_SIZE = 256 * 1024;

type SessionHeader = {type: "session"; id: string; timestamp?: string; cwd?: string; parentSession?: string};
type SessionEntry = {type: string; timestamp?: string; name?: string; message?: {role?: string; timestamp?: number; content?: unknown}};

export type RecentSessionInfo = {
	path: string;
	id: string;
	cwd: string;
	name?: string;
	parentSessionPath?: string;
	created: Date;
	modified: Date;
	messageCount: number;
	firstMessage: string;
	allMessagesText: string;
};

function isSession(value: unknown): value is SessionHeader {
	return !!value && typeof value === "object" && (value as {type?: unknown}).type === "session" && typeof (value as {id?: unknown}).id === "string";
}

function entryText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap(block => block && typeof block === "object" && (block as {type?: unknown}).type === "text" && typeof (block as {text?: unknown}).text === "string"
			? [(block as {text: string}).text]
			: [])
		.join("\n");
}

function messageActivity(entry: SessionEntry): number | undefined {
	const message = entry.message;
	if (!message || (message.role !== "user" && message.role !== "assistant")) return undefined;
	if (typeof message.timestamp === "number") return message.timestamp;
	const parsed = entry.timestamp ? Date.parse(entry.timestamp) : NaN;
	return Number.isNaN(parsed) ? undefined : parsed;
}

function parseLine(line: string): SessionEntry | undefined {
	if (!line.trim()) return undefined;
	try {
		const value: unknown = JSON.parse(line);
		return value && typeof value === "object" ? value as SessionEntry : undefined;
	} catch { return undefined; }
}

async function readRange(file: string, position: number, length: number): Promise<Buffer> {
	const handle = await fs.open(file, "r");
	try {
		const buffer = Buffer.allocUnsafe(length);
		const {bytesRead} = await handle.read(buffer, 0, length, position);
		return buffer.subarray(0, bytesRead);
	} finally { await handle.close(); }
}

async function readRecentSession(file: string, size: number, mtime: Date): Promise<RecentSessionInfo | null> {
	const head = await readRange(file, 0, Math.min(size, CHUNK_SIZE));
	const headerEnd = head.indexOf(10);
	const headerLine = (headerEnd < 0 ? head : head.subarray(0, headerEnd)).toString("utf8");
	let header: SessionHeader | undefined;
	try { const parsed: unknown = JSON.parse(headerLine); if (isSession(parsed)) header = parsed; } catch { return null; }
	if (!header) return null;

	let firstMessage = "";
	let name: string | undefined;
	let lastActivity: number | undefined;

	const scan = async (start: number, end: number, skipPartial: boolean) => {
		let carry = "";
		let position = start;
		while (position < end) {
			const buffer = await readRange(file, position, Math.min(CHUNK_SIZE, end - position));
			if (!buffer.length) break;
			const first = position === start;
			position += buffer.length;
			let text = carry + buffer.toString("utf8");
			if (skipPartial && first) {
				const firstNewline = text.indexOf("\n");
				if (firstNewline < 0) { carry = ""; continue; }
				text = text.slice(firstNewline + 1);
			}
			const lines = text.split("\n");
			carry = lines.pop() ?? "";
			for (const line of lines) {
				const entry = parseLine(line);
				if (!entry) continue;
				if (entry.type === "session_info") {
					const next = typeof entry.name === "string" ? entry.name.trim() : "";
					name = next || undefined;
					continue;
				}
				if (entry.type !== "message") continue;
				const activity = messageActivity(entry);
				if (activity !== undefined) lastActivity = Math.max(lastActivity ?? 0, activity);
				if (!firstMessage && entry.message?.role === "user") {
					const content = entryText(entry.message.content).trim();
					if (content) firstMessage = content;
				}
			}
		}
		// A complete trailing line without a final newline still counts.
		const entry = parseLine(carry);
		if (entry) {
			if (entry.type === "session_info") {
				const next = typeof entry.name === "string" ? entry.name.trim() : "";
				if (next) name = next;
			} else if (entry.type === "message") {
				const activity = messageActivity(entry);
				if (activity !== undefined) lastActivity = Math.max(lastActivity ?? 0, activity);
				if (!firstMessage && entry.message?.role === "user") {
					const content = entryText(entry.message.content).trim();
					if (content) firstMessage = content;
				}
			}
		}
	};

	if (size <= HEAD_SCAN_LIMIT) {
		await scan(0, size, false);
	} else {
		await scan(0, HEAD_SCAN_LIMIT, false);
		const tailStart = Math.max(HEAD_SCAN_LIMIT, size - TAIL_READ_SIZE);
		await scan(tailStart, size, tailStart > 0);
	}

	const headerTime = header.timestamp ? Date.parse(header.timestamp) : NaN;
	const modified = lastActivity && lastActivity > 0
		? new Date(lastActivity)
		: !Number.isNaN(headerTime) ? new Date(headerTime) : mtime;
	return {
		path: file,
		id: header.id,
		cwd: typeof header.cwd === "string" ? header.cwd : "",
		name,
		parentSessionPath: typeof header.parentSession === "string" ? header.parentSession : undefined,
		created: new Date(!Number.isNaN(headerTime) ? headerTime : mtime),
		modified,
		messageCount: 0,
		firstMessage: firstMessage || "(no messages)",
		allMessagesText: "",
	};
}

/** List the newest sessions by file mtime, reading only bounded chunks from each file. */
export async function listRecentSessionInfos(sessionsDir: string, limit: number): Promise<RecentSessionInfo[]> {
	let dirs: string[];
	try {
		dirs = (await fs.readdir(sessionsDir, {withFileTypes: true}))
			.filter(entry => entry.isDirectory() || entry.isSymbolicLink())
			.map(entry => path.join(sessionsDir, entry.name));
	} catch { return []; }
	const files: {path: string; mtime: Date}[] = [];
	for (const dir of dirs) {
		try {
			for (const file of await fs.readdir(dir)) {
				if (!file.endsWith(".jsonl")) continue;
				const full = path.join(dir, file);
				try { files.push({path: full, mtime: (await fs.stat(full)).mtime}); } catch { /* disappeared */ }
			}
		} catch { /* unreadable directory */ }
	}
	files.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
	const candidates = files.slice(0, Math.max(1, limit * 2));
	const infos: RecentSessionInfo[] = [];
	let next = 0;
	const worker = async () => {
		while (next < candidates.length) {
			const item = candidates[next++];
			try {
				const info = await readRecentSession(item.path, (await fs.stat(item.path)).size, item.mtime);
				if (info) infos.push(info);
			} catch { /* unreadable file */ }
		}
	};
	await Promise.all(Array.from({length: Math.min(10, candidates.length)}, worker));
	return infos
		.sort((a, b) => b.modified.getTime() - a.modified.getTime())
		.slice(0, limit);
}
