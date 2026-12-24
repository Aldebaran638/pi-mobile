// A tool call cut off by a restart is reported as unknown; it is never replayed.
import assert from "node:assert/strict";
import { danglingToolCalls } from "../server/agent/collaboration.mts";

const assistant = (content: unknown) => ({ type: "message", message: { role: "assistant", content } });
const result = { type: "message", message: { role: "toolResult", toolCallId: "t1" } };
const call = (name: string, id = "t1") => ({ type: "toolCall", id, name, arguments: {} });

assert.deepEqual(danglingToolCalls([]), [], "an empty branch has nothing pending");
assert.deepEqual(
  danglingToolCalls([assistant([{ type: "text", text: "a" }])]),
  [],
  "a text reply is not an interrupted tool",
);
assert.deepEqual(
  danglingToolCalls([assistant([call("bash")])]),
  ["bash"],
  "a tool call at the end of the branch has an unknown result",
);
assert.deepEqual(
  danglingToolCalls([assistant([call("bash")]), result]),
  [],
  "a landed result closes the call",
);
assert.deepEqual(
  danglingToolCalls([assistant([call("bash")]), result, assistant([call("edit"), call("read")])]),
  ["edit", "read"],
  "every unfinished call at the end is listed",
);
console.log("PASS only tool calls left at the branch end are reported, never executed again");
