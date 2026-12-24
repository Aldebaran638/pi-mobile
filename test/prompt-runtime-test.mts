// Prompt layers bound to the moment a request is built: edits apply to the next turn, projects stay apart.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { planPrompt, planPromptWith } from "../server/agent/plan-draft.mts";
import { promptText, promptTexts, summarizationPrompts } from "../server/prompts/prompt-runtime.mts";
import { SUMMARIZATION_PROMPT, SUMMARIZATION_SYSTEM_PROMPT } from "../server/agent/pi.mts";
import { layerPaths, writeLayer } from "../server/prompts/prompt-layers.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-runtime-"));
const agent = path.join(scratch, "agent");
const alpha = path.join(scratch, "alpha");
const beta = path.join(scratch, "beta");
for (const dir of [agent, alpha, beta]) fs.mkdirSync(path.join(dir, ".pi"), { recursive: true });
// Isolate the global tool-feedback switch so a user's local toggle cannot change the plan prompt.
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(scratch, "feedback");
const ID = "chat-guidance";

// --- nothing configured: the defaults are what the request carries -------------------------------------
const initial = promptTexts(alpha, agent);
assert.equal(initial.error, undefined);
assert.equal(promptText(ID, initial), promptTexts(beta, agent).texts[ID], "both projects start from the same default");
assert.ok(!initial.disabled.includes(ID));
assert.equal(planPromptWith(initial), planPrompt, "with no layer set, the plan prompt is exactly the old text");

// --- a write applies to the next read, without restarting anything ------------------------------------
writeLayer(layerPaths(alpha, agent).global, ID, { mode: "replace", text: "改过的汇报要求" });
assert.equal(promptText(ID, promptTexts(alpha, agent)), "改过的汇报要求", "the next request sees the new text");
// The global layer belongs to this user, so it applies to every project.
assert.equal(promptText(ID, promptTexts(beta, agent)), "改过的汇报要求");

writeLayer(layerPaths(alpha, agent).project, ID, { mode: "append", text: "（本项目补充）" });
assert.equal(promptText(ID, promptTexts(alpha, agent)), "改过的汇报要求（本项目补充）", "project appends to the global text");
assert.equal(promptText(ID, promptTexts(beta, agent)), "改过的汇报要求", "another project does not get this project's append");

// --- disable removes the segment from the request ------------------------------------------------------
writeLayer(layerPaths(alpha, agent).project, ID, { mode: "disable", text: "" });
const disabled = promptTexts(alpha, agent);
assert.ok(disabled.disabled.includes(ID), "the setting is reported as disabled");
assert.equal(promptText(ID, disabled), "", "a disabled setting contributes no text");
assert.equal(disabled.texts[ID], undefined, "and is absent from the resolved texts");
const plan = planPromptWith(disabled);
assert.ok(!plan.includes("改过的汇报要求"), "the plan prompt drops the disabled segment");
assert.ok(plan.includes("计划模式"), "the rest of the plan rule still applies");

// --- restoring goes back to the default for the next request ------------------------------------------
writeLayer(layerPaths(alpha, agent).project, ID, null);
writeLayer(layerPaths(alpha, agent).global, ID, null);
assert.equal(promptText(ID, promptTexts(alpha, agent)), initial.texts[ID], "revoking both layers restores the default");

// --- template variables survive the round trip --------------------------------------------------------
writeLayer(layerPaths(alpha, agent).global, "resume-tail-notice", { mode: "replace", text: "中断前：{{tail}}" });
assert.equal(promptText("resume-tail-notice", promptTexts(alpha, agent)), "中断前：{{tail}}");

// --- a damaged layer file falls back to defaults instead of breaking the turn -------------------------
fs.writeFileSync(layerPaths(beta, agent).global, "{ not json");
const broken = promptTexts(beta, agent);
assert.match(broken.error ?? "", /读取失败/);
assert.equal(broken.error?.includes("默认文本"), true, "the reason says the defaults are in force");
assert.equal(promptText(ID, broken), initial.texts[ID], "a damaged file never leaves the turn without text");

// --- the compaction settings really reach the four fields Pi accepts ---------------------------------
// The damaged-file case above wrote into the shared global layer; restore it before continuing.
fs.writeFileSync(layerPaths(alpha, agent).global, JSON.stringify({ settings: {} }));
const before = summarizationPrompts(promptTexts(alpha, agent));
assert.equal(before.system, SUMMARIZATION_SYSTEM_PROMPT, "without an edit the built-in system text is used");
assert.equal(before.initial, SUMMARIZATION_PROMPT);

writeLayer(layerPaths(alpha, agent).project, "compaction-initial", { mode: "replace", text: "自定义压缩指令" });
const edited = summarizationPrompts(promptTexts(alpha, agent));
assert.equal(edited.initial, "自定义压缩指令", "an edited setting reaches Pi");
assert.equal(edited.system, SUMMARIZATION_SYSTEM_PROMPT, "the other fields keep their defaults");

writeLayer(layerPaths(alpha, agent).project, "compaction-initial", { mode: "disable", text: "" });
assert.equal(summarizationPrompts(promptTexts(alpha, agent)).initial, SUMMARIZATION_PROMPT,
	"disabling falls back to the built-in text instead of sending an empty instruction");

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS prompt runtime: next-turn effect, project isolation, disable and restore, damaged file falls back");