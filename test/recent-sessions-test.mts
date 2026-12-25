// Recent sessions for the sidebar must come from bounded head/tail reads, not full transcript scans.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {listRecentSessionInfos} from "../server/sessions/recent-sessions.mts";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "pi-recent-sessions-"));
try {
	const dir = path.join(root, "--project--");
	await fs.mkdir(dir, {recursive: true});
	const now = Date.now();
	const lines = (entries: unknown[]) => entries.map(entry => JSON.stringify(entry)).join("\n") + "\n";

	const oldFile = path.join(dir, "old.jsonl");
	await fs.writeFile(oldFile, lines([
		{type: "session", id: "old", timestamp: new Date(now - 60000).toISOString(), cwd: "/old"},
		{type: "session_info", name: "旧会话"},
		{type: "message", timestamp: new Date(now - 50000).toISOString(), message: {role: "user", content: [{type: "text", text: "旧消息"}]}},
	]));

	const recentFile = path.join(dir, "recent.jsonl");
	const filler = {type: "message", timestamp: new Date(now - 10000).toISOString(), message: {role: "assistant", content: [{type: "text", text: "x".repeat(1200)}]}};
	const entries: unknown[] = [
		{type: "session", id: "recent", timestamp: new Date(now - 120000).toISOString(), cwd: "/recent"},
		{type: "message", timestamp: new Date(now - 110000).toISOString(), message: {role: "user", content: [{type: "text", text: "第一条用户消息"}]}},
	];
	while (lines(entries).length < 2 * 1024 * 1024) entries.push(filler);
	entries.push({type: "session_info", name: "最近会话"});
	entries.push({type: "message", timestamp: new Date(now - 1000).toISOString(), message: {role: "assistant", content: [{type: "text", text: "最后回复"}]}});
	await fs.writeFile(recentFile, lines(entries));
	await fs.utimes(recentFile, new Date(now), new Date(now));

	const result = await listRecentSessionInfos(root, 5);
	assert.equal(result.length, 2);
	assert.equal(result[0].path, recentFile);
	assert.equal(result[0].id, "recent");
	assert.equal(result[0].name, "最近会话");
	assert.equal(result[0].firstMessage, "第一条用户消息");
	assert.ok(result[0].modified.getTime() >= now - 2000);
	assert.equal(result[1].id, "old");
	console.log("PASS: recent sessions read header/first message/name/tail activity without full scan");
} finally {
	await fs.rm(root, {recursive: true, force: true});
}
