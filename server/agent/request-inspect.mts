// Scoped request snapshots; previews never claim transport delivery or server receipt.
import { redact } from "../sessions/session-events.mts";

export type Environment = "host" | "container";
export interface RequestScope {
	environment: Environment;
	sessionFile: string;
}

export interface RequestSnapshot extends RequestScope {
	readonly at: string;
	readonly replyId?: string;
	readonly requestId: string;
	readonly attempt: number;
	/** sent means transport-observed, not proof that the provider received it. */
	readonly kind: "preview" | "pre-send" | "sent";
	readonly part: "system" | "messages" | "tools" | "params";
	readonly text: string;
	readonly truncated: boolean;
	/** chat is an agent-loop request seen via onPayload; compaction is a boundary marker for the separate summary stream call. */
	readonly source: "chat" | "compaction";
	/** True when the original content cannot be recovered: the text was truncated, or a summarization discarded its input. */
	readonly irreducible: boolean;
}

export interface SnapshotFilter extends RequestScope {
	requestId?: string;
	replyId?: string;
	kind?: RequestSnapshot["kind"];
}

export interface Inspection {
	record(snapshot: Omit<RequestSnapshot, "at" | "truncated" | "irreducible"> & { at?: string; irreducible?: boolean }): RequestSnapshot;
	get(scope: RequestScope, requestId: string): RequestSnapshot[];
	list(filter: SnapshotFilter): RequestSnapshot[];
	bindReply(scope: RequestScope, requestId: string, replyId: string): void;
	/** Drop captured records for one scope, or all when omitted; the session itself is untouched. Returns how many were removed. */
	clear(scope?: RequestScope): number;
	size(): number;
	/** The configured record cap; records beyond it are evicted oldest-first. */
	capacity(): number;
	/** How much unique text is held, against the worst-case budget the cap allows. */
	usage(): { entries: number; storedBytes: number; capacityBytes: number };
}

const PART_ORDER: RequestSnapshot["part"][] = ["system", "tools", "params", "messages"];
const TEXT_LIMIT = 64 * 1024;

/** Keep bounded, redacted records, with mandatory scope on every read. */
export function createInspection(limit = 400): Inspection {
	// Configuration boundary: a non-positive limit would silently discard every snapshot.
	if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid inspection limit");
	// Identical text is stored once; entries reference the shared string, so repeated system prompts
	// and tools do not multiply the memory. Bytes are counted per unique text and released on eviction.
	const sharedTexts = new Map<string, string>();
	let storedBytes = 0;
	const storeText = (text: string) => {
		if (!sharedTexts.has(text)) { sharedTexts.set(text, text); storedBytes += Buffer.byteLength(text, "utf8"); }
		return sharedTexts.get(text)!;
	};
	const releaseText = (text: string) => {
		if (entries.some((entry) => entry.text === text)) return; // another entry still holds this text
		sharedTexts.delete(text);
		storedBytes -= Buffer.byteLength(text, "utf8");
	};
	const entries: RequestSnapshot[] = [];
	return {
		record(snapshot) {
			const existing = entries.find((entry) => entry.environment === snapshot.environment
				&& entry.sessionFile === snapshot.sessionFile && entry.requestId === snapshot.requestId
				&& entry.attempt === snapshot.attempt && entry.kind === snapshot.kind && entry.part === snapshot.part);
			if (existing) return { ...existing };
			const text = redact(snapshot.text, Number.POSITIVE_INFINITY);
			const truncated = text.length > TEXT_LIMIT;
			const entry: RequestSnapshot = {
				...snapshot,
				at: snapshot.at ?? new Date().toISOString(),
				text: storeText(text.slice(0, TEXT_LIMIT)),
				truncated,
				irreducible: snapshot.irreducible ?? truncated,
			};
			entries.push(entry);
			if (entries.length > limit) {
				const evicted = entries.shift();
				if (evicted) releaseText(evicted.text);
			}
			return { ...entry };
		},
		get(scope, requestId) {
			return entries.filter((entry) => entry.environment === scope.environment
				&& entry.sessionFile === scope.sessionFile && entry.requestId === requestId)
				.map((entry) => ({ ...entry }))
				.sort((left, right) => left.attempt - right.attempt || PART_ORDER.indexOf(left.part) - PART_ORDER.indexOf(right.part));
		},
		list(filter) {
			return entries.filter((entry) => entry.environment === filter.environment && entry.sessionFile === filter.sessionFile
				&& (filter.requestId === undefined || entry.requestId === filter.requestId)
				&& (filter.replyId === undefined || entry.replyId === filter.replyId)
				&& (filter.kind === undefined || entry.kind === filter.kind))
				.map((entry) => ({ ...entry })).reverse();
		},
		bindReply(scope, requestId, replyId) {
			for (let index = 0; index < entries.length; index++) {
				const entry = entries[index];
				if (entry.environment === scope.environment && entry.sessionFile === scope.sessionFile && entry.requestId === requestId) {
					entries[index] = { ...entry, replyId };
				}
			}
		},
		clear(scope) {
			const before = entries.length;
			// The session file and its messages are never touched; only the in-memory captured records go.
			if (scope) entries.splice(0, entries.length, ...entries.filter((entry) => entry.environment !== scope.environment || entry.sessionFile !== scope.sessionFile));
			else entries.length = 0;
			for (const [text] of [...sharedTexts]) releaseText(text);
			return before - entries.length;
		},
		size() { return entries.length; },
		capacity() { return limit },
		usage() { return { entries: entries.length, storedBytes, capacityBytes: limit * TEXT_LIMIT } },
	};
}
