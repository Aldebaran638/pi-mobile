// 容器会话的 assistant 历史与实时共享稳定身份（请求时间戳），无用量时不补字段。
import assert from "node:assert/strict";
import { containerAssistantHistoryId, containerHistory } from "../server/containers/container-chat.mts";

const usage = { input: 10, output: 5, cacheRead: 2, cacheWrite: 1, totalTokens: 18, cost: { input: 0.1, output: 0.2, cacheRead: 0.01, cacheWrite: 0.02, total: 0.33 } };
const messages = [
	{ role: "user", content: "hi", timestamp: 1000 },
	{ role: "assistant", content: [{ type: "text", text: "ok" }], model: "m", provider: "p", usage, stopReason: "stop", timestamp: 1100 },
	{ role: "assistant", content: [], model: "m", provider: "p", stopReason: "error", errorMessage: "failed", timestamp: 1200 },
];
const history = containerHistory(messages) as Array<Record<string, unknown>>;
const good = history.find(item => item.messageTimestamp === 1100)!;
const failed = history.find(item => item.messageTimestamp === 1200)!;
assert.equal(good.historyId, "container:assistant:1100");
assert.equal(good.historyId, containerAssistantHistoryId({ role: "assistant", timestamp: 1100 }));
assert.deepEqual(good.usage, usage);
assert.equal(failed.historyId, "container:assistant:1200");
assert.ok(!("usage" in failed), "无用量时历史项不带 usage");
console.log("PASS container history identity: assistant timestamp id matches live side, missing usage omitted");
