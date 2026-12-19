// Verify the loop detector and a non-looping evaluator both read the same lab-extension relay. A
// looping relay is flagged by the detector; a clean relay is summarised by the evaluator with no loop
// verdict. A disabled extension (no relay) gives both nothing; a corrupt line is skipped, not
// thrown; the append-only relay lets a reconnecting reader continue from every earlier line; and a
// re-pinned version is the one read back so a run records exactly what loaded.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pinLabExtension, readLabExtensionVersion, type LabExtensionSpec } from "../server/lab-extension.mts";
import { LoopDetector } from "../server/experiment-loop.mts";
import { evaluateRelay, feedRelayToDetector, relayObservations } from "../server/lab-extension-integrate.mts";

const { join } = path;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-ext-int-"));
const relay = join(root, "relay.jsonl");
function toolLine(tool: string, argsHash: string, resultHash: string, durationMs = 10): string {
	return JSON.stringify({ kind: "tool", call: { tool, argsHash, resultHash, isError: false }, durationMs, at: 1 });
}
try {
	// 1. Loop detector wired onto the relay: three identical tool calls are a consecutive repeat.
	fs.writeFileSync(relay, [toolLine("bash", "a1", "r1"), toolLine("bash", "a1", "r1"), toolLine("bash", "a1", "r1")].join("\n") + "\n");
	let detection = feedRelayToDetector(relayObservations(relay), new LoopDetector());
	assert.equal(detection.loop, true, "the loop detector, fed from the relay, flags the repeated unit");
	assert.equal(detection.shape, "consecutive-repeat");

	// 2. Non-looping evaluator on the same relay: it reports counts and cost, with no loop verdict.
	const cleanRelay = join(root, "clean.jsonl");
	fs.writeFileSync(cleanRelay, [toolLine("read", "b1", "s1", 5), toolLine("write", "b2", "s2", 7), JSON.stringify({ kind: "settled", aborted: false, at: 2 })].join("\n") + "\n");
	const cleanObs = relayObservations(cleanRelay);
	const evaluation = evaluateRelay(cleanObs);
	assert.equal(evaluation.toolCalls, 2, "the evaluator counts the tool calls");
	assert.equal(evaluation.totalDurationMs, 12, "the evaluator sums the reported durations");
	assert.deepEqual(evaluation.settled, { aborted: false }, "the evaluator surfaces the termination marker");
	assert.equal(feedRelayToDetector(cleanObs, new LoopDetector()).loop, false, "the same relay with distinct calls yields no loop");

	// 3. Disabled extension: no relay at all, so both consumers see nothing and report zero / no loop.
	const missing = join(root, "absent.jsonl");
	assert.deepEqual(relayObservations(missing), [], "a disabled extension leaves no relay");
	assert.equal(feedRelayToDetector(relayObservations(missing), new LoopDetector()).loop, false, "no relay means the detector sees nothing");
	assert.deepEqual(evaluateRelay(relayObservations(missing)), { toolCalls: 0, totalDurationMs: 0, consults: 0, errors: 0, settled: null }, "no relay means the evaluator reports zeros");

	// 4. Exception: a corrupt line mixed into the relay is skipped, not thrown, and does not false-positive.
	const corruptRelay = join(root, "corrupt.jsonl");
	fs.writeFileSync(corruptRelay, [toolLine("bash", "c1", "d1"), "not-json", toolLine("bash", "c1", "d1")].join("\n") + "\n");
	const corruptObs = relayObservations(corruptRelay);
	assert.equal(corruptObs.length, 3, "all lines are parsed, including the corrupt one");
	assert.equal(corruptObs[1].kind, "corrupt", "the bad line is marked corrupt");
	assert.equal(feedRelayToDetector(corruptObs, new LoopDetector(), 3).loop, false, "the corrupt line carries no loop evidence, so two good calls do not loop");
	const corruptEval = evaluateRelay(corruptObs);
	assert.equal(corruptEval.toolCalls, 2, "the evaluator counts only the good tool calls, not the corrupt line");

	// 5. Reconnect: the relay is append-only, so a new reader continues from every earlier line.
	const reopenRelay = join(root, "reopen.jsonl");
	fs.writeFileSync(reopenRelay, [toolLine("g", "g1", "h1"), toolLine("g", "g1", "h1")].join("\n") + "\n");
	assert.equal(relayObservations(reopenRelay).length, 2, "the first reader sees the two lines written so far");
	fs.appendFileSync(reopenRelay, toolLine("g", "g1", "h1"));
	const afterReopen = relayObservations(reopenRelay);
	assert.equal(afterReopen.length, 3, "a reconnecting reader sees the earlier lines plus the new one");
	assert.equal(feedRelayToDetector(afterReopen, new LoopDetector()).loop, true, "the accumulated relay is enough to flag the loop after reconnect");

	// 6. Version change: re-pinning a new version is the one read back, so a run records what loaded.
	const agentDir = join(root, "agent");
	const spec1: LabExtensionSpec = { id: "int", version: "1.0.0", description: "integrate", relayPath: relay, tools: [] };
	const pin1 = pinLabExtension(agentDir, spec1);
	assert.equal(readLabExtensionVersion(agentDir, "int")?.version, "1.0.0", "the first pinned version is readable");
	assert.equal(pin1.version, "1.0.0");
	const spec2: LabExtensionSpec = { id: "int", version: "2.0.0", description: "integrate", relayPath: relay, tools: [] };
	const pin2 = pinLabExtension(agentDir, spec2);
	assert.equal(pin2.version, "2.0.0", "re-pinning yields the new version");
	assert.equal(readLabExtensionVersion(agentDir, "int")?.version, "2.0.0", "the run records the version that is now pinned");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
console.log("PASS lab extension integrate: detector and evaluator share the relay; disable, corrupt, reconnect and version change all verified");
