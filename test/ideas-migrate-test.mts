// The legacy idea pools (one per session) become one pool per directory, without touching any session.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readIdeas } from "../server/ideas/ideas-store.mts";
import { migrateIdeas } from "../tools/migrate-ideas.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-migrate-ideas-"));
const sessions = path.join(root, "sessions", "--project--");
const legacy = path.join(root, "legacy");
const project = path.join(root, "project");
for (const dir of [sessions, legacy, project]) fs.mkdirSync(dir, { recursive: true });

/** One session file with its header, plus the legacy pool that belonged to it. */
function seed(sessionId: string, items: { id: string; text: string; done?: boolean }[]) {
	const file = path.join(sessions, `2026-01-01_${sessionId}.jsonl`);
	fs.writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: sessionId, timestamp: "2026-01-01T00:00:00Z", cwd: project })}\n`);
	const key = createHash("sha256").update(file).update(sessionId).digest("hex");
	fs.writeFileSync(path.join(legacy, `${key}.json`), JSON.stringify([["anchor-1", { revision: "r1", items }]]));
	return file;
}

seed("aaaaaaaa-1111", [{ id: "one", text: "第一条" }, { id: "two", text: "第二条" }]);
seed("bbbbbbbb-2222", [{ id: "two", text: "第二条", done: true }, { id: "three", text: "第三条" }]);

// Dry run reports the plan and writes nothing.
const dry = migrateIdeas({ sessionsDir: sessions, legacyDir: legacy, apply: false });
assert.equal(dry.scanned, 2);
assert.equal(dry.found, 2);
assert.equal(dry.written[0]?.added, 3, "三条去重后的灵感");
assert.deepEqual(readIdeas(project).items, [], "dry run 不落盘");

// Applying merges into the directory's pool: same id once, finished state kept.
const applied = migrateIdeas({ sessionsDir: sessions, legacyDir: legacy, apply: true });
assert.equal(applied.written[0]?.added, 3);
const pool = readIdeas(project);
assert.equal(pool.items.length, 3, "同 id 只留一条");
assert.deepEqual(pool.items.map(item => item.id).sort(), ["one", "three", "two"]);
assert.equal(pool.items.find(item => item.id === "two")?.done, true, "已完成状态不丢");

// Running again changes nothing, and an existing pool keeps what it already had.
const again = migrateIdeas({ sessionsDir: sessions, legacyDir: legacy, apply: true });
assert.equal(again.written[0]?.added, 0, "幂等");
assert.equal(readIdeas(project).items.length, 3);

// Session files are untouched: migration only ever reads them.
const before = fs.readFileSync(path.join(sessions, "2026-01-01_aaaaaaaa-1111.jsonl"), "utf8");
assert.ok(before.startsWith('{"type":"session"'), "会话文件原样");

// A damaged legacy pool is skipped with a reason instead of aborting the whole migration.
const broken = path.join(sessions, "2026-01-01_cccccccc-3333.jsonl");
fs.writeFileSync(broken, `${JSON.stringify({ type: "session", version: 3, id: "cccccccc-3333", timestamp: "2026-01-01T00:00:00Z", cwd: project })}\n`);
fs.writeFileSync(path.join(legacy, `${createHash("sha256").update(broken).update("cccccccc-3333").digest("hex")}.json`), "{ not json");
const withBroken = migrateIdeas({ sessionsDir: sessions, legacyDir: legacy, apply: false });
assert.ok(withBroken.skipped.some(row => row.reason === "旧灵感文件损坏"), "坏文件单列原因");

console.log("migrate-ideas: 按目录合并、同 id 去重、完成状态保留、幂等、会话文件只读");