// 工具反馈提醒的注入：开关关着时普通与计划模式都不带；打开后每轮带上；
// 提示词管理里可覆盖、可单独停用；来源目录登记了提醒与 feedback.submit 两条。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Checklist } from "../server/tasks/checklist.mts";
import { planPromptWith } from "../server/agent/plan-draft.mts";
import { TOOL_FEEDBACK } from "../server/prompts/prompt-defaults.mts";
import { promptSettingText } from "../server/prompts/prompt-config.mts";
import { listPromptSources } from "../server/prompts/prompt-sources.mts";
import { setToolFeedbackEnabled } from "../server/agent/tool-feedback-store.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-tool-feedback-prompt-"));
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(root, "feedback");
try {
	const checklist = new Checklist();

	// 默认关闭：两种模式都不带这条提醒。
	assert.equal(checklist.prompt().includes(TOOL_FEEDBACK), false, "关闭时普通模式不带");
	assert.equal(planPromptWith().includes(TOOL_FEEDBACK), false, "关闭时计划模式不带");

	setToolFeedbackEnabled(true);
	assert.equal(checklist.prompt().includes(TOOL_FEEDBACK), true, "打开后普通模式每轮带上");
	assert.equal(planPromptWith().includes(TOOL_FEEDBACK), true, "打开后计划模式也带上");

	// 提示词管理：可覆盖、可单独停用、默认值可取回。
	assert.equal(promptSettingText("tool-feedback"), TOOL_FEEDBACK);
	const overridden = checklist.prompt({ texts: { "tool-feedback": "自定义的反馈提醒" } });
	assert.equal(overridden.includes("自定义的反馈提醒"), true);
	assert.equal(overridden.includes(TOOL_FEEDBACK), false);
	assert.equal(checklist.prompt({ disabled: ["tool-feedback"] }).includes(TOOL_FEEDBACK), false, "单独停用后不注入");
	assert.equal(planPromptWith({ texts: { "tool-feedback": "计划里的提醒" } }).includes("计划里的提醒"), true);

	// 来源目录：提醒与工具声明两条都登记。
	const cwd = path.join(root, "project");
	const agentDir = path.join(root, "agent");
	fs.mkdirSync(cwd, { recursive: true });
	fs.mkdirSync(agentDir, { recursive: true });
	const sources = listPromptSources({ cwd, agentDir });
	const reminder = sources.find(item => item.id === "mobile-tool-feedback");
	assert.ok(reminder, "提醒登记在来源目录");
	assert.equal(reminder?.layer, "messages");
	assert.equal(reminder?.dynamic, true);
	assert.match(reminder?.location ?? "", /TOOL_FEEDBACK/);
	const declaration = sources.find(item => item.id === "tool-feedback");
	assert.ok(declaration, "feedback.submit 的工具声明登记在来源目录");
	assert.equal(declaration?.layer, "tools");
	assert.match(declaration?.location ?? "", /feedback\.submit/);

	// 关掉后立刻又不带。
	setToolFeedbackEnabled(false);
	assert.equal(checklist.prompt().includes(TOOL_FEEDBACK), false);
	assert.equal(planPromptWith().includes(TOOL_FEEDBACK), false);
	console.log("PASS tool-feedback prompt");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
