// Verify the selected thinking tier becomes the actual enable_thinking parameter in the payload
// sent to the intranet model. The intranet model uses thinkingFormat "qwen-chat-template" with
// thinkingLevelMap { off: null, ... }, so the "off" tier is excluded and every available tier
// sends enable_thinking=true. For contrast, the plain "qwen" format sends enable_thinking=false
// for off. The payload is constructed client-side, so a local HTTP receiver sees exactly what
// the intranet model would receive. We report only the observed parameter; we do not infer what
// the model server does with it.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { getSupportedThinkingLevels } from "../server/agent/pi.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "thinking-param-"));
process.env.PI_OFFLINE = "1";
const payloads: unknown[] = [];
const fixture = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	payloads.push(JSON.parse(raw));
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
	res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
	res.end("data: [DONE]\n\n");
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
assert.ok(address && typeof address !== "string");
const thinkingLevelMap = { off: null, minimal: "low", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" };
// The intranet provider (Muse-Glimmer): qwen-chat-template thinking format, off excluded via off:null.
const qwenChatTemplate = {
	baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture",
	compat: { supportsReasoningEffort: false, thinkingFormat: "qwen-chat-template" },
	models: [{ id: "probe", reasoning: true, thinkingLevelMap, contextWindow: 32000, maxTokens: 8192 }],
};
// A plain "qwen" format provider for contrast, with off available (no off:null), so off sends
// enable_thinking=false. This shows the mapping distinguishes tiers when the model allows off.
const qwenPlain = {
	...qwenChatTemplate,
	compat: { supportsReasoningEffort: false, thinkingFormat: "qwen" },
	models: [{ id: "probe", reasoning: true, thinkingLevelMap: { minimal: "low", low: "low", high: "high" }, contextWindow: 32000, maxTokens: 8192 }],
};
const chatTemplateModel = qwenChatTemplate.models[0];
assert.ok(!getSupportedThinkingLevels(chatTemplateModel).includes("off"), "the intranet model excludes the off tier (off:null)");
assert.ok(getSupportedThinkingLevels(chatTemplateModel).includes("minimal"), "the intranet model's lowest tier is minimal");

async function capture(provider: typeof qwenChatTemplate, tier: string): Promise<Record<string, unknown>> {
	const providerName = provider.compat.thinkingFormat;
	const dir = path.join(root, providerName);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "models.json"), JSON.stringify({ providers: { [providerName]: provider } }));
	fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ defaultProvider: providerName, defaultModel: "probe" }));
	const manager = SessionManager.create(dir, path.join(dir, "sessions"));
	const { session } = await createAgentSession({ cwd: dir, agentDir: dir, sessionManager: manager });
	session.setThinkingLevel(tier as never);
	await session.prompt("say hi", { expandPromptTemplates: false });
	return payloads.at(-1) as Record<string, unknown>;
}
try {
	// Intranet model (qwen-chat-template): every available tier sends enable_thinking=true.
	const minimal = await capture(qwenChatTemplate, "minimal");
	assert.equal((minimal.chat_template_kwargs as Record<string, unknown>).enable_thinking, true, "intranet model minimal sends enable_thinking=true");
	const high = await capture(qwenChatTemplate, "high");
	assert.equal((high.chat_template_kwargs as Record<string, unknown>).enable_thinking, true, "intranet model high sends enable_thinking=true");
	// The qwen-chat-template format sends no graded reasoning_effort; only the binary switch is observed.
	assert.equal(high.reasoning_effort, undefined, "no graded effort is sent for qwen-chat-template");
	// Plain qwen format: off sends enable_thinking=false, high sends true. The mapping distinguishes tiers.
	const offPlain = await capture(qwenPlain, "off");
	assert.equal(offPlain.enable_thinking, false, "plain qwen off sends enable_thinking=false");
	const highPlain = await capture(qwenPlain, "high");
	assert.equal(highPlain.enable_thinking, true, "plain qwen high sends enable_thinking=true");
	const report = "intranet model (qwen-chat-template): off excluded, minimal/high -> chat_template_kwargs.enable_thinking=true, no graded effort; plain qwen: off -> enable_thinking=false, high -> true";
	console.log("PASS thinking param: " + report);
} finally {
	fixture.close();
	fs.rmSync(root, { recursive: true, force: true });
}
