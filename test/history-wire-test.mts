// 大历史条目按需加载骨架：保留原 kind 与配对字段，只剥离正文；分页仍按原始大小剥离后的字节计。
import assert from "node:assert/strict";
import { historyPage, historyWireItem } from "../server/sessions/history-page.mts";

const big = "长".repeat(20_000);
const stamp = "2026-01-01T00:00:00.000Z";

const tool = { kind: "toolResult", historyId: "h-tool", timestamp: stamp, toolCallId: "call-1", toolName: "read", isError: false, text: big, details: { diff: big } };
const toolWire = historyWireItem(tool).wire;
assert.equal(toolWire.kind, "toolResult");
assert.equal(toolWire.toolCallId, "call-1");
assert.equal(toolWire.toolName, "read");
assert.equal(toolWire.isError, false);
assert.equal(toolWire.historyId, "h-tool");
assert.equal(toolWire.bodyDeferred, true);
assert.ok((toolWire.deferredBytes as number) > 20_000);
assert.ok(!("text" in toolWire) && !("details" in toolWire), "toolResult 正文与 details 不随首屏传输");

const bash = { kind: "bash", historyId: "h-bash", timestamp: stamp, command: "cat big", output: big, exitCode: 0, excluded: true, cancelled: false, truncated: true };
const bashWire = historyWireItem(bash).wire;
assert.deepEqual(
	{ kind: bashWire.kind, command: bashWire.command, exitCode: bashWire.exitCode, excluded: bashWire.excluded, cancelled: bashWire.cancelled, truncated: bashWire.truncated },
	{ kind: "bash", command: "cat big", exitCode: 0, excluded: true, cancelled: false, truncated: true },
);
assert.ok(!("output" in bashWire));

for (const kind of ["compaction", "branch"] as const) {
	const wire = historyWireItem({ kind, historyId: `h-${kind}`, timestamp: stamp, summary: big, tokensBefore: 1234 }).wire;
	assert.equal(wire.kind, kind);
	assert.equal(wire.tokensBefore, 1234);
	assert.ok(!("summary" in wire));
	assert.equal(wire.bodyDeferred, true);
}

const assistant = {
	kind: "assistant", historyId: "h-a", timestamp: stamp, messageTimestamp: 123, model: "m", provider: "p", usage: { input: 1 }, stopReason: "toolUse",
	parts: [
		{ type: "thinking", text: big },
		{ type: "text", text: big },
		{ type: "toolCall", toolCallId: "call-1", toolName: "read", args: { path: "big.log" } },
		{ type: "toolCall", toolCallId: "call-2", toolName: "grep", args: { pattern: "x" } },
	],
};
const assistantWire = historyWireItem(assistant).wire;
assert.equal(assistantWire.kind, "assistant");
assert.equal(assistantWire.model, "m");
assert.deepEqual(assistantWire.usage, { input: 1 });
const noUsageWire = historyWireItem({ ...assistant, usage: undefined }).wire;
assert.ok(!("usage" in noUsageWire), "无用量时不带 usage，而不是补 0");
const parts = assistantWire.parts as Array<Record<string, unknown>>;
assert.equal(parts.length, 4, "全部 part 骨架都保留");
assert.deepEqual(parts[2], assistant.parts[2]);
assert.deepEqual(parts[3], assistant.parts[3]);
assert.equal(parts[0]?.text, "");
assert.equal(parts[1]?.text, "");
assert.ok(!JSON.stringify(assistantWire).includes(big.slice(0, 50)));

const customWire = historyWireItem({ kind: "custom", historyId: "h-c", timestamp: stamp, customType: "mobile-update", text: big }).wire;
assert.deepEqual({ kind: customWire.kind, customType: customWire.customType, bodyDeferred: customWire.bodyDeferred }, { kind: "custom", customType: "mobile-update", bodyDeferred: true });
assert.ok(!("text" in customWire));
const userWire = historyWireItem({ kind: "user", historyId: "h-u", timestamp: stamp, text: big }).wire;
assert.equal(userWire.kind, "user");
assert.ok(!("text" in userWire));
const systemWire = historyWireItem({ kind: "system", historyId: "h-s", timestamp: stamp, tone: "warn", text: big }).wire;
assert.deepEqual({ kind: systemWire.kind, tone: systemWire.tone, bodyDeferred: systemWire.bodyDeferred }, { kind: "system", tone: "warn", bodyDeferred: true });
assert.ok(!("text" in systemWire));

const small = { kind: "user", historyId: "h-small", timestamp: stamp, text: "hi" };
assert.equal(historyWireItem(small).wire, small, "小项保持原对象");
const page = historyPage([
	{ kind: "user", historyId: "h-1", timestamp: stamp, text: "first" },
	{ kind: "toolResult", historyId: "h-2", timestamp: stamp, toolCallId: "call-2", toolName: "read", isError: false, text: big, details: { diff: big } },
], "/s.jsonl");
assert.equal(page.history.length, 2);
assert.equal(page.history[1].kind, "toolResult");
assert.equal(page.history[1].toolCallId, "call-2");
assert.ok(!("text" in page.history[1]));
assert.equal(page.historyPage.before, null);
console.log("PASS history wire: skeleton keeps kind/pairing fields, strips bodies and paginates");
