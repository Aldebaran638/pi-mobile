// Verify the loop detector: a consecutive repeat (same tool, args, result, repeated) is recognised; a
// cross-tool cycle (a fixed pattern of different tools repeating) is recognised; different arguments or
// a different result is progress, not a repeat; a task that advances resets the suspicion; a wait does
// not count; varied calls do not loop. The detector only reports; it never edits the model's answers.
import assert from "node:assert/strict";
import { LoopDetector, type ToolCallFingerprint, type DetectorEvent } from "../server/experiment-loop.mts";

const grep = (args = "a", result = "no matches"): ToolCallFingerprint => ({ tool: "grep", argsHash: `args:${args}`, resultHash: `res:${result}` });
const update = (args = "noop", result = "no change"): ToolCallFingerprint => ({ tool: "tasks.update", argsHash: `args:${args}`, resultHash: `res:${result}` });
const read = (args = "f", result = "content"): ToolCallFingerprint => ({ tool: "read", argsHash: `args:${args}`, resultHash: `res:${result}` });

// Consecutive repeat: the same call three times in a row loops.
{
	const d = new LoopDetector();
	d.observe({ kind: "tool", call: grep() });
	d.observe({ kind: "tool", call: grep() });
	const hit = d.observe({ kind: "tool", call: grep() }, 3);
	assert.equal(hit.loop, true, "three identical calls are a loop");
	assert.equal(hit.shape, "consecutive-repeat");
	assert.equal(hit.repeats, 3);
}

// Cross-tool cycle: grep, update, grep, update, ... loops once the pattern repeats.
{
	const d = new LoopDetector();
	const seq: DetectorEvent[] = [
		{ kind: "tool", call: grep() },
		{ kind: "tool", call: update() },
		{ kind: "tool", call: grep() },
		{ kind: "tool", call: update() },
	];
	let last;
	for (const e of seq) last = d.observe(e, 3);
	assert.equal(last!.loop, true, "a repeating two-tool pattern is a loop");
	assert.equal(last!.shape, "cross-tool-cycle");
}

// Different arguments are a different call, not a repeat.
{
	const d = new LoopDetector();
	d.observe({ kind: "tool", call: grep("a") });
	d.observe({ kind: "tool", call: grep("b") });
	d.observe({ kind: "tool", call: grep("c") });
	assert.equal(d.observe({ kind: "wait" }, 3).loop, false, "different arguments are not a consecutive repeat");
}

// A different result is progress, not a repeat.
{
	const d = new LoopDetector();
	d.observe({ kind: "tool", call: grep("a", "no matches") });
	d.observe({ kind: "tool", call: grep("a", "found it") });
	d.observe({ kind: "tool", call: grep("a", "found more") });
	assert.equal(d.observe({ kind: "wait" }, 3).loop, false, "a changing result is progress");
}

// A task that actually advances resets the suspicion.
{
	const d = new LoopDetector();
	d.observe({ kind: "tool", call: grep() });
	d.observe({ kind: "tool", call: grep() });
	d.observe({ kind: "task", advanced: true }, 3);
	assert.equal(d.observe({ kind: "tool", call: grep() }, 3).loop, false, "after real progress the suspicion resets");
}

// A no-op task change and a wait do not count toward a loop.
{
	const d = new LoopDetector();
	d.observe({ kind: "tool", call: grep() });
	d.observe({ kind: "task", advanced: false }, 3);
	d.observe({ kind: "wait" }, 3);
	assert.equal(d.observe({ kind: "tool", call: grep() }, 3).loop, false, "waits and no-op task changes do not build a loop");
}

// Varied calls do not loop.
{
	const d = new LoopDetector();
	d.observe({ kind: "tool", call: read("a", "x") });
	d.observe({ kind: "tool", call: grep("a", "y") });
	d.observe({ kind: "tool", call: update("real", "changed") });
	assert.equal(d.observe({ kind: "wait" }, 3).loop, false, "three different calls are not a loop");
}

// The detector only reports; it does not mutate the calls it observed.
{
	const d = new LoopDetector();
	const call = grep();
	d.observe({ kind: "tool", call });
	d.observe({ kind: "tool", call });
	d.observe({ kind: "tool", call }, 3);
	assert.deepEqual(call, { tool: "grep", argsHash: "args:a", resultHash: "res:no matches" }, "the observed fingerprint is left untouched");
}

console.log("PASS experiment loop: consecutive repeat, cross-tool cycle, different args/result are progress, task advance resets, waits ignored, varied no loop, read-only");
