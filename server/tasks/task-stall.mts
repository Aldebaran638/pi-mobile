// When a running task should keep going, ask itself once, or stop for the user.

export type StallStep = "continue" | "replan" | "pause";

/**
 * `stalled` counts consecutive rounds without a new completed item.
 * The self-check fires two rounds before the limit, so a limit of 3 keeps the old behaviour.
 */
export function stallStep(stalled: number, limit: number, replanned: boolean): StallStep {
	if (stalled >= limit) return "pause";
	// A three-round limit keeps the old behaviour: no self-check round, pause instead.
	if (limit > 3 && stalled >= limit - 2 && !replanned) return "replan";
	return "continue";
}

export const DEFAULT_STALL_LIMIT = 3;

export type ProgressRow = { id: string; status: string; proof?: string };

/**
 * Counted progress for one round: a finished item, a blocker that is no longer blocking, and a new
 * piece of evidence each count once. Rewriting text or toggling the same status cannot buy a round,
 * because every source yields a token that is only new the first time it appears.
 */
export function progressTokens(rows: readonly ProgressRow[], seenBlocked: Set<string>, counted: Set<string>): void {
	for (const row of rows) {
		if (row.status === "blocked") {
			seenBlocked.add(row.id);
			continue;
		}
		if (seenBlocked.has(row.id)) counted.add(`unblocked:${row.id}`);
		if (row.status === "done") {
			counted.add(`done:${row.id}`);
			if (row.proof) counted.add(`proof:${row.id}:${row.proof}`);
		}
	}
}

/** `mobile.taskStallRounds` in settings: how many rounds without progress before pausing. */
export function stallLimitFrom(settings: unknown): number {
	const raw = (settings as { mobile?: { taskStallRounds?: unknown } } | undefined)?.mobile?.taskStallRounds;
	return typeof raw === "number" && Number.isInteger(raw) && raw >= 3 && raw <= 20 ? raw : DEFAULT_STALL_LIMIT;
}

