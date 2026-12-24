// The unified timeline puts the captured pre-send parts on their send step and diffs adjacent sends,
// so a reader sees what changed between one request and the next instead of two copies of the request.
import assert from "node:assert/strict";
import { createTrace } from "../server/sessions/session-events.mts";
import { createInspection } from "../server/agent/request-inspect.mts";
import { unifiedTimeline } from "../server/lab/lab-trace-view.mts";

const scope = { environment: "host" as const, sessionFile: "/tmp/x.jsonl" };
const trace = createTrace();
const inspection = createInspection();

// Turn 1: a send attempt with its parts, then the model returns and a tool runs.
inspection.record({ ...scope, requestId: "r1", attempt: 1, kind: "pre-send", part: "system", source: "chat", text: "sys v1" });
inspection.record({ ...scope, requestId: "r1", attempt: 1, kind: "pre-send", part: "params", source: "chat", text: JSON.stringify({ model: "probe" }) });
trace.record({ boundary: "send", requestId: "r1", attempt: 1, partCount: 2, actor: "adapter", effect: "observe", summary: "发送尝试 1" });
trace.record({ boundary: "response", actor: "session", effect: "observe", summary: "模型开始回复" });
trace.record({ boundary: "tool", actor: "session", effect: "observe", summary: "调用工具 bash" });
trace.record({ boundary: "response", actor: "session", effect: "observe", summary: "本轮回复结束（stop）" });
// Turn 2: a new send whose system part changed and that drops the params part.
inspection.record({ ...scope, requestId: "r2", attempt: 1, kind: "pre-send", part: "system", source: "chat", text: "sys v2" });
trace.record({ boundary: "send", requestId: "r2", attempt: 1, partCount: 1, actor: "adapter", effect: "observe", summary: "发送尝试 1" });
trace.record({ boundary: "response", actor: "session", effect: "observe", summary: "模型开始回复" });

const timeline = unifiedTimeline(trace, inspection.list(scope), scope);

// The timeline keeps the trace's order and enriches only the send steps.
assert.deepEqual(
	timeline.map((step) => step.boundary),
	["send", "response", "tool", "response", "send", "response"],
	"the unified timeline is the trace order, with parts attached to sends",
);
const firstSend = timeline[0];
assert.ok(firstSend.parts?.some((part) => part.part === "system" && part.text === "sys v1"), "the first send carries its captured system part");
assert.equal(firstSend.parts?.length, 2, "the first send has both captured parts");
assert.equal(firstSend.diff, undefined, "the first send has no previous send to diff against");
// Non-send steps carry no parts.
assert.equal(timeline[1].parts, undefined, "a response step carries no parts");

// The second send diffs against the first: system changed, params removed.
const secondSend = timeline[4];
assert.ok(secondSend.parts?.some((part) => part.part === "system" && part.text === "sys v2"), "the second send carries the updated system part");
assert.ok(secondSend.diff?.some((row) => row.part === "system" && row.kind === "changed"), "the diff marks the changed system part");
assert.ok(secondSend.diff?.some((row) => row.part === "params" && row.kind === "removed"), "the diff marks the dropped params part");
assert.equal(secondSend.diff?.length, 2, "only the parts that actually differ are reported");

const remaining = inspection.list({ ...scope, requestId: "r2" });
const afterEviction = unifiedTimeline(trace, [...remaining, ...remaining.map(row => ({ ...row, requestId: "r1", environment: "container" as const }))], scope);
assert.equal(afterEviction[0].parts, undefined);
assert.equal(afterEviction[0].incomplete, true);
assert.equal(afterEviction[4].parts?.[0].text, "sys v2");
assert.equal(afterEviction[4].diff, undefined);
console.log("PASS unified timeline: sends carry parts, adjacent sends diff, eviction and foreign captures cannot shift associations");
process.exit(0);
