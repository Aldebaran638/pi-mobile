// An approval left open by a dead process is expired, never replayed as consent.
import assert from "node:assert/strict";
import { unresolvedPermissions } from "../server/agent/collaboration.mts";

const entry = (data: unknown) => ({ type: "custom", customType: "mobile-permission-request", data });
const other = { type: "custom", customType: "mobile-task-mode", data: { enabled: true } };
const message = { type: "message" };

assert.deepEqual(unresolvedPermissions([]), [], "an empty session has nothing to expire");
assert.deepEqual(unresolvedPermissions([other, message]), [], "unrelated entries are ignored");
assert.deepEqual(
  unresolvedPermissions([entry({ id: "a", tool: "bash", stage: "asked" }), entry({ id: "b", tool: "edit", stage: "asked" })]),
  [{ id: "a", tool: "bash" }, { id: "b", tool: "edit" }],
  "open requests keep their order",
);
assert.deepEqual(
  unresolvedPermissions([
    entry({ id: "a", tool: "bash", stage: "asked" }),
    entry({ id: "a", tool: "bash", stage: "resolved", decision: "Allow once" }),
    entry({ id: "b", tool: "edit", stage: "asked" }),
  ]),
  [{ id: "b", tool: "edit" }],
  "an answered request is not replayed",
);
assert.deepEqual(
  unresolvedPermissions([entry({ id: "a", stage: "asked" }), entry({ id: "c", tool: 42, stage: "asked" }), entry(null)]),
  [],
  "a damaged record is ignored instead of granting anything",
);
// Evidence: a request keeps when it was asked, so an expiry can be explained later.
assert.deepEqual(
  unresolvedPermissions([entry({ id: "a", tool: "bash", stage: "asked", at: "2026-12-16T00:00:00.000Z" })]),
  [{ id: "a", tool: "bash", at: "2026-12-16T00:00:00.000Z" }],
  "the request time travels with the open request",
);
assert.deepEqual(
  unresolvedPermissions([entry({ id: "a", tool: "bash", stage: "asked", at: 42 })]),
  [{ id: "a", tool: "bash" }],
  "a damaged time is dropped, the request still expires",
);
console.log("PASS only unanswered permission requests are reported, in order, with their time, and answers are never replayed");
