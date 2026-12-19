// Verify the experiment config's capability hints and edit validation: unsupported options are
// rejected with a reason (never silently ignored), a model not in the available list is refused and
// never swapped, guarded tools are not switchable, and valid edits are applied.
import assert from "node:assert/strict";
import { capabilityHints, applyExperimentEdit, type ExperimentConfig } from "../server/experiment-config.mts";

const reasoningModel = { provider: "qwen-lan", id: "probe", reasoning: true, thinkingLevelMap: { off: null, low: "low", high: "high" } };
const plainModel = { provider: "other", id: "plain", reasoning: false };
const config: ExperimentConfig = {
	model: reasoningModel,
	thinkingLevel: "low",
	availableModels: [reasoningModel, plainModel],
	tools: { registered: ["read", "bash", "mobile.restart"], active: ["read", "bash"], protected: ["mobile.restart"] },
	systemPrompt: "base",
};

// Capability hints: a reasoning model offers its non-null levels; a non-reasoning model offers none.
const hints = capabilityHints(config);
const thinkingHint = hints.find((hint) => hint.param === "thinkingLevel");
assert.equal(thinkingHint?.supported, true);
assert.deepEqual(thinkingHint?.available, ["low", "high"], "off is mapped to null and is not offered");
const modelHint = hints.find((hint) => hint.param === "model");
assert.deepEqual(modelHint?.available, ["qwen-lan/probe", "other/plain"]);
const nonReasoning = capabilityHints({ ...config, model: plainModel }).find((hint) => hint.param === "thinkingLevel");
assert.equal(nonReasoning?.supported, false);
assert.deepEqual(nonReasoning?.available, [], "a non-reasoning model has no thinking tiers");

// A valid edit is applied.
const ok = applyExperimentEdit(config, { thinkingLevel: "high", temperature: 0.2 });
assert.equal(ok.rejected.length, 0);
assert.equal(ok.nextConfig.thinkingLevel, "high");
assert.equal(ok.nextConfig.temperature, 0.2);
assert.equal(ok.modelSwapped, false);

// An unsupported thinking tier on a reasoning model is rejected, not clamped silently.
const badLevel = applyExperimentEdit(config, { thinkingLevel: "off" });
assert.equal(badLevel.rejected.length, 1);
assert.match(badLevel.rejected[0].reason, /无「off」档/);
assert.equal(badLevel.nextConfig.thinkingLevel, "low", "the config is unchanged when the edit is rejected");

// A thinking tier on a non-reasoning model is rejected.
const badReasoning = applyExperimentEdit({ ...config, model: plainModel, thinkingLevel: "off" }, { thinkingLevel: "high" });
assert.equal(badReasoning.rejected.length, 1);
assert.match(badReasoning.rejected[0].reason, /不支持思考档/);

// A model not in the available list is refused; the model is never swapped to make it work.
const unknownModel = applyExperimentEdit(config, { model: { provider: "nope", id: "ghost" } });
assert.equal(unknownModel.rejected.length, 1);
assert.match(unknownModel.rejected[0].reason, /不在可用列表/);
assert.equal(unknownModel.modelSwapped, false);
assert.equal(unknownModel.nextConfig.model.id, "probe", "the original model is kept");

// A valid model switch is applied and recorded as a swap.
const swapped = applyExperimentEdit(config, { model: { provider: "other", id: "plain" } });
assert.equal(swapped.modelSwapped, true);
assert.equal(swapped.nextConfig.model.id, "plain");

// Guarded tools cannot be enabled or disabled; unregistered tools are refused.
const guardOn = applyExperimentEdit(config, { enableTools: ["mobile.restart"] });
assert.equal(guardOn.rejected.length, 1);
assert.match(guardOn.rejected[0].reason, /程序保护/);
assert.ok(!guardOn.nextConfig.tools.active.includes("mobile.restart"));
const guardOff = applyExperimentEdit(config, { disableTools: ["mobile.restart"] });
assert.equal(guardOff.rejected.length, 1);
assert.deepEqual(guardOff.nextConfig.tools.active, ["read", "bash"], "the guard cannot be disabled and the active set is unchanged");
const unregistered = applyExperimentEdit(config, { enableTools: ["teleport"] });
assert.equal(unregistered.rejected.length, 1);
assert.match(unregistered.rejected[0].reason, /未在此会话注册/);

// Disabling a real tool removes it from the active set.
const disabled = applyExperimentEdit(config, { disableTools: ["bash"] });
assert.deepEqual(disabled.nextConfig.tools.active, ["read"]);

console.log("PASS experiment config: capability hints, explicit rejection, no silent model swap, guarded tools");
