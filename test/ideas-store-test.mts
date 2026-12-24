// The per-directory idea pool: reads, saves, and the refusal paths that keep a damaged file from being overwritten.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ideasFile, readIdeas, saveIdeas } from "../server/ideas/ideas-store.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-ideas-store-"));
const projectA = path.join(root, "a");
const projectB = path.join(root, "b");
for (const dir of [projectA, projectB]) fs.mkdirSync(dir, { recursive: true });

// A missing file is an empty pool, not an error.
const empty = readIdeas(projectA);
assert.deepEqual(empty.items, []);
assert.equal(empty.revision.length, 16);

// Round trip, and the file really sits inside the project.
const saved = saveIdeas(projectA, [{ id: "one", text: "第一条", createdAt: 1 }, { id: "two", text: "第二条", done: true }]);
assert.equal(saved.items.length, 2);
assert.equal(saved.items[1]?.done, true, "已完成状态保留");
assert.ok(fs.existsSync(path.join(projectA, ".pi", "ideas", "ideas.json")), "存在目录自己的 .pi/ideas 下");
assert.equal(ideasFile(projectA), path.join(projectA, ".pi", "ideas", "ideas.json"));
const reread = readIdeas(projectA);
assert.deepEqual(reread.items, saved.items);
assert.equal(reread.revision, saved.revision, "同一内容得到同一修订号");

// Another project is a different pool.
assert.deepEqual(readIdeas(projectB).items, [], "另一个目录看不到别人的灵感");

// A concurrent edit is refused instead of overwriting.
assert.throws(() => saveIdeas(projectA, [{ id: "x", text: "抢写" }], "deadbeefdeadbeef"), /已被其他会话修改/);
assert.equal(readIdeas(projectA).items.length, 2, "被拒绝的写入不改文件");
saveIdeas(projectA, [{ id: "one", text: "第一条改过" }], saved.revision);
assert.equal(readIdeas(projectA).items[0]?.text, "第一条改过", "对的修订号可以写入");

// A damaged file reports why and stays untouched.
const file = ideasFile(projectA);
fs.writeFileSync(file, "{ not json");
assert.throws(() => readIdeas(projectA), /灵感文件损坏/);
assert.throws(() => saveIdeas(projectA, [{ id: "y", text: "不该写入" }]), /灵感文件损坏/);
assert.equal(fs.readFileSync(file, "utf8"), "{ not json", "坏文件不被覆盖");

// Limits are refusals with a readable reason, not silent truncation.
fs.rmSync(file);
assert.throws(() => saveIdeas(projectA, [{ id: "a", text: "" }]), /不能为空/);
assert.throws(() => saveIdeas(projectA, [{ id: "a", text: "x".repeat(4097) }]), /最多 4096 字/);
assert.throws(() => saveIdeas(projectA, [{ id: "a", text: "a" }, { id: "a", text: "b" }]), /id 重复/);
assert.throws(() => saveIdeas(projectA, Array.from({ length: 501 }, (_, index) => ({ id: `i${index}`, text: "x" }))), /最多 500 条/);
assert.throws(() => saveIdeas(path.join(root, "missing"), [{ id: "a", text: "x" }]), /目录不存在/);

// A partial entry in the file is skipped rather than breaking the whole pool.
fs.writeFileSync(file, JSON.stringify({ version: 1, items: [{ id: "ok", text: "留下的" }, { text: "没有 id" }, null] }));
assert.deepEqual(readIdeas(projectA).items.map(item => item.id), ["ok"]);

// The archive flag survives a round trip too (own directory, so the earlier assertions stay valid).
const archived = saveIdeas(projectB, [{ id: "a", text: "已采纳的", archived: "accepted" }, { id: "b", text: "已作废的", archived: "discarded" }]);
assert.equal(archived.items[0]?.archived, "accepted");
assert.equal(readIdeas(projectB).items[1]?.archived, "discarded", "归档标记随文件保存");

console.log("ideas-store: 按目录读写、修订号防抢写、坏文件不覆盖、容量与空内容明确拒绝");