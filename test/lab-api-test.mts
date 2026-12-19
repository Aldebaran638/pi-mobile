// Verify the lab API: capture a savepoint, list it, establish two groups that differ only in the
// variable, compare them clean, and confirm an unknown savepoint is rejected.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createLabState, captureSavepoint, listSavepoints, establishLabGroup, listGroups, compareLabGroups } from "../server/lab-api.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-api-"));
const project = path.join(root, "proj");
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(path.join(project, "a.txt"), "hello");

const state = createLabState(root);
const { id } = captureSavepoint(state, project);
assert.ok(id, "a savepoint id is returned");
const saves = listSavepoints(state);
assert.equal(saves.length, 1, "one savepoint listed");
assert.equal(saves[0].files, 1, "the savepoint has the one file");

const detector = { version: "v1", threshold: 3 };
const caps = { maxRequests: 10 };
const a = establishLabGroup(state, { id: "g-a", label: "baseline", savepointId: id, task: "t", version: "1", detector, caps, variable: { param: "systemPrompt", value: "base" } });
assert.ok(!a.error, "group A established");
const b = establishLabGroup(state, { id: "g-b", label: "treatment", savepointId: id, task: "t", version: "1", detector, caps, variable: { param: "systemPrompt", value: "base + extra" } });
assert.ok(!b.error, "group B established");
assert.equal(listGroups(state).length, 2, "two groups listed");

const cmp = compareLabGroups(state, "g-a", "g-b");
assert.ok(!cmp.error, "comparison succeeds");
assert.equal(cmp.comparison.clean, true, "the groups differ only in the variable");

const missing = establishLabGroup(state, { id: "g-c", label: "x", savepointId: "nope", task: "t", version: "1", detector, caps, variable: { param: "p", value: "v" } });
assert.equal(missing.error, "保存点不存在", "an unknown savepoint is rejected");

const unknownGroup = compareLabGroups(state, "g-a", "nope");
assert.equal(unknownGroup.error, "分组不存在", "an unknown group is rejected");

fs.rmSync(root, { recursive: true, force: true });
console.log("PASS lab api: capture, list, establish, clean comparison, and rejection of unknown savepoint and group");
