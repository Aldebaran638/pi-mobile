// Verify the experiment group: establishGroup records the shared parts and the one varied variable; two
// groups that share everything except the variable compare clean with only the expected difference; a
// difference in any shared part (task, version, detector, caps, starting point) is an unexpected
// confounder and makes the comparison unclean; two groups varying different params are unclean.
import assert from "node:assert/strict";
import { establishGroup, compareGroups } from "../server/experiment-group.mts";
import type { SavepointWorkspace } from "../server/experiment-savepoint.mts";
import type { DetectionRule } from "../server/experiment-loop-record.mts";
import type { LimitCaps } from "../server/experiment-limits.mts";

const startingPoint: SavepointWorkspace = {
	cwd: "/tmp/scene",
	files: [{ rel: "main.js", size: 21, sha256: "abc" }],
};
const detector: DetectionRule = { version: "v1", threshold: 3 };
const caps: LimitCaps = { maxRequests: 10, maxTokens: 1000 };

// Two groups that share everything except the variable compare clean.
{
	const a = establishGroup({
		id: "g-a", label: "baseline", startingPoint, task: "implement the cart", version: "1.7.0",
		detector, caps, variable: { param: "systemPrompt", value: "base prompt" },
	});
	const b = establishGroup({
		id: "g-b", label: "treatment", startingPoint, task: "implement the cart", version: "1.7.0",
		detector, caps, variable: { param: "systemPrompt", value: "base prompt + extra guidance" },
	});
	const cmp = compareGroups(a, b);
	assert.equal(cmp.clean, true, "sharing everything except the variable is a clean comparison");
	assert.deepEqual(cmp.expected, { param: "systemPrompt", a: "base prompt", b: "base prompt + extra guidance" }, "the expected difference is the varied variable");
	assert.deepEqual(cmp.unexpected, [], "nothing else differs");
}

// A difference in the task is an unexpected confounder.
{
	const a = establishGroup({ id: "a", label: "a", startingPoint, task: "task one", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.2 } });
	const b = establishGroup({ id: "b", label: "b", startingPoint, task: "task two", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.4 } });
	const cmp = compareGroups(a, b);
	assert.equal(cmp.clean, false, "a different task makes the comparison unclean");
	assert.ok(cmp.unexpected.some((u) => u.field === "task"), "the task difference is reported as unexpected");
}

// A difference in the caps is an unexpected confounder.
{
	const a = establishGroup({ id: "a", label: "a", startingPoint, task: "t", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.2 } });
	const b = establishGroup({ id: "b", label: "b", startingPoint, task: "t", version: "1.7.0", detector, caps: { maxRequests: 20, maxTokens: 1000 }, variable: { param: "temperature", value: 0.4 } });
	const cmp = compareGroups(a, b);
	assert.equal(cmp.clean, false);
	assert.ok(cmp.unexpected.some((u) => u.field === "caps"), "the caps difference is reported as unexpected");
}

// A difference in the detector rule is an unexpected confounder.
{
	const a = establishGroup({ id: "a", label: "a", startingPoint, task: "t", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.2 } });
	const b = establishGroup({ id: "b", label: "b", startingPoint, task: "t", version: "1.7.0", detector: { version: "v2", threshold: 5 }, caps, variable: { param: "temperature", value: 0.4 } });
	const cmp = compareGroups(a, b);
	assert.equal(cmp.clean, false);
	assert.ok(cmp.unexpected.some((u) => u.field === "detector"), "the detector difference is reported as unexpected");
}

// Two groups varying different params are unclean.
{
	const a = establishGroup({ id: "a", label: "a", startingPoint, task: "t", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.2 } });
	const b = establishGroup({ id: "b", label: "b", startingPoint, task: "t", version: "1.7.0", detector, caps, variable: { param: "systemPrompt", value: "x" } });
	const cmp = compareGroups(a, b);
	assert.equal(cmp.clean, false, "varying different params is not a controlled comparison");
}

// A different starting point (files) is an unexpected confounder.
{
	const a = establishGroup({ id: "a", label: "a", startingPoint, task: "t", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.2 } });
	const other: SavepointWorkspace = { cwd: "/tmp/scene", files: [{ rel: "main.js", size: 22, sha256: "abd" }] };
	const b = establishGroup({ id: "b", label: "b", startingPoint: other, task: "t", version: "1.7.0", detector, caps, variable: { param: "temperature", value: 0.4 } });
	const cmp = compareGroups(a, b);
	assert.equal(cmp.clean, false);
	assert.ok(cmp.unexpected.some((u) => u.field === "startingPoint.files"), "a different starting point is reported as unexpected");
}

console.log("PASS experiment group: clean comparison varies only the variable, any shared-part difference is an unexpected confounder, different params unclean");
