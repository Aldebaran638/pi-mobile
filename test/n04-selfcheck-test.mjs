// The sampler self-check must catch unstamped lines, leaked credentials and unbounded growth.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tool = path.join(import.meta.dirname, "..", "tools", "n04-selfcheck.mjs");
const run = (dir) => spawnSync(process.execPath, [tool, dir], { encoding: "utf8" });
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-n04-"));
const write = (name, text) => fs.writeFileSync(path.join(scratch, name), text);

try {
	write("stream.log", "2026-12-16T00:10:00+08:00 WARN stream disconnected\n");
	write("conns.log", "2026-12-16T00:10:00+08:00 conns=1\n2026-12-16T00:10:00+08:00 ESTAB 1.2.3.4:443\n");
	assert.equal(run(scratch).status, 0, "stamped logs with no secrets pass");

	write("stream.log", "2026-12-16T00:10:00+08:00 Authorization: Bearer abc123\n");
	assert.equal(run(scratch).status, 1, "a credential fails the check");
	assert.match(run(scratch).stderr, /凭据/);

	write("stream.log", "2026-12-16T00:10:00+08:00 ESTAB 1.2.3.4:443\n".repeat(3) + "no timestamp here\n");
	assert.equal(run(scratch).status, 1, "unstamped lines fail the check");
	assert.match(run(scratch).stderr, /时间戳/);

	write("stream.log", "2026-12-16T00:10:00+08:00 ok\n");
	fs.writeFileSync(path.join(scratch, "big.log"), "2026-12-16T00:10:00+08:00 x\n".repeat(300_000));
	assert.equal(run(scratch).status, 1, "an unrotated file fails the check");
	assert.match(run(scratch).stderr, /轮转/);
	console.log("PASS sampler self-check: timestamps, credentials, rotation");
} finally {
	fs.rmSync(scratch, { recursive: true, force: true });
}
