// Verify the interleaved schedule and detection rate: interleave produces A1, B1, A2, B2 ...; the
// detection rate is the detections over the launched runs; an unlaunched run is not in the denominator;
// failed, interrupted and incomplete runs are counted separately and never folded into completed; an
// empty or all-unlaunched set has no detection rate.
import assert from "node:assert/strict";
import { interleave, detectionRate, type RunResult } from "../server/experiment-interleave.mts";

// The schedule interleaves the two groups, one run of each per round.
{
	const slots = interleave("A", "B", 3);
	assert.deepEqual(slots, [
		{ group: "A", index: 0 },
		{ group: "B", index: 0 },
		{ group: "A", index: 1 },
		{ group: "B", index: 1 },
		{ group: "A", index: 2 },
		{ group: "B", index: 2 },
	], "the runs alternate A, B, A, B, ...");
	assert.equal(slots.length, 6);
}

// The detection rate is the detections over the launched runs.
{
	const results: RunResult[] = [
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
	];
	const s = detectionRate(results);
	assert.equal(s.launched, 4, "all four launched");
	assert.equal(s.detections, 2, "two were detected");
	assert.equal(s.detectionRate, 0.5, "the rate is detections over launched");
	assert.equal(s.completed, 2);
	assert.equal(s.failed, 0);
	assert.equal(s.interrupted, 0);
	assert.equal(s.incomplete, 0);
	assert.equal(s.unlaunched, 0);
}

// An unlaunched run is not in the denominator.
{
	const results: RunResult[] = [
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "unlaunched", startVerified: false },
		{ group: "A", outcome: "completed", startVerified: true },
	];
	const s = detectionRate(results);
	assert.equal(s.launched, 2, "the unlaunched run is not launched");
	assert.equal(s.detections, 1);
	assert.equal(s.detectionRate, 0.5, "the rate is over the two launched runs");
	assert.equal(s.unlaunched, 1);
}

// Failed, interrupted and incomplete are counted separately, never folded into completed.
{
	const results: RunResult[] = [
		{ group: "A", outcome: "failed", startVerified: false, reason: "起点核对失败" },
		{ group: "B", outcome: "interrupted", startVerified: true, reason: "人工停止" },
		{ group: "A", outcome: "incomplete", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
	];
	const s = detectionRate(results);
	assert.equal(s.launched, 4, "all four launched");
	assert.equal(s.failed, 1);
	assert.equal(s.interrupted, 1);
	assert.equal(s.incomplete, 1, "the incomplete run is its own column");
	assert.equal(s.completed, 1, "only the clean run is a completion");
	assert.equal(s.detections, 0);
	assert.equal(s.detectionRate, 0, "no detections, rate zero");
}

// Nothing launched means no detection rate.
{
	const s = detectionRate([]);
	assert.equal(s.detectionRate, undefined, "an empty set has no rate");
	const allUnlaunched = detectionRate([{ group: "A", outcome: "unlaunched", startVerified: false }]);
	assert.equal(allUnlaunched.detectionRate, undefined, "all-unlaunched has no rate");
	assert.equal(allUnlaunched.launched, 0);
}

console.log("PASS experiment interleave: A/B alternation, rate over launched, unlaunched excluded, separate outcome columns, no rate when nothing launched");
