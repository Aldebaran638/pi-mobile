// The trace around a turn: boundaries, who acted, what they did, redacted values, and a bounded size.
import assert from "node:assert/strict";
import { createTrace, redact } from "../server/sessions/session-events.mts";

const trace = createTrace(5);

// --- handler order at the same boundary is preserved --------------------------------------------------
trace.record({ boundary: "context", actor: "ext.observer", effect: "observe", summary: "read the system prompt", at: "2026-01-01T00:00:01Z" });
trace.record({ boundary: "context", actor: "ext.rewriter", effect: "rewrite", summary: "added a rule", at: "2026-01-01T00:00:02Z", diff: { before: "sys", after: "sys + rule" } });
trace.record({ boundary: "tool", actor: "mobile.approval", effect: "reject", summary: "bash refused in strict mode", at: "2026-01-01T00:00:03Z" });
trace.record({ boundary: "tool", actor: "ext.guard", effect: "error", summary: "guard threw", at: "2026-01-01T00:00:04Z" });

assert.deepEqual(trace.list({ boundary: "context" }).map((event) => event.actor).reverse(), ["ext.observer", "ext.rewriter"],
	"events at one boundary keep the order the handlers ran");
assert.deepEqual(trace.list({ boundary: "tool" }).map((event) => event.effect).reverse(), ["reject", "error"]);

// --- the four effects are told apart, not collapsed ---------------------------------------------------
assert.equal(trace.list({ effect: "observe" }).length, 1);
assert.equal(trace.list({ effect: "rewrite" }).length, 1);
assert.equal(trace.list({ effect: "reject" }).length, 1);
assert.equal(trace.list({ effect: "error" }).length, 1);
// An observer never claims a change.
assert.equal(trace.list({ effect: "observe" })[0]?.diff, undefined, "an observe event carries no diff");
assert.deepEqual(trace.list({ effect: "rewrite" })[0]?.diff, { before: "sys", after: "sys + rule" });

// --- newest first, and the trace stays bounded --------------------------------------------------------
assert.equal(trace.list()[0]?.at, "2026-01-01T00:00:04Z", "list is newest first");
for (let index = 0; index < 6; index++) trace.record({ boundary: "end", actor: "turn", effect: "observe", summary: `round ${index}` });
assert.equal(trace.size(), 5, "old entries are dropped instead of growing without bound");
assert.equal(trace.list().some((event) => event.summary === "bash refused in strict mode"), false, "the oldest events went first");
assert.equal(trace.list({ boundary: "end" }).length, 5);

// --- credentials never reach the trace ---------------------------------------------------------------
assert.ok(!redact("Authorization: Bearer abcdefghijklmnop").includes("abcdefghijklmnop"));
assert.ok(!redact("apiKey=sk-live-1234567890").includes("1234567890"));
assert.ok(!redact("token: 9f8e7d6c5b4a").includes("9f8e7d6c5b4a"));
assert.ok(!redact("sk-live-1234567890").includes("1234567890"));
assert.ok(!redact('"apiKey":"json-secret-value"').includes("json-secret-value"));
assert.ok(!redact("password='quoted-secret-value'").includes("quoted-secret-value"));
assert.equal(redact("short"), "short", "ordinary text is kept as it is");
assert.ok(redact("x".repeat(1000)).length <= 401, "a long value is truncated");

const leaky = createTrace();
const recorded = leaky.record({ boundary: "send", actor: "ext.header", effect: "rewrite", summary: "set token: abcdef123456", diff: { before: "secret=secretvalue1", after: "secret=secretvalue2" } });
assert.ok(!JSON.stringify(recorded).includes("abcdef123456"));
assert.ok(!JSON.stringify(recorded).includes("secretvalue1"), "a diff is redacted too");

// --- filtering by actor is exact -----------------------------------------------------------------------
const byActor = createTrace();
byActor.record({ boundary: "input", actor: "mobile.queue", effect: "observe", summary: "queued a message" });
byActor.record({ boundary: "input", actor: "mobile.queue", effect: "rewrite", summary: "merged a duplicate" });
assert.equal(byActor.list({ actor: "mobile.queue" }).length, 2);
assert.equal(byActor.list({ actor: "mobile" }).length, 0, "a partial actor name does not match");

console.log("PASS session events: order, four effects, bounded trace, redacted values and diffs");