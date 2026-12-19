// Verify the unified test set: it bundles a starting project, tasks, a repeat count and a scoring
// standard under a version; two groups bound to the same version share it; a group on a different
// version or a different starting project does not (version drift); and a failed run keeps its working
// directory and artifact path instead of being cleaned.
import assert from "node:assert/strict";
import type { SavepointWorkspace } from "../server/experiment-savepoint.mts";
import { establishTestSet, groupUsesTestSet, preserveFailedRun, type TestSetTask } from "../server/lab-testset.mts";

function workspace(files: { rel: string; size: number; sha256: string }[]): SavepointWorkspace {
	return { cwd: "/work", files };
}
const startingPoint = workspace([
	{ rel: "src/main.js", size: 120, sha256: "aaaa" },
	{ rel: "test/main.test.js", size: 80, sha256: "bbbb" },
]);
const tasks: TestSetTask[] = [
	{ id: "t1", prompt: "Add input validation to parseInput.", criterion: "parseInput rejects non-numeric input with a thrown error." },
	{ id: "t2", prompt: "Make the export deterministic.", criterion: "two runs of export produce byte-identical output." },
];
const standard = { dimensions: ["correctness", "determinism"], passRule: "every dimension is met by the recorded evidence" };
const testSet = establishTestSet({ version: "v1", startingPoint, tasks, repeatCount: 3, standard });

assert.equal(testSet.version, "v1");
assert.equal(testSet.repeatCount, 3, "the repeat count is fixed on the test set");
assert.equal(testSet.tasks.length, 2, "the test set carries its tasks");
assert.deepEqual(testSet.standard.dimensions, ["correctness", "determinism"], "the scoring standard is recorded");

// Two groups bound to the same version share the test set.
assert.equal(groupUsesTestSet({ startingPoint, version: "v1" }, testSet), true, "a group on the same version and project uses the test set");
assert.equal(groupUsesTestSet({ startingPoint, version: "v1" }, testSet), true, "the second group uses the same test set");

// A different version is a version drift: the group does not share the test set.
assert.equal(groupUsesTestSet({ startingPoint, version: "v2" }, testSet), false, "a group on another version is a version drift");

// A different starting project (one file differs) is also not the same test set.
const otherProject = workspace([
	{ rel: "src/main.js", size: 121, sha256: "cccc" },
	{ rel: "test/main.test.js", size: 80, sha256: "bbbb" },
]);
assert.equal(groupUsesTestSet({ startingPoint: otherProject, version: "v1" }, testSet), false, "a group from a different starting project does not share the test set");

// A failed run keeps its working directory and artifact path for inspection.
const preserved = preserveFailedRun("/runs/g1/t1/run-2", "/runs/g1/t1/run-2/out.txt", "task t1 failed: parseInput did not throw on bad input");
assert.equal(preserved.workDir, "/runs/g1/t1/run-2", "the failed run's working directory is kept");
assert.equal(preserved.artifactPath, "/runs/g1/t1/run-2/out.txt", "the failed run's artifact path is recorded");
assert.match(preserved.reason, /parseInput/, "the reason the run failed is recorded with the artifact");

console.log("PASS lab test set: unified tasks/project/repeats/standard/version, same-version sharing, version and project drift, failed artifact preserved");
