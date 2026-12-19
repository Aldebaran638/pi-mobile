// Verify the loop-detection record: rejudge reproduces the decision from a saved fragment under the same
// rule; re-judging under a different rule can change the decision; rejudgeRecord shows the two decisions
// side by side with an agreement flag; the store is bounded (a full store reports the shortage, it does
// not silently drop); a record of an abnormally-exited run and an uncertain recovery is kept with its
// flags.
import assert from "node:assert/strict";
import { rejudge, rejudgeRecord, DetectionStore, type DetectionRecord } from "../server/experiment-loop-record.mts";
import type { ToolCallFingerprint } from "../server/experiment-loop.mts";

const grep = (): ToolCallFingerprint => ({ tool: "grep", argsHash: "a", resultHash: "r" });

// A three-identical-call fragment is a consecutive repeat under threshold 3.
const fragment: ToolCallFingerprint[] = [grep(), grep(), grep()];

// rejudge reproduces the decision under the same rule.
{
	const d = rejudge(fragment, { version: "v1", threshold: 3 });
	assert.equal(d.loop, true, "the saved fragment re-judges to a loop under the same rule");
	assert.equal(d.shape, "consecutive-repeat");
}

// A higher threshold re-judges the same fragment to no loop.
{
	const d = rejudge(fragment, { version: "v2", threshold: 4 });
	assert.equal(d.loop, false, "a higher threshold does not loop on the same fragment");
}

// rejudgeRecord shows the original and the re-run decision side by side, with an agreement flag.
{
	const record: DetectionRecord = {
		runId: "run-1",
		decision: rejudge(fragment, { version: "v1", threshold: 3 }),
		rule: { version: "v1", threshold: 3 },
		fragment,
		createdAt: 1,
	};
	const side = rejudgeRecord(record, { version: "v2", threshold: 4 });
	assert.equal(side.original.loop, true, "the original decision is a loop");
	assert.equal(side.rerun.loop, false, "the re-run under the higher threshold is no loop");
	assert.equal(side.agrees, false, "the two decisions disagree");
	assert.equal(side.originalRule.version, "v1");
	assert.equal(side.rerunRule.version, "v2");

	const same = rejudgeRecord(record, { version: "v1", threshold: 3 });
	assert.equal(same.agrees, true, "re-judging under the same rule agrees");
}

// The store is bounded: a full store reports the shortage and does not silently drop.
{
	const store = new DetectionStore(2);
	const rec = (id: string): DetectionRecord => ({ runId: id, decision: { loop: false, shape: "none", repeats: 0, unit: [] }, rule: { version: "v1", threshold: 3 }, fragment: [], createdAt: 1 });
	assert.equal(store.save(rec("a")).saved, true);
	assert.equal(store.save(rec("b")).saved, true);
	const full = store.save(rec("c"));
	assert.equal(full.saved, false, "a full store does not save");
	assert.equal(full.capacityShort, true, "the shortage is reported");
	assert.equal(store.all().length, 2, "the store holds only its capacity");
}

// An abnormally-exited run and an uncertain recovery are kept with their flags.
{
	const store = new DetectionStore(5);
	store.save({ runId: "run-x", decision: rejudge(fragment, { version: "v1", threshold: 3 }), rule: { version: "v1", threshold: 3 }, fragment, createdAt: 1, abnormalExit: true, uncertainRecovery: true });
	const found = store.get("run-x")!;
	assert.equal(found.abnormalExit, true, "the abnormal exit is recorded");
	assert.equal(found.uncertainRecovery, true, "the uncertain recovery is recorded");
	assert.equal(found.decision.loop, true, "the decision stands even for an abnormal run");
}

console.log("PASS experiment loop-record: rejudge reproduces, different rule changes the decision, side-by-side comparison, bounded store, abnormal/uncertain kept");
