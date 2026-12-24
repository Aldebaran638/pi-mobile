// The prompt settings: four kinds kept apart, defaults that match the running code, and overrides that keep variables.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chatGuidance, planPrompt } from "../server/agent/plan-draft.mts";
import { PROMPT_SETTINGS, listPromptSettings, promptSettingText, renderPromptTemplate, templateVariables } from "../server/prompts/prompt-config.mts";
import {
	CHAT_GUIDANCE,
	PLAN_MODE_RULE,
	RESUME_AFTER_CRASH,
	TASK_ASK_GOAL,
	TASK_BLOCKERS,
	TASK_MODE_OFF,
	TASK_MODE_ON_IDLE,
	TASK_MODE_ON_RUNNING,
	TASK_STEPS,
	TASK_VERIFY,
	resumeTailNotice,
	resumeUpdateFailed,
} from "../server/prompts/prompt-defaults.mts";

// --- one setting per text, no duplicates --------------------------------------------------------------
const ids = PROMPT_SETTINGS.map((setting) => setting.id);
assert.equal(new Set(ids).size, ids.length, "every setting id is unique");

const kinds = new Set(PROMPT_SETTINGS.map((setting) => setting.kind));
assert.deepEqual([...kinds].sort(), ["guard", "runtime", "template", "text"], "all four kinds are represented");

for (const setting of PROMPT_SETTINGS) {
	if (setting.kind === "guard" || setting.kind === "runtime") {
		assert.equal(setting.defaultText, undefined, `${setting.id} has no editable text`);
		assert.ok(setting.enforcedBy ?? setting.producedBy, `${setting.id} names the code behind it`);
	} else {
		assert.ok(setting.defaultText, `${setting.id} carries its default text`);
	}
}

// --- defaults are the text the running code uses ------------------------------------------------------
assert.equal(chatGuidance, CHAT_GUIDANCE, "plan mode reads the default, it does not keep a copy");
assert.equal(planPrompt, `${CHAT_GUIDANCE}\n${PLAN_MODE_RULE}`, "the plan prompt is built from the two defaults");
assert.equal(promptSettingText("chat-guidance"), CHAT_GUIDANCE);
assert.equal(promptSettingText("task-verify"), TASK_VERIFY);
assert.equal(promptSettingText("task-mode-on-running"), TASK_MODE_ON_RUNNING);
assert.equal(promptSettingText("task-mode-off"), TASK_MODE_OFF);
assert.equal(promptSettingText("resume-after-crash"), RESUME_AFTER_CRASH);

// The task prompt pieces must come from the defaults, not from text pasted back into the module.
const checklist = fs.readFileSync(path.join(import.meta.dirname, "..", "server", "tasks", "checklist.mts"), "utf8");
for (const [name, value] of [
	["TASK_ASK_GOAL", TASK_ASK_GOAL],
	["TASK_STEPS", TASK_STEPS],
	["TASK_BLOCKERS", TASK_BLOCKERS],
	["TASK_MODE_ON_IDLE", TASK_MODE_ON_IDLE],
] as const) {
	assert.ok(checklist.includes(name), `checklist.mts references ${name}`);
	assert.ok(!checklist.includes(value), `checklist.mts does not keep its own copy of ${name}`);
}

// --- templates keep their variables -------------------------------------------------------------------
const tailSetting = PROMPT_SETTINGS.find((setting) => setting.id === "resume-tail-notice");
assert.ok(tailSetting?.variables?.includes("tail"));
assert.equal(tailSetting.defaultText, resumeTailNotice("{{tail}}"), "the template default is the text the code builds");
assert.deepEqual(templateVariables(tailSetting.defaultText ?? ""), ["tail"]);
assert.equal(
	renderPromptTemplate("resume-update-failed", { reason: "候选构建失败" }),
	resumeUpdateFailed("候选构建失败"),
	"rendering the template equals the running code",
);
assert.throws(() => renderPromptTemplate("resume-tail-notice", {}), /缺少取值/);
assert.throws(() => promptSettingText("resume-tail-notice", { "resume-tail-notice": "改短了" }), /缺少模板变量/);

// --- overrides win, and nothing else changes ----------------------------------------------------------
const overrides = { "chat-guidance": "只说结论。" };
assert.equal(promptSettingText("chat-guidance", overrides), "只说结论。");
assert.equal(promptSettingText("task-verify", overrides), TASK_VERIFY, "an override never leaks into another setting");
const viewed = listPromptSettings(overrides);
assert.equal(viewed.find((setting) => setting.id === "chat-guidance")?.overridden, true);
assert.equal(viewed.find((setting) => setting.id === "task-verify")?.overridden, false);
assert.equal(listPromptSettings().filter((setting) => setting.overridden).length, 0, "empty overrides leave every default");

// --- guards and runtime data refuse to hand out text ---------------------------------------------------
assert.throws(() => promptSettingText("guard-permissions"), /由程序强制/);
assert.throws(() => promptSettingText("guard-host-update"), /由程序强制/);
assert.throws(() => promptSettingText("task-backlog"), /运行数据/);
assert.throws(() => promptSettingText("no-such-setting"), /未知的配置项/);
assert.throws(() => renderPromptTemplate("task-verify", {}), /不是模板/);

console.log("PASS prompt settings: four kinds, defaults from the running code, templates keep variables, guards stay code");