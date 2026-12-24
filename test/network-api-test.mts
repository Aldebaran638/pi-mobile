// Phone-side rule editing: container-only changes, global denies stay closed, rejections are readable.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { allowForContainer, readNetworkState, readRejections, revokeForContainer } from "../server/network/network-api.mts";
import { defaultRules, NetworkRules } from "../server/network/network-rules.mts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-network-api-"));
const paths = { rules: path.join(dir, "rules.json"), log: path.join(dir, "rejections.jsonl") };
try {
	const base = defaultRules();
	new NetworkRules(paths.rules).save(base);

	// 1. Only this container gains the allow.
	const after = allowForContainer(paths, "dev", "extra.example:8443");
	assert.deepEqual(after.rules.containers.dev, [{ host: "extra.example", port: 8443, allow: true }]);
	assert.deepEqual(after.rules.global, base.global, "the global layer is unchanged");
	assert.equal(allowForContainer(paths, "other", "extra.example:8443").rules.containers.other?.length, 1);
	assert.equal(allowForContainer(paths, "dev", "extra.example:8443").rules.containers.dev?.length, 1, "the same allow is not duplicated");

	// 2. Revoking removes only that rule.
	assert.deepEqual(revokeForContainer(paths, "dev", "extra.example:8443").rules.containers.dev, []);
	assert.equal(revokeForContainer(paths, "dev", "extra.example:8443").rules.containers.other?.length, 1);

	// 3. A global deny cannot be opened by allowing it for a container, and the conflict is reported.
	const conflict = allowForContainer(paths, "dev", "127.0.0.1:4781");
	assert.ok(conflict.rules.containers.dev?.some(rule => rule.host === "127.0.0.1" && rule.port === 4781), "the container allow is stored");
	assert.ok(conflict.conflicts.some(item => item.container === "dev" && item.target === "127.0.0.1:4781"), "the override is reported");
	assert.equal(conflict.rules.global.filter(rule => rule.host === "127.0.0.1" && !rule.allow).length, 1, "the global deny still exists");

	// 4. Rejections read newest first and skip a torn line.
	fs.writeFileSync(paths.log, [
		JSON.stringify({ at: "t1", container: "dev", target: "a.example", reason: "默认拒绝", source: "no-match" }),
		"{ broken",
		JSON.stringify({ at: "t2", container: "dev", target: "b.example", reason: "全局禁止规则命中", source: "global-deny" }),
	].join("\n"));
	const state = readNetworkState(paths);
	assert.deepEqual(state.rejections.map(entry => entry.target), ["b.example", "a.example"], "newest first, broken line skipped");
	assert.equal(state.rejections[1]?.reason, "默认拒绝", "the reason is preserved for the phone");

	// 5. Bad input is refused instead of written.
	assert.throws(() => allowForContainer(paths, "", "x.example"), /容器名/);
	assert.throws(() => allowForContainer(paths, "dev", "x.example:0"), /端口/);

	console.log("PASS network rules API: container-only edits, global denies stay, rejections readable");
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
