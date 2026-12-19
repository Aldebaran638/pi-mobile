// Wire the first loop detector and a non-looping evaluator onto the lab extension's relay. The
// extension writes one observation per tool call, consultation and termination; both consumers read
// the same relay. The loop detector turns the tool-call observations into a loop verdict; the
// evaluator turns them into a usage summary with no loop decision. A disabled extension writes no
// relay, so both see nothing; a corrupt line is skipped, not thrown; the relay is append-only, so a
// reconnecting reader continues from every earlier line; and a re-pinned version is the one read back.
import fs from "node:fs";
import type { LabObservation } from "./lab-extension.mts";
import { parseObservation } from "./lab-extension.mts";
import type { LoopDetection } from "./experiment-loop.mts";
import type { LoopDetector } from "./experiment-loop.mts";

/** Read a relay file into observations in order; a missing or empty relay is an empty list. */
export function relayObservations(relayPath: string): LabObservation[] {
	if (!fs.existsSync(relayPath)) return [];
	const text = fs.readFileSync(relayPath, "utf8").trim();
	if (!text) return [];
	return text.split("\n").map((line) => parseObservation(line));
}

/**
 * Feed a relay's tool-call observations into an existing loop detector and return its latest
 * verdict. Consultations, terminations and corrupt lines are not tool calls, so they are skipped —
 * they carry no loop evidence. The detector is stateful and owned by the caller; this only drives it.
 */
export function feedRelayToDetector(observations: LabObservation[], detector: LoopDetector, threshold = 3): LoopDetection {
	let latest: LoopDetection = { loop: false, shape: "none", repeats: 0, unit: [] };
	for (const obs of observations) {
		if (obs.kind === "tool") latest = detector.observe({ kind: "tool", call: obs.call }, threshold);
	}
	return latest;
}

/** The summary a non-looping monitor/evaluator reports for a run: counts and cost, no loop verdict. */
export interface RunEvaluation {
	/** How many tool calls the model made. */
	toolCalls: number;
	/** The summed duration of the tool calls that reported one; 0 when none did. */
	totalDurationMs: number;
	/** How many designer consultations the model made. */
	consults: number;
	/** How many observations recorded an error (a failed tool call or a failed consultation). */
	errors: number;
	/** The termination marker, when the run settled; null while it is still running. */
	settled: { aborted: boolean } | null;
}

/** Evaluate a relay into a usage summary. Corrupt lines are counted nowhere and never crash it. */
export function evaluateRelay(observations: LabObservation[]): RunEvaluation {
	const result: RunEvaluation = { toolCalls: 0, totalDurationMs: 0, consults: 0, errors: 0, settled: null };
	for (const obs of observations) {
		if (obs.kind === "tool") {
			result.toolCalls++;
			if (typeof obs.durationMs === "number") result.totalDurationMs += obs.durationMs;
			if (obs.call.isError) result.errors++;
		} else if (obs.kind === "consult") {
			result.consults++;
			if (obs.isError) result.errors++;
		} else if (obs.kind === "settled") {
			result.settled = { aborted: obs.aborted };
		}
	}
	return result;
}
