// The experiment group: a reproducible set of runs that shares everything except the one variable under
// test. Two groups lock the same starting point (a savepoint), the same task, the same version, the same
// detector rule and the same caps; they differ only in the variable being tested. Comparing two groups
// shows the expected difference (that one variable) and any unexpected difference (anything else that
// differs, which would be a confounder). A group is reproducible because its starting point is a restorable
// savepoint and its task, version, detector and caps are fixed, so it can be re-run from the same scene
// with the same settings.
import type { SavepointWorkspace } from "./experiment-savepoint.mts";
import type { DetectionRule } from "./experiment-loop-record.mts";
import type { LimitCaps } from "./experiment-limits.mts";

/** The one variable a group tests, and its value for this group. */
export interface GroupVariable {
	/** What is being varied, e.g. "systemPrompt" or "temperature". */
	param: string;
	value: unknown;
}

/** A reproducible experiment group: everything shared, one variable varied. */
export interface ExperimentGroup {
	id: string;
	label: string;
	/** The shared starting point, a restorable savepoint workspace. */
	startingPoint: SavepointWorkspace;
	/** The shared task description. */
	task: string;
	/** The shared version manifest string. */
	version: string;
	/** The shared detector rule. */
	detector: DetectionRule;
	/** The shared caps. */
	caps: LimitCaps;
	/** The one variable this group sets. */
	variable: GroupVariable;
}

/** The comparison of two groups: the expected difference and any unexpected one. */
export interface GroupComparison {
	/** The variable that is meant to differ, with each group's value. */
	expected: { param: string; a: unknown; b: unknown };
	/** Anything else that differs between the two groups; a non-empty list is a confounder. */
	unexpected: { field: string; a: unknown; b: unknown }[];
	/** True when the two groups differ only in the expected variable. */
	clean: boolean;
}

export interface GroupInputs {
	id: string;
	label: string;
	startingPoint: SavepointWorkspace;
	task: string;
	version: string;
	detector: DetectionRule;
	caps: LimitCaps;
	variable: GroupVariable;
}

/** Establish a reproducible group, recording the shared parts and the one varied variable. */
export function establishGroup(inputs: GroupInputs): ExperimentGroup {
	return {
		id: inputs.id,
		label: inputs.label,
		startingPoint: inputs.startingPoint,
		task: inputs.task,
		version: inputs.version,
		detector: inputs.detector,
		caps: inputs.caps,
		variable: inputs.variable,
	};
}

/**
 * Compare two groups. The expected difference is the variable they both vary (it must be the same param);
 * any difference in the shared parts (starting point, task, version, detector, caps) is unexpected and
 * makes the comparison unclean.
 */
export function compareGroups(a: ExperimentGroup, b: ExperimentGroup): GroupComparison {
	const unexpected: GroupComparison["unexpected"] = [];
	if (a.startingPoint.cwd !== b.startingPoint.cwd) {
		unexpected.push({ field: "startingPoint.cwd", a: a.startingPoint.cwd, b: b.startingPoint.cwd });
	}
	if (!sameFiles(a.startingPoint.files, b.startingPoint.files)) {
		unexpected.push({ field: "startingPoint.files", a: a.startingPoint.files.length, b: b.startingPoint.files.length });
	}
	if (a.task !== b.task) unexpected.push({ field: "task", a: a.task, b: b.task });
	if (a.version !== b.version) unexpected.push({ field: "version", a: a.version, b: b.version });
	if (a.detector.version !== b.detector.version || a.detector.threshold !== b.detector.threshold) {
		unexpected.push({ field: "detector", a: a.detector.threshold, b: b.detector.threshold });
	}
	if (
		a.caps.maxRequests !== b.caps.maxRequests ||
		a.caps.maxDurationMs !== b.caps.maxDurationMs ||
		a.caps.maxTokens !== b.caps.maxTokens
	) {
		unexpected.push({ field: "caps", a: a.caps.maxRequests, b: b.caps.maxRequests });
	}
	return {
		expected: { param: a.variable.param, a: a.variable.value, b: b.variable.value },
		unexpected,
		clean: unexpected.length === 0 && a.variable.param === b.variable.param,
	};
}

function sameFiles(a: SavepointWorkspace["files"], b: SavepointWorkspace["files"]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i].rel !== b[i].rel || a[i].size !== b[i].size || a[i].sha256 !== b[i].sha256) return false;
	}
	return true;
}
