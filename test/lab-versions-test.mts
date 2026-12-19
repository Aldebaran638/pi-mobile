// Verify the lab version manifest: known fields are reported, missing fields are listed under
// `unknown` (never guessed), and the real component versions are readable from disk.
import assert from "node:assert/strict";
import { labVersionManifest, piCodingAgentVersion, piMobileVersion, packageVersion } from "../server/lab-versions.mts";

// 1. Fully-specified input: every field reported, nothing unknown.
const full = labVersionManifest({
	piVersion: "1.7.0",
	mobileVersion: "0.1.0",
	model: { provider: "qwen-lan", id: "Qwen3.8-27B" },
	extensionNames: ["mobile-task-board", "mobile-question-ask"],
});
assert.equal(full.pi, "1.7.0");
assert.equal(full.mobile, "0.1.0");
assert.equal(full.model, "qwen-lan/Qwen3.8-27B");
assert.deepEqual(full.extensions, ["mobile-task-board", "mobile-question-ask"]);
assert.deepEqual(full.unknown, [], "a fully-specified manifest has no unknown fields");

// 2. Missing fields: each absent field is listed under `unknown` and shown as "unknown", never invented.
const empty = labVersionManifest({});
assert.deepEqual(empty.unknown, ["pi", "mobile", "model", "extensions"], "every absent field is named");
assert.equal(empty.pi, "unknown");
assert.equal(empty.mobile, "unknown");
assert.equal(empty.model, "unknown");
assert.deepEqual(empty.extensions, []);

// 3. Partial: only the present fields are known, the rest unknown.
const partial = labVersionManifest({ piVersion: "1.7.0", model: { provider: "stub", id: "probe" } });
assert.equal(partial.pi, "1.7.0");
assert.equal(partial.model, "stub/probe");
assert.deepEqual(partial.unknown.sort(), ["extensions", "mobile"], "only the truly missing fields are unknown");

// 4. A model with a missing id is treated as unknown (not half-reported).
const noId = labVersionManifest({ model: { provider: "stub", id: "" } });
assert.ok(noId.unknown.includes("model"), "a model without an id is unknown");

// 5. The real component versions are readable from disk and non-empty.
const piVersion = piCodingAgentVersion();
assert.ok(piVersion.length > 0, "pi-coding-agent version is readable");
assert.match(piVersion, /^\d+\.\d+\.\d+/, "pi version looks like semver");
const mobileVersion = piMobileVersion();
assert.ok(mobileVersion.length > 0, "pi-mobile version is readable");
// A directory without a package.json yields an empty string (unknown upstream), never a throw.
assert.equal(packageVersion("/nonexistent/path/xyz"), "");

console.log(`lab versions: pi=${piVersion} mobile=${mobileVersion}`);
console.log("PASS lab-versions: manifest reports observed versions and names every unknown");
process.exit(0);
