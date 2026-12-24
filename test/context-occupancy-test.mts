// Context occupancy: per-part token estimate (documented method) juxtaposed with the provider's real report, never mistaken for billing.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachRealUsage, estimateOccupancy, realUsageFor } from "../server/sessions/context-occupancy.mts";

const root = join(tmpdir(), `pm-occ-${process.pid}-${Date.now()}`);
mkdirSync(root, { recursive: true });
process.chdir(root);

// 1. The estimator attributes tokens per part with a documented method and always marks itself an estimate.
{
	const estimate = estimateOccupancy([
		{ part: "system", text: "s".repeat(400) },
		{ part: "messages", text: "m".repeat(80) },
	]);
	assert.equal(estimate.method, "chars/4 (coarse estimate, mixed CJK/ASCII)");
	assert.equal(estimate.estimate, true);
	assert.equal(estimate.parts.length, 2);
	assert.equal(estimate.parts[0].part, "system");
	assert.equal(estimate.parts[0].chars, 400);
	assert.equal(estimate.parts[0].tokens, 100);
	assert.equal(estimate.parts[1].tokens, 20);
	assert.equal(estimate.attributedTokens, 120);
	assert.equal(estimate.real, undefined);
	assert.equal(estimate.unattributedInput, undefined);
}

// 2. Attaching the provider's real report juxtaposes billing with the estimate and computes the unattributable remainder.
{
	const estimate = estimateOccupancy([{ part: "params", text: "{}".repeat(10) }]);
	const attached = attachRealUsage(estimate, { input: 300, output: 20, cacheRead: 40, cacheWrite: 10, total: 370 });
	assert.equal(attached.estimate, true, "still an estimate even with a real report");
	assert.equal(attached.real?.input, 300);
	assert.equal(attached.real?.total, 370);
	// attributed is 5 (20 chars / 4); the provider counted 300 input, so 295 is unattributable
	assert.equal(attached.unattributedInput, 295);
	// an estimate that exceeds the reported input clamps at zero, never negative
	const over = attachRealUsage(estimateOccupancy([{ part: "system", text: "x".repeat(4000) }]), { input: 5, output: 1, cacheRead: 0, cacheWrite: 0, total: 6 });
	assert.equal(over.unattributedInput, 0);
	// no real report leaves the estimate untouched
	const bare = attachRealUsage(estimate, undefined);
	assert.equal(bare.real, undefined);
	assert.equal(bare.unattributedInput, undefined);
}

// 3. realUsageFor reads the same records the usage center summarizes, keyed by (sessionFile, entryId).
{
	const records = join(root, "records.jsonl");
	process.env.PI_MOBILE_USAGE_FILE = records;
	writeFileSync(records, [
		JSON.stringify({ file: "/tmp/a.jsonl", entry: "e1", usage: { input: 100, output: 5, cacheRead: 20, cacheWrite: 0 } }),
		JSON.stringify({ file: "/tmp/a.jsonl", entry: "e1", usage: { input: 900, output: 50, cacheRead: 0, cacheWrite: 0 } }), // later record wins
		JSON.stringify({ file: "/tmp/a.jsonl", entry: "e2", usage: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } }),
		JSON.stringify({ file: "/tmp/b.jsonl", entry: "e1", usage: { input: 11, output: 1, cacheRead: 1, cacheWrite: 1 } }),
		"not-json", // malformed line is skipped
	].join("\n") + "\n");
	const found = realUsageFor("/tmp/a.jsonl", "e1");
	assert.equal(found?.input, 900, "the most recent record for the same (file, entry) wins");
	assert.equal(found?.total, 950);
	// a different session or entry does not bleed in
	assert.equal(realUsageFor("/tmp/b.jsonl", "e1")?.input, 11);
	assert.equal(realUsageFor("/tmp/a.jsonl", "zz"), undefined);
	// a missing file yields no real usage rather than an error
	process.env.PI_MOBILE_USAGE_FILE = join(root, "missing.jsonl");
	assert.equal(existsSync(join(root, "missing.jsonl")), false);
	assert.equal(realUsageFor("/tmp/a.jsonl", "e1"), undefined);
	delete process.env.PI_MOBILE_USAGE_FILE;
	// with the env override removed and no default records file, the lookup is undefined, not a throw
	assert.equal(realUsageFor("/tmp/none.jsonl", "e1"), undefined);
}

// 4. end-to-end: an estimate attached to a real report keeps the estimate flagged and the unattributable clamped.
{
	const records = join(root, "records.jsonl");
	process.env.PI_MOBILE_USAGE_FILE = records;
	writeFileSync(records, JSON.stringify({ file: "/tmp/s.jsonl", entry: "repl", usage: { input: 50, output: 4, cacheRead: 0, cacheWrite: 0 } }) + "\n");
	const withReal = attachRealUsage(estimateOccupancy([{ part: "messages", text: "m".repeat(80) }]), realUsageFor("/tmp/s.jsonl", "repl"));
	assert.equal(withReal.estimate, true);
	assert.equal(withReal.real?.input, 50);
	assert.equal(withReal.unattributedInput, 50 - 20, "provider input minus the attributed estimate");
	delete process.env.PI_MOBILE_USAGE_FILE;
}

rmSync(root, { recursive: true, force: true });
console.log("PASS context occupancy: estimate method, real-report juxtaposition, unattributable clamp, records lookup");
