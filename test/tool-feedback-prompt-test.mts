// 工具反馈开关不再改写系统提示词：提醒文案只通过尾部状态通知注入，提示词管理里仍可覆盖或停用。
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
import { feedbackNotice } from "../server/agent/runtime-notice.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-tool-feedback-prompt-"));
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(root, "feedback");
try {
	const checklist = new Checklist();

	// Frozen prefix: toggling the switch never adds or removes the reminder from the system prompt.
	assert.equal(checklist.prompt().includes(TOOL_FEEDBACK), false, "关闭时系统提示词不带");
	assert.equal(planPromptWith().includes(TOOL_FEEDBACK), false, "计划提示词也不带");
	setToolFeedbackEnabled(true);
	assert.equal(checklist.prompt().includes(TOOL_FEEDBACK), false, "打开后系统提示词仍不带（改走尾部通知）");
	assert.equal(planPromptWith().includes(TOOL_FEEDBACK), false, "计划提示词也保持冻结");
	assert.equal(checklist.prompt({ texts: { "tool-feedback": "自定义的反馈提醒" } }).includes("自定义的反馈提醒"), false,
		"提示词层不再影响系统正文");

	// Tail notice: enabled text comes from the layer; disabled gives a non-retry notice.
	const enabledNotice = feedbackNotice(true, undefined, "自定义的反馈提醒");
	assert.equal(enabledNotice?.customType, "mobile-tool-feedback");
	assert.equal(enabledNotice?.display, false);
	assert.match(enabledNotice?.content ?? "", /<tool_feedback enabled="true">/);
	assert.match(enabledNotice?.content ?? "", /自定义的反馈提醒/);
	assert.equal(feedbackNotice(false, undefined, "自定义的反馈提醒"), undefined, "默认关闭且没有基线时不多发");
	assert.match(feedbackNotice(false, true, "")?.content ?? "", /工具反馈当前已关闭.*不要重试 feedback\.submit/s);
	assert.equal(feedbackNotice(true, true, "x"), undefined, "状态没变不重复");
	assert.match(feedbackNotice(true, undefined, "")?.content ?? "", /feedback\.submit/, "开关打开时恢复基线");
	const disabledNotice = feedbackNotice(true, undefined, null);
	assert.match(disabledNotice?.content ?? "", /<tool_feedback enabled="true">/);
	assert.equal((disabledNotice?.content ?? "").includes(TOOL_FEEDBACK), false, "显式停用不回退默认文案");
	assert.equal((disabledNotice?.content ?? "").includes("工具反馈当前已开启"), false);

	// 提示词管理：默认值可取回、可停用、可覆盖。
	assert.equal(promptSettingText("tool-feedback"), TOOL_FEEDBACK);
	const overridden = feedbackNotice(true, undefined, "自定义的反馈提醒");
	assert.equal(overridden?.content.includes("自定义的反馈提醒"), true);
	assert.equal(overridden?.content.includes(TOOL_FEEDBACK), false);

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

	setToolFeedbackEnabled(false);
	assert.equal(checklist.prompt().includes(TOOL_FEEDBACK), false);
	console.log("PASS tool-feedback prompt frozen, tail notice tested");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
