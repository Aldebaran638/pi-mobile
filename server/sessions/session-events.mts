// One trace of what happened around a turn: which boundary, who acted, whether it observed, rewrote,
// refused or failed. Values are redacted before they are stored, and the trace keeps only recent events.

export type Boundary = "input" | "session-start" | "context" | "send" | "response" | "tool" | "task" | "end";

/** What a handler did at this boundary. A handler that only looked is not the same as one that changed the value. */
export type Effect = "observe" | "rewrite" | "reject" | "error";

export interface TraceEvent {
	requestId?: string;
	attempt?: number;
	partCount?: number;
	at: string;
	boundary: Boundary;
	/** The handler, extension, or Mobile module that acted, in registration order for the same boundary. */
	actor: string;
	effect: Effect;
	/** Short, already redacted text: what changed, what was refused, what failed. */
	summary: string;
	/** Only set when the value actually changed. */
	diff?: { before: string; after: string };
}

const SECRET_PATTERNS: RegExp[] = [
	/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/g,
	/\bsk-[A-Za-z0-9-]{8,}/g,
	/["']?\b(api[_-]?key|token|secret|password)\b["']?\s*[:=]\s*["']?([^\s"',}]{6,})["']?/gi,
];

/** Remove credentials and cap the length, so a trace never becomes a copy of the conversation. */
export function redact(text: string, limit = 400): string {
	let out = text;
	for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, () => "[redacted]");
	return out.length > limit ? `${out.slice(0, limit)}…` : out;
}

export interface Trace {
	record(event: Omit<TraceEvent, "at"> & { at?: string }): TraceEvent;
	/** Newest first; filters are exact matches. */
	list(filter?: { boundary?: Boundary; effect?: Effect; actor?: string }): TraceEvent[];
	size(): number;
}

/** Bounded in memory: the trace is a debugging aid, never a history of the conversation. */
export function createTrace(limit = 200): Trace {
	const events: TraceEvent[] = [];
	return {
		record(event) {
			const diff = event.diff
				? { before: redact(event.diff.before), after: redact(event.diff.after) }
				: undefined;
			const entry: TraceEvent = {
				at: event.at ?? new Date().toISOString(),
				requestId: event.requestId, attempt: event.attempt, partCount: event.partCount,
				boundary: event.boundary,
				actor: event.actor,
				effect: event.effect,
				summary: redact(event.summary),
				...(diff ? { diff } : {}),
			};
			events.push(entry);
			// Drop the oldest entries instead of growing without bound.
			if (events.length > limit) events.splice(0, events.length - limit);
			return entry;
		},
		list(filter = {}) {
			return events
				.filter((event) => (filter.boundary === undefined || event.boundary === filter.boundary)
					&& (filter.effect === undefined || event.effect === filter.effect)
					&& (filter.actor === undefined || event.actor === filter.actor))
				.slice()
				.reverse();
		},
		size() {
			return events.length;
		},
	};
}