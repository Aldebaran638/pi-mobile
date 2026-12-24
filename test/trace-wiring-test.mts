// The trace only records events the session really emits, on the boundaries those events belong to.
import assert from "node:assert/strict";
import { createTrace } from "../server/sessions/session-events.mts";
import { wireTrace } from "../server/agent/trace-wiring.mts";

const listeners: ((event: { type: string; message?: { role?: string; stopReason?: string }; toolName?: string }) => void)[] = [];
let unsubscribed = false;
const session = {
	subscribe(listener: (event: never) => void) {
		listeners.push(listener as never);
		return () => {
			unsubscribed = true;
			listeners.length = 0;
		};
	},
};

const trace = createTrace();
const stop = wireTrace(session, trace);
const emit = (event: unknown) => {
	for (const listener of [...listeners]) listener(event as never);
};

emit({ type: "message_start", message: { role: "user" } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "tool_call", toolName: "bash" });
emit({ type: "tool_result", toolName: "bash" });
emit({ type: "compaction_start" });
emit({ type: "compaction_end" });
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop" } });
emit({ type: "agent_settled" });

assert.deepEqual(
	trace.list().map((event) => event.boundary).reverse(),
	["input", "response", "tool", "tool", "context", "context", "response", "end"],
	"each real event lands on its own boundary, in the order it happened",
);
assert.ok(trace.list().every((event) => event.effect === "observe"), "a plain turn only observes");

// An error end is an error, not an observation.
const errors = createTrace();
wireTrace({ subscribe: (listener) => { listener({ type: "message_end", message: { role: "assistant", stopReason: "error" } } as never); return () => undefined; } }, errors);
assert.equal(errors.list()[0]?.effect, "error");

// Events nobody emits here are not recorded, and unrelated ones are ignored.
const quiet = createTrace();
wireTrace({ subscribe: () => () => undefined }, quiet);
assert.equal(quiet.size(), 0);
const ignore = createTrace();
const emitSink = (event: unknown) => emit(event);
wireTrace(session, ignore);
emitSink({ type: "queue_update" });
emitSink({ type: "entry_appended" });
assert.equal(ignore.size(), 0, "unrelated session events do not become trace entries");

// The send boundary comes from wireRequestInspection's onPayload hook, not from wireTrace: wireTrace alone still emits none.
assert.equal(trace.list({ boundary: "send" }).length, 0, "wireTrace alone records no send; wireRequestInspection supplies it");
assert.equal(trace.list({ boundary: "context" }).length, 2, "compaction is the context boundary that does exist");

const calls = createTrace();
wireTrace(session, calls);
emit({type:"tool_execution_start", toolName:"question.ask", toolCallId:"bad", args:{}});
emit({type:"tool_execution_end", toolName:"question.ask", toolCallId:"bad", isError:true, result:"Tool question.ask not found"});
emit({type:"tool_execution_start", toolName:"tool_use", toolCallId:"good", args:{action:"question.ask",input:{token:"secretsecret"}}});
emit({type:"tool_execution_end", toolName:"tool_use", toolCallId:"good", result:"pending"});
const rows = calls.list().reverse();
assert.match(rows[0].summary, /尚未确认执行.*question.ask.*bad/);
assert.equal(rows[1].effect,"error");
assert.match(rows[2].summary,/tool_use → question.ask.*good/);
assert.doesNotMatch(rows[2].summary,/secretsecret/);
assert.match(rows[3].summary,/good.*ms.*pending/);
stop();
assert.equal(unsubscribed, true, "unsubscribing detaches from the session");

console.log("PASS trace wiring: real events only, boundary mapping, error effect, no invented boundaries");