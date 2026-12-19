// The unified test set: a versioned bundle of a starting project, a list of tasks (each with a prompt
// and a scoring criterion), a repeat count and an overall scoring standard. Every group in a
// comparison binds to the same test-set version, so they run the same tasks from the same starting
// project under the same standard; a group bound to a different version is a version drift. A run that
// fails keeps its working directory and artifact path rather than being cleaned, so a failed artifact
// is still inspectable.
import type { SavepointWorkspace } from "./experiment-savepoint.mts";

/** One task in the test set: what to do and how it is scored. */
export interface TestSetTask {
	id: string;
	/** The prompt the model receives for this task. */
	prompt: string;
	/** The scoring criterion: what a passing result must show. */
	criterion: string;
}

/** The scoring standard that applies to the whole set, beyond any single task's criterion. */
export interface ScoringStandard {
	/** The dimensions scored, in order; each is judged against the evidence, never a single total. */
	dimensions: string[];
	/** What counts as a pass per dimension; a result is passed only when every dimension is met. */
	passRule: string;
}

/** A versioned, reusable test set that all groups in a comparison share. */
export interface TestSet {
	version: string;
	/** The shared starting project, a restorable savepoint workspace. */
	startingPoint: SavepointWorkspace;
	tasks: TestSetTask[];
	/** How many times each task is run per group. */
	repeatCount: number;
	standard: ScoringStandard;
	createdAt: number;
}

export interface TestSetInputs {
	version: string;
	startingPoint: SavepointWorkspace;
	tasks: TestSetTask[];
	repeatCount: number;
	standard: ScoringStandard;
	createdAt?: number;
}

/** Establish a versioned test set from a starting project, tasks, repeat count and standard. */
export function establishTestSet(inputs: TestSetInputs): TestSet {
	return {
		version: inputs.version,
		startingPoint: inputs.startingPoint,
		tasks: inputs.tasks,
		repeatCount: inputs.repeatCount,
		standard: inputs.standard,
		createdAt: inputs.createdAt ?? 0,
	};
}

/** A group's binding to a test set: the fields the group must match to be said to use it. */
export interface GroupBinding {
	startingPoint: SavepointWorkspace;
	version: string;
}

/**
 * Whether a group uses the given test set: its starting project and version must both match. A mismatch
 * on either is a version drift, so the group is NOT said to share the test set.
 */
export function groupUsesTestSet(group: GroupBinding, testSet: TestSet): boolean {
	return group.version === testSet.version && sameWorkspace(group.startingPoint, testSet.startingPoint);
}

/** Compare two workspaces field by field; no serialisation, so two different objects are not conflated. */
function sameWorkspace(a: SavepointWorkspace, b: SavepointWorkspace): boolean {
	if (a.cwd !== b.cwd) return false;
	if (a.files.length !== b.files.length) return false;
	for (const fileA of a.files) {
		const fileB = b.files.find((f) => f.rel === fileA.rel);
		if (!fileB) return false;
		if (fileA.sha256 !== fileB.sha256 || fileA.size !== fileB.size) return false;
	}
	return true;
}

/** The preserved artifact of a failed run: its working directory and the recorded output path. */
export interface PreservedArtifact {
	/** The working directory, kept on disk for inspection. */
	workDir: string;
	/** The path to the recorded output the run left behind. */
	artifactPath: string;
	/** Why the run failed, so the preserved artifact is explainable. */
	reason: string;
}

/**
 * Preserve a failed run's working directory and artifact instead of cleaning them, so the failed
 * result is still inspectable. Returns the record of what was kept and why.
 */
export function preserveFailedRun(workDir: string, artifactPath: string, reason: string): PreservedArtifact {
	return { workDir, artifactPath, reason };
}
