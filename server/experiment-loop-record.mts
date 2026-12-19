// The loop-detection record: the original decision, the rule version that produced it, and the hit
// fragment (the tool-call sequence that triggered it), saved together so the same evidence can be
// re-judged offline under a different rule and the two decisions shown side by side. The record is kept
// even when a run ended abnormally, and a recovery whose result is uncertain is marked as such rather
// than assumed. Saving is bounded: when the store is full the record is not written and the shortage is
// reported, never silently dropped.
import { LoopDetector, type ToolCallFingerprint, type LoopDetection } from "./experiment-loop.mts";

/** The rule that produced a detection, versioned so a re-judgement can name what changed. */
export interface DetectionRule {
	version: string;
	threshold: number;
}

/** One saved detection: the original decision, the rule, and the evidence fragment. */
export interface DetectionRecord {
	runId: string;
	decision: LoopDetection;
	rule: DetectionRule;
	/** The tool-call sequence that led to the decision, in order. */
	fragment: ToolCallFingerprint[];
	createdAt: number;
	/** Set when the run ended abnormally; the decision still stands but the run is not clean. */
	abnormalExit?: boolean;
	/** Set when a recovery of this run's scene is uncertain; the record is kept, the recovery is not assumed. */
	uncertainRecovery?: boolean;
}

/** The result of re-judging a saved fragment under a (possibly different) rule. */
export interface Rejudgement {
	original: LoopDetection;
	rerun: LoopDetection;
	originalRule: DetectionRule;
	rerunRule: DetectionRule;
	/** True when the two decisions agree on whether a loop was detected. */
	agrees: boolean;
}

/** Re-run the detector over a saved fragment under a given rule, reproducing the decision. */
export function rejudge(fragment: ToolCallFingerprint[], rule: DetectionRule): LoopDetection {
	const detector = new LoopDetector();
	let decision: LoopDetection = { loop: false, shape: "none", repeats: 0, unit: [] };
	for (const call of fragment) decision = detector.observe({ kind: "tool", call }, rule.threshold);
	return decision;
}

/** Re-judge a saved record's fragment under a new rule and compare the two decisions side by side. */
export function rejudgeRecord(record: DetectionRecord, newRule: DetectionRule): Rejudgement {
	const rerun = rejudge(record.fragment, newRule);
	return {
		original: record.decision,
		rerun,
		originalRule: record.rule,
		rerunRule: newRule,
		agrees: record.decision.loop === rerun.loop,
	};
}

export interface StoreResult {
	saved: boolean;
	/** True when the store was full and the record was not written. */
	capacityShort: boolean;
}

/**
 * A bounded store for detection records. It keeps at most `capacity` records; when it is full a new
 * record is not written and the shortage is reported, so a record is never silently dropped.
 */
export class DetectionStore {
	private records: DetectionRecord[] = [];
	private readonly capacity: number;

	constructor(capacity: number) {
		this.capacity = capacity;
	}

	save(record: DetectionRecord): StoreResult {
		if (this.records.length >= this.capacity) return { saved: false, capacityShort: true };
		this.records.push(record);
		return { saved: true, capacityShort: false };
	}

	all(): DetectionRecord[] {
		return this.records.map((r) => ({ ...r }));
	}

	get(runId: string): DetectionRecord | undefined {
		const found = this.records.find((r) => r.runId === runId);
		return found ? { ...found } : undefined;
	}
}
