// The interleaved two-group run schedule and its detection rate. Two groups run serially but
// interleaved (A1, B1, A2, B2, ...), so neither group monopolises the serial queue and their results are
// comparable. Each run keeps its starting-point verification and its outcome. The detection rate is the
// detections divided by the runs that actually launched; the four other outcomes (failed to start,
// interrupted, never launched, and still incomplete) are counted separately and are never folded into a
// normal completion, so an unobserved result is not presented as a clean run.

/** The outcome of one run, once it has been observed. */
export type RunOutcome = "detected" | "completed" | "failed" | "interrupted" | "unlaunched" | "incomplete";

/** One run slot in the interleaved schedule. */
export interface RunSlot {
	group: string;
	index: number;
}

/** The interleaved schedule of two groups, each with `count` runs. */
export function interleave(groupA: string, groupB: string, count: number): RunSlot[] {
	const slots: RunSlot[] = [];
	for (let i = 0; i < count; i++) {
		slots.push({ group: groupA, index: i });
		slots.push({ group: groupB, index: i });
	}
	return slots;
}

/** The observed result of one run, with its starting-point verification. */
export interface RunResult {
	group: string;
	outcome: RunOutcome;
	/** The starting-point verification that ran before the run; false when the start was not verified. */
	startVerified: boolean;
	/** The reason an interrupted or failed run stopped, when there is one. */
	reason?: string;
}

/** The detection-rate summary for a set of observed run results. */
export interface DetectionSummary {
	/** The runs that actually launched (every outcome except unlaunched). */
	launched: number;
	/** The runs where a loop was detected. */
	detections: number;
	/** detections / launched, or undefined when nothing launched. */
	detectionRate: number | undefined;
	/** The four non-completion outcomes, counted separately. */
	failed: number;
	interrupted: number;
	unlaunched: number;
	incomplete: number;
	/** The runs that finished without a loop; the only outcome counted as a normal completion. */
	completed: number;
}

/**
 * Summarise a set of run results. The detection rate is the detections over the launched runs; an
 * unlaunched run is not launched and does not count in the denominator. Failed, interrupted and
 * incomplete runs are counted in their own columns and are never folded into completed, so an unobserved
 * result is not presented as a clean run.
 */
export function detectionRate(results: RunResult[]): DetectionSummary {
	let launched = 0;
	let detections = 0;
	let failed = 0;
	let interrupted = 0;
	let unlaunched = 0;
	let incomplete = 0;
	let completed = 0;
	for (const r of results) {
		switch (r.outcome) {
			case "unlaunched":
				unlaunched += 1;
				break;
			case "detected":
				launched += 1;
				detections += 1;
				break;
			case "completed":
				launched += 1;
				completed += 1;
				break;
			case "failed":
				launched += 1;
				failed += 1;
				break;
			case "interrupted":
				launched += 1;
				interrupted += 1;
				break;
			case "incomplete":
				launched += 1;
				incomplete += 1;
				break;
		}
	}
	return {
		launched,
		detections,
		detectionRate: launched === 0 ? undefined : detections / launched,
		failed,
		interrupted,
		unlaunched,
		incomplete,
		completed,
	};
}
