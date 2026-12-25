// AI 用量汇总查询: 聚合、筛选、分页、未知单列。隔离临时文件。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-mobile-usageq-"));
const file = path.join(tmp, "records.jsonl");
const { aiUsageQuery } = await import("../server/usage/ai-usage-query.mts");

const day = (d) => Date.parse(d);
const lines = [
	{ t: day("2026-01-01"), file: "/s/a", entry: "e1", provider: "intranet", model: "M1", purpose: "chat", status: "ok", usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 1 } },
	{ t: day("2026-01-01"), file: "/s/a", entry: "e2", provider: "intranet", model: "M2", purpose: "execute", status: "ok", usage: { input: 2, output: 7, cacheRead: 0, cacheWrite: 0 } },
	{ t: day("2026-01-02"), file: "/s/a", entry: "e3", provider: "openai", model: "M1", purpose: "chat", status: "ok", usage: { input: 4, output: 4, cacheRead: 2, cacheWrite: 0 } },
	{ t: day("2026-01-02"), file: "/s/a", entry: "e4", provider: "intranet", model: "M1", purpose: "plan", status: "no-usage" },
	{ t: day("2026-01-03"), file: "/s/a", entry: "e5", provider: "intranet", model: "M1", purpose: "compact", status: "interrupted" },
];
fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join("\n") + "\n");

// 全量: 已知总量不相加 reasoning, 未知单列
const all = aiUsageQuery(file);
assert.deepEqual(all.totalKnown, { requests: 3, input: 16, output: 16, cacheRead: 5, cacheWrite: 1, total: 38 });
assert.deepEqual(all.unknown, { requests: 2, noUsage: 1, interrupted: 1 });
assert.equal(all.days.length, 3);
assert.equal(all.days[0].total, 28);
assert.equal(all.records.total, 5);
assert.deepEqual(all.purposes.execute, { requests: 1, input: 2, output: 7, cacheRead: 0, cacheWrite: 0, total: 9 });
// 分时: 24 桶, 请求按本地小时落桶
assert.equal(all.hours.length, 24);
assert.equal(all.hours.reduce((s, h) => s + h.requests, 0), 5);
const day0 = new Date(day("2026-01-01"));
assert.ok(all.hours[day0.getHours()].requests >= 2, "first-day records land in their local hour");
// 模型按 provider+model 区分: intranet/M1 与 openai/M1 是两行
assert.equal(all.models.length, 3);
const qm1 = all.models.find(m => m.provider === "intranet" && m.model === "M1");
assert.equal(qm1.total, 10 + 5 + 3 + 1);

// 筛选: 日期范围、服务商、用途
assert.equal(aiUsageQuery(file, { from: "2026-01-02", to: "2026-01-03" }).records.total, 3);
assert.equal(aiUsageQuery(file, { provider: "intranet" }).records.total, 4);
assert.equal(aiUsageQuery(file, { purpose: "chat" }).records.total, 2);
// 同名不同服务商可区分: 只查 openai
assert.equal(aiUsageQuery(file, { provider: "openai", model: "M1" }).records.total, 1);

// 分页: 每页 2 条, 按时间升序
const page1 = aiUsageQuery(file, { page: 1, pageSize: 2 });
assert.deepEqual(page1.records.items.map(i => i.entry), ["e1", "e2"]);
assert.equal(aiUsageQuery(file, { page: 3, pageSize: 2 }).records.items.length, 1);

// 没有文件: 空结果不报错
const empty = aiUsageQuery(path.join(tmp, "none.jsonl"));
assert.equal(empty.records.total, 0);
assert.equal(empty.coverage.firstAt, null);

// 未归类单列: 不混进总量, 有独立说明
fs.writeFileSync(file + "-unattributed", JSON.stringify({ t: 1, file: "/c", entry: "u1", provider: "openai", model: "X", purpose: "chat", status: "ok", usage: { input: 9, output: 9, cacheRead: 0, cacheWrite: 0 } }) + "\n");
const withUn = aiUsageQuery(file, {}, file + "-unattributed");
assert.equal(withUn.totalKnown.requests, 3); // 未归类不进总量
assert.equal(withUn.unattributed.requests, 1);
assert.deepEqual(withUn.unattributed.providers, ["openai"]);

console.log("PASS ai-usage-query-test");
fs.rmSync(tmp, { recursive: true, force: true });
