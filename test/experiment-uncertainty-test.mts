// The fixed-sample offline regression: with a deterministic set of run results, verify the aggregation
// (the detection rate), the sample size, and the ratio uncertainty (the 95% interval) against
// hand-computed values. This is the offline half of U280958; the real qwen-lan runs are a separate step.
import assert from "node:assert/strict";
import { detectionRate, type RunResult } from "../server/experiment-interleave.mts";
import { proportionInterval } from "../server/experiment-uncertainty.mts";

function near(a: number, b: number, eps = 1e-6): boolean {
	return Math.abs(a - b) < eps;
}

// A fixed sample: 2 detections over 4 launched. The rate is 0.5, n is 4, and the interval is [0.01, 0.99].
{
	const results: RunResult[] = [
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
	];
	const s = detectionRate(results);
	assert.equal(s.detections, 2, "the aggregation counts two detections");
	assert.equal(s.launched, 4, "the sample size is the four launched runs");
	const iv = proportionInterval(s.detections, s.launched)!;
	assert.equal(iv.value, 0.5, "the rate is 0.5");
	assert.equal(iv.n, 4, "the interval carries the sample size");
	assert.ok(near(iv.lower, 0.01), `the lower bound is 0.01 (got ${iv.lower})`);
	assert.ok(near(iv.upper, 0.99), `the upper bound is 0.99 (got ${iv.upper})`);
}

// A fixed sample with one detection over four launched: the interval clamps at 0.
{
	const s = detectionRate([
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
		{ group: "A", outcome: "completed", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
	]);
	const iv = proportionInterval(s.detections, s.launched)!;
	assert.equal(iv.value, 0.25, "the rate is 0.25");
	assert.ok(near(iv.lower, 0), `the lower bound clamps at 0 (got ${iv.lower})`);
	assert.ok(near(iv.upper, 0.674352), `the upper bound is 0.674352 (got ${iv.upper})`);
}

// A fixed sample with no detections: the interval collapses to 0.
{
	const s = detectionRate([
		{ group: "A", outcome: "completed", startVerified: true },
		{ group: "B", outcome: "completed", startVerified: true },
	]);
	const iv = proportionInterval(s.detections, s.launched)!;
	assert.equal(iv.value, 0);
	assert.ok(near(iv.lower, 0) && near(iv.upper, 0), "with no detections the interval is [0, 0]");
}

// A fixed sample with all detections: the interval collapses to 1.
{
	const s = detectionRate([
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "detected", startVerified: true },
	]);
	const iv = proportionInterval(s.detections, s.launched)!;
	assert.equal(iv.value, 1);
	assert.ok(near(iv.lower, 1) && near(iv.upper, 1), "with all detections the interval is [1, 1]");
}

// Nothing launched: no interval, and the summary has no rate.
{
	const s = detectionRate([]);
	assert.equal(s.detectionRate, undefined, "no rate when nothing launched");
	assert.equal(proportionInterval(0, 0), undefined, "no interval when nothing launched");
}

// An unlaunched run does not enter the sample size.
{
	const s = detectionRate([
		{ group: "A", outcome: "detected", startVerified: true },
		{ group: "B", outcome: "unlaunched", startVerified: false },
	]);
	assert.equal(s.launched, 1, "the unlaunched run is not in the sample");
	const iv = proportionInterval(s.detections, s.launched)!;
	assert.equal(iv.n, 1, "the interval carries the one launched run");
	assert.ok(near(iv.value, 1) && near(iv.lower, 1) && near(iv.upper, 1), "1 over 1 is a certain detection");
}

console.log("PASS experiment uncertainty: fixed samples verify the aggregation, the sample size, and the ratio interval against hand-computed values");
