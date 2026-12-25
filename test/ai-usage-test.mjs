// AI 用量埋点: 追加、去重、重启恢复、中断与无用量状态。隔离 HOME。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-mobile-usage-"));
fs.rmSync(tmp, { recursive: true, force: true });
const { UsageRecorder } = await import("../server/usage/ai-usage.mts");

const dir = path.join(tmp, "usage");
const file = path.join(dir, "records.jsonl");
const rec = new UsageRecorder(dir);
assert.equal(rec.path, file);

// 普通调用: 带 usage
const m1 = { id: "e1", provider: "intranet", model: "Muse-Glimmer-1.5-30B", timestamp: 1000,
	role: "assistant", stopReason: "stop", content: [], usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 1, reasoning: 2 } };
assert.equal(rec.recordAssistant(m1, "/s/a.jsonl", "chat"), true);

// 重复 entryId: 拒收
const dup = { ...m1 };
assert.equal(rec.recordAssistant(dup, "/s/a.jsonl", "chat"), false);

// 无 usage: 请求照计, 状态 no-usage
const m2 = { id: "e2", provider: "openai-codex", model: "gpt-x", timestamp: 2000,
	role: "assistant", stopReason: "stop", content: [] };
assert.equal(rec.recordAssistant(m2, "/s/a.jsonl", "plan"), true);

// 压缩: 成功 / 中断
assert.equal(rec.recordCompaction("/s/a.jsonl", { usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }, false), true);
assert.equal(rec.recordCompaction("/s/a.jsonl", undefined, true), true);

// 中断回合: 保留 interrupted
assert.equal(rec.recordInterrupted("/s/a.jsonl", "intranet", "Muse-Glimmer-1.5-30B", "execute"), true);

const lines = fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
assert.equal(lines.length, 5);
assert.deepEqual(lines[0], { t: 1000, file: "/s/a.jsonl", entry: "e1", provider: "intranet", model: "Muse-Glimmer-1.5-30B", purpose: "chat", status: "ok", usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 1, reasoning: 2 } });
assert.equal(lines[1].status, "no-usage");
assert.equal(lines[2].purpose, "compact");
assert.equal(lines[3].status, "interrupted");
assert.equal(lines[4].purpose, "execute");

// 重启: 新实例从文件恢复去重集, 旧 entryId 不再重复计
const rec2 = new UsageRecorder(dir);
assert.equal(rec2.recordAssistant({ ...m1 }, "/s/a.jsonl", "chat"), false);
assert.equal(rec2.recordAssistant({ ...m1, id: "e3" }, "/s/a.jsonl", "chat"), true);
assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 6);

// 记录不含正文: 行里没有 content 字段
for (const line of fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse)) assert.ok(!("content" in line));

console.log("PASS ai-usage-test");
fs.rmSync(tmp, { recursive: true, force: true });
