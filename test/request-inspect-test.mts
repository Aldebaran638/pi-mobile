// Verify snapshot scope, kind, retry identity, bounded retention and credential removal.
import assert from "node:assert/strict";
import { createInspection } from "../server/agent/request-inspect.mts";

const scope = { environment: "host" as const, sessionFile: "/s/a.jsonl" };
const base = { ...scope, replyId: "r1", requestId: "q1", attempt: 1, part: "system" as const, source: "chat" as const };
const log = createInspection(6);
log.record({ ...base, kind: "preview", text: "preview" });
const original = log.record({ ...base, kind: "sent", text: "observed" });
assert.deepEqual(log.get(scope, "q1").map((entry) => entry.kind), ["preview", "sent"]);
assert.equal(log.list({ ...scope, kind: "sent" }).length, 1);
assert.deepEqual(log.record({ ...base, kind: "sent", text: "different repeated event" }), original);
assert.equal(log.size(), 2);
for (const part of ["messages", "tools", "params"] as const) {
	log.record({ ...base, kind: "sent", part, text: part });
}
assert.deepEqual(log.get(scope, "q1").filter((entry) => entry.kind === "sent").map((entry) => entry.part),
	["system", "tools", "params", "messages"]);
log.record({ ...base, kind: "sent", attempt: 2, text: "retry" });
assert.deepEqual(log.get(scope, "q1").filter((entry) => entry.part === "system").map((entry) => entry.attempt), [1, 1, 2]);
const container = { environment: "container" as const, sessionFile: scope.sessionFile };
log.record({ ...base, ...container, kind: "sent", text: "container" });
log.record({ ...base, sessionFile: "/s/b.jsonl", kind: "sent", text: "other session" });
assert.equal(log.get(scope, "q1").length, 4);
assert.equal(log.get(container, "q1")[0]?.text, "container");
assert.equal(log.list({ ...scope, replyId: "other" }).length, 0);
assert.equal(log.size(), 6);
assert.equal(log.list({ ...scope, kind: "preview" }).length, 0);
assert.deepEqual(log.get(scope, "missing"), []);

const secret = createInspection();
for (const [index, text] of ['sk-live-abcdef123456', '"apiKey":"json-secret-value"', 'Authorization: Bearer abcdefghijklmnop'].entries()) {
	const entry = secret.record({ ...base, requestId: `s${index}`, kind: "sent", text });
	assert.equal(entry.text.includes(text), false);
}
const long = secret.record({ ...base, kind: "preview", text: "x".repeat(100000) });
assert.equal(long.truncated, true);
assert.equal(long.text.length, 65536);
// Truncation makes the original content irrecoverable, so the record is irreducible.
assert.equal(long.irreducible, true);
assert.equal(secret.record({ ...base, requestId: "ok", kind: "sent", text: "short" }).irreducible, false);
// A compaction boundary marker is irreducible even when its text is short.
const boundary = secret.record({ ...base, requestId: "c1", kind: "pre-send", part: "params", source: "compaction", irreducible: true, text: "compaction boundary" });
assert.equal(boundary.source, "compaction");
assert.equal(boundary.irreducible, true);
assert.throws(() => createInspection(0), /Invalid/);
// The capacity is exposed and records beyond it are evicted oldest-first.
assert.equal(log.capacity(), 6);
assert.equal(secret.capacity(), 400, "the default cap is reported, not a magic number in the API");
// Clearing drops only the records for the given scope and leaves other scopes and the session itself intact.
const fresh = createInspection(10);
const a = { environment: "host" as const, sessionFile: "/s/a.jsonl", replyId: "r", requestId: "q", attempt: 1, kind: "sent" as const, part: "system" as const, source: "chat" as const };
const b = { ...a, sessionFile: "/s/b.jsonl" };
const c = { ...a, environment: "container" as const };
fresh.record({ ...a, text: "a1" });
fresh.record({ ...a, part: "params", text: "a2" });
fresh.record({ ...b, text: "b1" });
fresh.record({ ...c, text: "c1" });
assert.equal(fresh.clear(a), 2, "only the host /s/a records are dropped");
assert.equal(fresh.size(), 2);
assert.equal(fresh.get(a, "q").length, 0);
assert.equal(fresh.get({ environment: "host", sessionFile: "/s/b.jsonl" }, "q").length, 1, "another session survives");
assert.equal(fresh.get({ environment: "container", sessionFile: "/s/a.jsonl" }, "q").length, 1, "another environment survives");
assert.equal(fresh.clear(a), 0, "clearing again drops nothing");
// A full clear empties the log.
assert.equal(fresh.clear(), 2);
assert.equal(fresh.size(), 0);
// Identical text is stored once: repeated system prompts and tools do not multiply the bytes held.
const dedup = createInspection(4);
const d = { environment: "host" as const, sessionFile: "/s/d.jsonl", replyId: undefined, requestId: "d1", attempt: 1, kind: "pre-send" as const, part: "system" as const, source: "chat" as const };
dedup.record({ ...d, text: "shared prompt" });
dedup.record({ ...d, requestId: "d2", text: "shared prompt" });
dedup.record({ ...d, requestId: "d3", text: "different prompt" });
const usageAfter = dedup.usage();
assert.equal(usageAfter.entries, 3);
assert.equal(usageAfter.storedBytes, Buffer.byteLength("shared prompt") + Buffer.byteLength("different prompt"), "identical text is stored once");
assert.equal(usageAfter.capacityBytes, 4 * 65536);
// Evicting both holders of a text releases its bytes: three more records push d1 and d2 out.
dedup.record({ ...d, requestId: "d4", text: "fourth" });
dedup.record({ ...d, requestId: "d5", text: "fifth" });
dedup.record({ ...d, requestId: "d6", text: "sixth" });
assert.equal(dedup.usage().entries, 4, "the oldest entries are evicted to stay under the cap");
assert.equal(dedup.usage().storedBytes, Buffer.byteLength("different prompt") + Buffer.byteLength("fourth") + Buffer.byteLength("fifth") + Buffer.byteLength("sixth"), "once both holders of the shared text are evicted, its bytes are released");
// Clearing releases every held text.
const clearLog = createInspection(2);
clearLog.record({ ...d, text: "held one" });
clearLog.record({ ...d, requestId: "e2", text: "held two" });
assert.ok(clearLog.usage().storedBytes > 0);
assert.equal(clearLog.clear(), 2);
assert.equal(clearLog.usage().storedBytes, 0, "clearing releases the shared text");
assert.equal(clearLog.usage().entries, 0);
console.log("PASS request inspection: scoped reads, kinds, attempts, deduplication, retention, redaction, explicit truncation, clear, capacity, content-addressed bytes");
