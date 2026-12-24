// Join by identity: the event and payload buffers evict independently.
import type { Trace, TraceEvent } from "../sessions/session-events.mts";
import type { RequestScope, RequestSnapshot } from "../agent/request-inspect.mts";

type Part = Pick<RequestSnapshot, "part" | "text" | "truncated" | "irreducible">;
type Change = { part: string; kind: "changed" | "added" | "removed" };
type TimelineStep = Omit<TraceEvent, "diff"> & { parts?: Part[]; diff?: Change[]; incomplete?: boolean; rewrite?: TraceEvent["diff"] };

export function unifiedTimeline(trace: Pick<Trace, "list">, capture: RequestSnapshot[], scope: RequestScope): TimelineStep[] {
	const groups = new Map<string, Map<number, Part[]>>();
	for (const row of capture.slice().reverse()) {
		if (row.environment !== scope.environment || row.sessionFile !== scope.sessionFile || row.source !== "chat" || row.kind !== "pre-send") continue;
		const attempts = groups.get(row.requestId) ?? new Map<number, Part[]>();
		groups.set(row.requestId, attempts);
		const parts = attempts.get(row.attempt) ?? [];
		const { part, text, truncated, irreducible } = row;
		parts.push({ part, text, truncated, irreducible });
		attempts.set(row.attempt, parts);
	}
	let previous: Part[] | undefined;
	return trace.list().reverse().map(({ diff: rewrite, ...event }) => {
		if (event.boundary !== "send") return { ...event, rewrite };
		const parts = event.requestId && event.attempt ? groups.get(event.requestId)?.get(event.attempt) : undefined;
		if (!parts || parts.length !== event.partCount || parts.some(p => p.irreducible || p.truncated)) {
			previous = undefined;
			return { ...event, parts, incomplete: true };
		}
		const diff: Change[] = [];
		if (previous) {
			const before = new Map(previous.map(p => [p.part, p.text]));
			for (const { part, text } of parts) {
				if (before.get(part) !== text) diff.push({ part, kind: before.has(part) ? "changed" : "added" });
				before.delete(part);
			}
			for (const part of before.keys()) diff.push({ part, kind: "removed" });
		}
		previous = parts;
		return { ...event, parts, diff: diff.length ? diff : undefined };
	});
}
