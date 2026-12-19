// The first loop detector: an independent observer over a run's event stream that recognises the two
// loop shapes an agent falls into. A consecutive repeat is the same tool, with the same parameters and
// the same result, happening again and again. A cross-tool cycle is a fixed pattern of different tools
// repeating (for example grep, then a no-op task update, then grep again) without the task advancing.
// The detector weighs parameters, results and task progress: different arguments or a different result
// is progress, not a repeat, and a task board that actually advances resets the suspicion. A normal
// wait is not a tool call and does not count toward a loop. When the detector fires, the caller stops
// new tool and model calls for that run; the detector only reports, it never edits the model's answers.

/** The fingerprint of one tool call: which tool, with which parameters, producing which result. */
export interface ToolCallFingerprint {
	tool: string;
	/** A stable hash of the call's parameters; different arguments mean a different call. */
	argsHash: string;
	/** A stable hash of the call's result; a different result is progress, not a repeat. */
	resultHash: string;
}

export interface ToolCallEvent {
	kind: "tool";
	call: ToolCallFingerprint;
}

/** A task board change; whether the task actually advanced decides if it resets the suspicion. */
export interface TaskProgressEvent {
	kind: "task";
	advanced: boolean;
}

/** A normal wait; it is not a tool call and does not count toward a loop. */
export interface WaitEvent {
	kind: "wait";
}

export type DetectorEvent = ToolCallEvent | TaskProgressEvent | WaitEvent;

/** The result of a detection: whether a loop was recognised and which shape. */
export interface LoopDetection {
	loop: boolean;
	shape: "none" | "consecutive-repeat" | "cross-tool-cycle";
	/** How many times the repeated unit occurred when a loop was recognised. */
	repeats: number;
	/** The fingerprint of the repeated unit, for the evidence. */
	unit: ToolCallFingerprint | ToolCallFingerprint[];
}

/**
 * An independent loop detector. It keeps a window of tool-call fingerprints and, on each new event,
 * decides whether the run has looped. A task that actually advances resets the suspicion; a wait is
 * ignored; a different result or different arguments is progress. It only reports; the caller decides
 * to stop the run.
 */
export class LoopDetector {
	private calls: ToolCallFingerprint[] = [];

	/** Observe one event and return the current detection. */
	observe(event: DetectorEvent, threshold = 3): LoopDetection {
		if (event.kind === "tool") {
			this.calls.push(event.call);
		} else if (event.kind === "task" && event.advanced) {
			// Real progress: the agent is moving, so the suspicion resets.
			this.calls = [];
			return { loop: false, shape: "none", repeats: 0, unit: [] };
		}
		// A wait (and a no-op task change) is not a tool call; it does not count toward a loop.
		return this.detect(threshold);
	}

	private detect(threshold: number): LoopDetection {
		const n = this.calls.length;
		if (n < threshold) return { loop: false, shape: "none", repeats: 0, unit: [] };
		// Consecutive repeat: the last `threshold` calls are all the same fingerprint.
		const last = this.calls[n - threshold];
		if (this.calls.slice(n - threshold).every((c) => sameCall(c, last))) {
			return { loop: true, shape: "consecutive-repeat", repeats: threshold, unit: last };
		}
		// Cross-tool cycle: the recent calls are a repeating unit of length L, for some L >= 2.
		for (let L = 2; L <= Math.floor(n / 2); L++) {
			const unit = this.calls.slice(n - L);
			const period = this.calls.slice(n - 2 * L, n - L);
			if (unit.length === L && period.length === L && unit.every((c, i) => sameCall(c, period[i]))) {
				return { loop: true, shape: "cross-tool-cycle", repeats: Math.floor(n / L), unit };
			}
		}
		return { loop: false, shape: "none", repeats: 0, unit: [] };
	}
}

function sameCall(a: ToolCallFingerprint, b: ToolCallFingerprint): boolean {
	return a.tool === b.tool && a.argsHash === b.argsHash && a.resultHash === b.resultHash;
}
