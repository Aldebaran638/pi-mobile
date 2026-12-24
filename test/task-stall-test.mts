// Stall policy: keep going, ask the model to self-check once, then stop for the user.
import assert from "node:assert/strict";
import { progressTokens, stallLimitFrom, stallStep } from "../server/tasks/task-stall.mts";

assert.equal(stallStep(1, 3, false), "continue", "the default limit never wastes a self-check round");
assert.equal(stallStep(2, 3, false), "continue");
assert.equal(stallStep(3, 3, false), "pause", "a three-round limit still pauses at three");
assert.equal(stallStep(3, 5, false), "replan", "five rounds asks for a self-check at three");
assert.equal(stallStep(3, 5, true), "continue", "the self-check happens once");
assert.equal(stallStep(4, 5, true), "continue", "progress gets another round");
assert.equal(stallStep(5, 5, true), "pause", "five rounds without progress pauses");
assert.equal(stallStep(9, 5, false), "pause");

assert.equal(stallLimitFrom(undefined), 3, "missing settings keep the default");
assert.equal(stallLimitFrom({ mobile: { taskStallRounds: 5 } }), 5, "an explicit limit is honoured");
assert.equal(stallLimitFrom({ mobile: { taskStallRounds: 2 } }), 3, "a too-small limit falls back");
assert.equal(stallLimitFrom({ mobile: { taskStallRounds: 99 } }), 3, "an absurd limit falls back");
assert.equal(stallLimitFrom({ mobile: { taskStallRounds: "5" } }), 3, "a non-number falls back");
console.log("PASS stall policy keeps the default and only a valid setting enables the self-check round");

// 进展记号：完成项、新解除的阻塞、新证据各算一次；重复做同一件事不再算新进展。
const counted = new Set<string>();
const blocked = new Set<string>();
const row = (id: string, status: string, proof?: string) => ({ id, status, ...(proof ? { proof } : {}) });
progressTokens([row("A", "done")], blocked, counted);
assert.equal(counted.size, 1, "a finished item is progress");
progressTokens([row("A", "done")], blocked, counted);
assert.equal(counted.size, 1, "the same finished item cannot be counted twice");
progressTokens([row("B", "blocked")], blocked, counted);
assert.equal(counted.size, 1, "a blocker is not progress by itself");
progressTokens([row("B", "pending")], blocked, counted);
assert.equal(counted.size, 2, "a blocker that stopped blocking is progress");
progressTokens([row("A", "done", "uploads/a.png")], blocked, counted);
assert.equal(counted.size, 3, "new evidence on a finished item is progress");
progressTokens([row("A", "done", "uploads/a.png")], blocked, counted);
assert.equal(counted.size, 3, "the same evidence is not new again");
progressTokens([row("A", "done", "uploads/b.png")], blocked, counted);
assert.equal(counted.size, 4, "different evidence counts again");
progressTokens([row("C", "active")], blocked, counted);
assert.equal(counted.size, 4, "work in progress without a result is not progress");
console.log("PASS progress counts each finished item, resolved blocker and new evidence once");

