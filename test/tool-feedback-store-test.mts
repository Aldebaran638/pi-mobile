// 工具反馈的全局汇总池：默认关闭、去重、上限先清最旧的已处理项、原子写与权限 600、坏文件不被覆盖。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-tool-feedback-"));
process.env.PI_MOBILE_FEEDBACK_DIR = path.join(dir, "tool-feedback");
const store = await import("../server/agent/tool-feedback-store.mts");
const { readToolFeedback, submitToolFeedback, setToolFeedbackStatus, deleteToolFeedback, setToolFeedbackEnabled, feedbackFile, feedbackSettingsFile } = store;

// 缺文件：空池，开关默认关闭。
const empty = readToolFeedback();
assert.deepEqual(empty.items, []);
assert.equal(empty.enabled, false, "默认关闭");
assert.equal(empty.revision.length, 16);

// 打开开关：写到同目录 settings.json（600），池仍是空的。
setToolFeedbackEnabled(true);
assert.equal(readToolFeedback().enabled, true);
assert.equal(fs.statSync(feedbackSettingsFile()).mode & 0o777, 0o600, "设置文件权限 600");
setToolFeedbackEnabled(false);
assert.equal(readToolFeedback().enabled, false, "关掉后回到关闭");

// 提交一条：open、原子写、文件 600、目录 700。
const first = submitToolFeedback({ text: "  bash 缺 timeout 参数 ", tool: "bash", kind: "missing-param", cwd: "/repo", sessionFile: "/repo/s.jsonl" });
assert.equal(first.ok, true);
assert.equal(first.duplicate, false);
assert.equal(first.open, 1);
const pool = readToolFeedback();
assert.equal(pool.items.length, 1);
assert.equal(pool.items[0]?.text, "bash 缺 timeout 参数", "正文去掉首尾空白");
assert.equal(pool.items[0]?.status, "open");
assert.equal(pool.items[0]?.tool, "bash");
assert.equal(pool.items[0]?.kind, "missing-param");
assert.equal(pool.items[0]?.cwd, "/repo");
assert.equal(fs.statSync(feedbackFile()).mode & 0o777, 0o600, "反馈文件权限 600");
assert.equal(fs.statSync(path.dirname(feedbackFile())).mode & 0o777, 0o700, "目录权限 700");
assert.equal(fs.readdirSync(path.dirname(feedbackFile())).some(name => name.endsWith(".tmp")), false, "不残留临时文件");

// 同一段正文 + 工具不重复堆；换工具算另一条。
const again = submitToolFeedback({ text: "bash 缺 timeout 参数", tool: "bash", kind: "missing-param" });
assert.equal(again.duplicate, true);
assert.equal(again.id, first.id);
assert.equal(readToolFeedback().items.length, 1);
const otherTool = submitToolFeedback({ text: "bash 缺 timeout 参数", tool: "grep" });
assert.equal(otherTool.duplicate, false);
assert.equal(readToolFeedback().items.length, 2);

// 处理动作：采纳 / 忽略 / 重开 / 删除，改错修订号被拒。
const accepted = setToolFeedbackStatus(first.id, "accepted");
assert.equal(accepted.items.find(item => item.id === first.id)?.status, "accepted");
assert.equal(setToolFeedbackStatus(first.id, "ignored").items.find(item => item.id === first.id)?.status, "ignored");
assert.equal(setToolFeedbackStatus(first.id, "open").items.find(item => item.id === first.id)?.status, "open");
assert.throws(() => setToolFeedbackStatus(first.id, "accepted", "deadbeefdeadbeef"), /反馈已变化/);
assert.equal(readToolFeedback().items.find(item => item.id === first.id)?.status, "open", "被拒的写入不改状态");
assert.throws(() => setToolFeedbackStatus("nope", "accepted"), /找不到这条反馈/);
const afterDelete = deleteToolFeedback(otherTool.id);
assert.equal(afterDelete.items.length, 1);
assert.equal(afterDelete.items[0]?.id, first.id);

// 参数校验：空正文、超长、非法 kind 都报可读原因，不写文件。
assert.throws(() => submitToolFeedback({ text: "   " }), /反馈正文不能为空/);
assert.throws(() => submitToolFeedback({ text: "x".repeat(2001) }), /最多 2000 字/);
assert.throws(() => submitToolFeedback({ text: "ok", kind: "bogus" }), /kind 只能是/);
assert.equal(readToolFeedback().items.length, 1);

// 上限 200：满了先清最旧的已处理项；全在等处理时明确拒绝。
const base = Date.now();
fs.writeFileSync(feedbackFile(), JSON.stringify({ version: 1, items: Array.from({ length: 200 }, (_, index) => ({
	id: `old-${index}`, text: `旧条目 ${index}`, status: index === 0 || index === 5 ? "accepted" : "open", at: base + index,
})) }));
const capped = submitToolFeedback({ text: "新的第 201 条" });
assert.equal(capped.duplicate, false);
const afterCap = readToolFeedback();
assert.equal(afterCap.items.length, 200, "超上限时清掉最旧的已处理项后仍为 200");
assert.equal(afterCap.items.some(item => item.id === "old-0"), false, "最旧的已处理项被清掉");
assert.equal(afterCap.items.some(item => item.id === "old-5"), true, "只清到够用为止");
assert.equal(afterCap.items.some(item => item.text === "新的第 201 条"), true);
fs.writeFileSync(feedbackFile(), JSON.stringify({ version: 1, items: Array.from({ length: 200 }, (_, index) => ({
	id: `busy-${index}`, text: `待处理 ${index}`, status: "open", at: base + index,
})) }));
assert.throws(() => submitToolFeedback({ text: "塞不进去" }), /工具反馈已满（200 条）/);
assert.equal(readToolFeedback().items.length, 200);

// 损坏的文件：报原因，不被覆盖。
fs.writeFileSync(feedbackFile(), "{ not json");
assert.throws(() => readToolFeedback(), /工具反馈文件损坏/);
assert.throws(() => submitToolFeedback({ text: "不该写入" }), /工具反馈文件损坏/);
assert.equal(fs.readFileSync(feedbackFile(), "utf8"), "{ not json", "坏文件一字不改");

// 设置文件损坏时按关闭处理（安全的一侧）。
fs.writeFileSync(feedbackSettingsFile(), "{ broken");
fs.writeFileSync(feedbackFile(), JSON.stringify({ version: 1, items: [] }));
assert.equal(readToolFeedback().enabled, false, "设置损坏 → 关闭");

fs.rmSync(dir, { recursive: true, force: true });
console.log("PASS tool-feedback-store");
