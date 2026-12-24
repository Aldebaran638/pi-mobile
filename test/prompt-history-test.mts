// History of prompt writes: who changed what, what it replaced, refusing stale writes, and restoring a version.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promptSettingText } from "../server/prompts/prompt-config.mts";
import { diffText, fingerprint, historyPath, listHistory } from "../server/prompts/prompt-history.mts";
import { layerPaths, readLayer, readLayers, resolveSetting, writeLayer } from "../server/prompts/prompt-layers.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-history-"));
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });
fs.mkdirSync(agent, { recursive: true });
const paths = layerPaths(cwd, agent);
const ID = "chat-guidance";
const DEFAULT = promptSettingText(ID);

// --- the first write records the default it replaced ---------------------------------------------------
writeLayer(paths.global, ID, { mode: "replace", text: "第一版" });
let history = listHistory(paths.global, ID);
assert.equal(history.length, 1);
assert.equal(history[0]?.actor, "user", "a phone write is recorded as the user");
assert.equal(history[0]?.before, null, "nothing was there before the first write");
assert.deepEqual(history[0]?.after, { mode: "replace", text: "第一版" });
assert.ok(history[0]?.at, "every entry carries a timestamp");

// --- the second write records what the first left ------------------------------------------------------
writeLayer(paths.global, ID, { mode: "append", text: "补充" }, { actor: "ai" });
history = listHistory(paths.global, ID);
assert.equal(history.length, 2);
assert.deepEqual(history[0]?.before, { mode: "replace", text: "第一版" }, "newest first, and it remembers the previous value");
assert.equal(history[0]?.actor, "ai", "an assistant write is recorded as the ai");

// --- a stale writer is refused instead of overwriting --------------------------------------------------
const stale = fingerprint({ mode: "replace", text: "第一版" });
assert.throws(
	() => writeLayer(paths.global, ID, { mode: "replace", text: "旧页面改的" }, { expect: stale }),
	/已被别处改过/,
);
assert.equal(resolveSetting(ID, readLayers(paths)).text, `${DEFAULT}补充`, "the refused write changed nothing; the append stays");

// The fingerprint the writer actually saw is accepted.
const current = fingerprint(readLayer(paths.global).settings[ID]);
writeLayer(paths.global, ID, { mode: "replace", text: "第二版" }, { expect: current });
assert.equal(resolveSetting(ID, readLayers(paths)).text, "第二版");

// --- restoring a version puts back the value that was there --------------------------------------------
const target = listHistory(paths.global, ID).find((entry) => entry.after?.text === "第一版");
assert.ok(target, "the version with the first text is in the history");
writeLayer(target.file, target.id, target.before, { actor: "restore" });
assert.equal(resolveSetting(ID, readLayers(paths)).effective, "default", "restoring the oldest entry removes the override");
assert.equal(resolveSetting(ID, readLayers(paths)).text, DEFAULT);
const afterRestore = listHistory(paths.global, ID);
assert.equal(afterRestore[0]?.actor, "restore", "a restore is itself recorded and can be undone");

// --- revoking is recorded too, so an accidental delete is visible --------------------------------------
writeLayer(paths.project, ID, { mode: "replace", text: "项目版" });
writeLayer(paths.project, ID, null);
const projectHistory = listHistory(paths.project, ID);
assert.equal(projectHistory[0]?.after, null, "the revoke is recorded as an empty result");
assert.deepEqual(projectHistory[0]?.before, { mode: "replace", text: "项目版" }, "and keeps the removed text");
assert.equal(paths.project === paths.global, false, "each layer keeps its own history file");
assert.ok(fs.existsSync(historyPath(paths.project)));

// --- text difference is enough for a phone, and a torn history line is skipped ------------------------
assert.deepEqual(diffText("同一行\n改前", "同一行\n改后"), { removed: ["改前"], added: ["改后"] });
assert.deepEqual(diffText("一样", "一样"), { removed: [], added: [] });
fs.appendFileSync(historyPath(paths.global), "{ broken\n");
assert.ok(listHistory(paths.global, ID).length >= 1, "a torn line does not blank the history");

// --- a history file never leaks into the layer itself --------------------------------------------------
assert.ok(!fs.readFileSync(paths.global, "utf8").includes("restore"), "the layer file holds settings only");

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS prompt history: who and what, stale writes refused, restore and revoke recorded, diff and torn lines");