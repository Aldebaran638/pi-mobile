// The independent evaluation model: score every dimension with a basis, record the model version,
// and keep the result apart from the program judgment and the human choice. A failed or incomplete
// evaluation is marked failed with no score, never faked as a low one. Disagreement is the spread of
// the scores that were actually produced.
import assert from "node:assert/strict";
import { evaluateArtifact, disagreement, evaluationFingerprint, type EvaluationDimension } from "../server/lab-evaluation.mts";

const dimensions: EvaluationDimension[] = [
	{ name: "功能正确性", max: 5 },
	{ name: "布局", max: 5 },
];
const model = "fixture-judge-1";

// A working evaluator scores both dimensions; the result is done, each with a basis, and the judge is recorded.
const done = await evaluateArtifact("artifact-alpha", async () => ({
	"功能正确性": { score: 4, basis: "the counter increments and no console error" },
	"布局": { score: 3, basis: "fits the width but the margin is tight" },
}), { dimensions, modelVersion: model });
assert.equal(done.status, "done");
assert.equal(done.scores.length, 2);
for (const s of done.scores) assert.ok(s.basis.length > 0, `every score carries a basis (${s.dimension})`);
assert.equal(done.modelVersion, model, "the judge version is recorded");
assert.ok(done.at.length > 0, "the evaluation time is recorded");

// A failed evaluator throws; the result is failed with no scores, never a zero that looks like a bad artifact.
const failed = await evaluateArtifact("artifact-beta", async () => { throw new Error("judge timed out"); }, { dimensions, modelVersion: model });
assert.equal(failed.status, "failed");
assert.equal(failed.scores.length, 0, "a failed evaluation carries no scores");
assert.match(failed.error ?? "", /judge timed out/);
assert.equal(failed.modelVersion, model);

// An incomplete evaluator that skips a required dimension is failed, not filled with a zero.
const incomplete = await evaluateArtifact("artifact-gamma", async () => ({
	"功能正确性": { score: 5, basis: "works" },
}), { dimensions, modelVersion: model });
assert.equal(incomplete.status, "failed", "skipping a dimension is a failure, not a low score");
assert.match(incomplete.error ?? "", /布局/, "the missing dimension is named");

// Disagreement is the spread of the scores actually produced; a failed evaluation contributes none.
const other = await evaluateArtifact("artifact-alpha", async () => ({
	"功能正确性": { score: 5, basis: "a different judge ran" },
	"布局": { score: 5, basis: "a different judge ran" },
}), { dimensions, modelVersion: "fixture-judge-2" });
const spread = disagreement([done, other, failed]);
assert.equal(spread.distinct, 3, "the distinct scores are 3, 4 and 5");
assert.equal(spread.spread, 2, "the spread is the gap between the highest (5) and lowest (3) produced");
// A failed evaluation alone produces no scores.
assert.deepEqual(disagreement([failed]), { distinct: 0, spread: 0 });

// The fingerprint dedupes a repeated scoring of the same artifact and separates a different judge.
assert.equal(evaluationFingerprint(done), evaluationFingerprint(done), "the same result has the same fingerprint");
assert.notEqual(evaluationFingerprint(done), evaluationFingerprint(other), "a different judge or score changes the fingerprint");

console.log("PASS lab evaluation: per-dimension scores with basis, judge version, failed-not-zero, disagreement spread, fingerprint");
