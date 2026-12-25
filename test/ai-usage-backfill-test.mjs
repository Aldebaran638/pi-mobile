// 增量补录: Mobile 凭据、去重、未归类隔离、重复运行不重复计数。隔离 HOME 与 agent 目录。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-mobile-backfill-"));
const agent = path.join(tmp, "agent");
fs.mkdirSync(path.join(agent, "sessions"), { recursive: true });
const mobile = path.join(agent, "sessions", "mobile.jsonl");
const cli = path.join(agent, "sessions", "cli.jsonl");
fs.writeFileSync(mobile, [
  JSON.stringify({ type: "message", id: "a1", message: { role: "assistant", provider: "intranet", model: "M", timestamp: 1001, usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } } }),
  JSON.stringify({ type: "custom", id: "c1", customType: "mobile-checklist", data: {} }),
].join("\n") + "\n");
fs.writeFileSync(cli, JSON.stringify({ type: "message", id: "b1", message: { role: "assistant", provider: "openai", model: "X", timestamp: 2000, usage: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0 } } }) + "\n");
const state = path.join(tmp, "state.json");
const { execFileSync } = await import("node:child_process");
const run = () => {
  return execFileSync(process.execPath, ["--experimental-strip-types", path.join(here, "..", "tools", "ai-usage-backfill.mjs")], {
    env: { ...process.env, PI_CODING_AGENT_DIR: agent, PI_MOBILE_USAGE_STATE: state, HOME: tmp }, encoding: "utf8" });
};
const out1 = run();
assert.match(out1, /新增 1 条 Mobile 调用, 1 条未归类/);
const records = fs.readFileSync(path.join(tmp, "records.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
assert.equal(records.length, 1);
assert.equal(records[0].entry, "a1");
const unattr = fs.readFileSync(path.join(tmp, "records-unattributed.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
assert.equal(unattr[0].entry, "b1");
// 增量: 追加一条新消息, 重跑只补新增
fs.appendFileSync(mobile, JSON.stringify({ type: "message", id: "a2", message: { role: "assistant", provider: "intranet", model: "M", timestamp: 3000, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } } }) + "\n");
const out2 = run();
assert.match(out2, /新增 1 条 Mobile 调用, 0 条未归类/);
assert.equal(fs.readFileSync(path.join(tmp, "records.jsonl"), "utf8").trim().split("\n").length, 2);
// 原会话文件不被补录改动
assert.match(fs.readFileSync(mobile, "utf8"), /"id":"a1"/);
console.log("PASS ai-usage-backfill-test");
fs.rmSync(tmp, { recursive: true, force: true });
