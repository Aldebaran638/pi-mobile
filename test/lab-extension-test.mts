// Unit test for the lab extension contract (server/lab-extension.mts). It pins three things:
// the pure fingerprint/hash logic, the rendered self-contained extension (loaded with a stub pi and
// driven), and the install/version/relay round-trip. The anti-drift assertion proves the extension's
// inlined fingerprint produces byte-identical digests to Mobile's exported callFingerprint for the
// same event, so the run loop can interpret the relay the observer writes.

import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { callFingerprint, installLabExtension, parseObservation, readLabExtensionVersion, renderLabExtension, stableHash } from "../server/lab-extension.mts";

const root = mkdtempSync(join(tmpdir(), "lab-ext-"));
let failures = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
	try {
		await fn();
		console.log("ok - " + name);
	} catch (err) {
		failures += 1;
		console.error("FAIL - " + name + ": " + (err as Error).message);
	}
}

// ---- pure logic -----------------------------------------------------------
await check("stableHash is deterministic", () => {
	assert.equal(stableHash({ a: 1 }), stableHash({ a: 1 }));
	assert.notEqual(stableHash({ a: 1 }), stableHash({ a: 2 }));
	assert.match(stableHash(undefined), /^[0-9a-f]{16}$/);
	assert.notEqual(stableHash(undefined), stableHash({}));
});

await check("callFingerprint marks an unobserved result unknown, not a digest", () => {
	const fp = callFingerprint("bash", { command: "ls" }, undefined, false);
	assert.equal(fp.resultHash, "unknown");
	assert.equal(fp.tool, "bash");
	const withResult = callFingerprint("bash", { command: "ls" }, { text: "ok" }, false);
	assert.notEqual(withResult.resultHash, "unknown");
	assert.notEqual(withResult.resultHash, fp.resultHash);
	assert.equal(callFingerprint("bash", { command: "ls" }, undefined, true).isError, true);
});

// ---- install + version round-trip ----------------------------------------
const agentDir = join(root, "agent");
const relayPath = join(root, "agent", ".pi-mobile", "observation.jsonl");
await check("installLabExtension writes the extension and a pinned version marker", () => {
	const spec = { id: "designer", version: "1.0.0", description: "demo", relayPath };
	const extPath = installLabExtension(agentDir, spec);
	assert.ok(existsSync(extPath), "extension file exists");
	assert.ok(existsSync(join(agentDir, "extensions", "lab-designer.ts")));
	const marker = readLabExtensionVersion(agentDir, "designer");
	assert.ok(marker, "version marker present");
	assert.equal(marker?.version, "1.0.0");
	assert.equal(readLabExtensionVersion(agentDir, "missing"), undefined);
});

// ---- render is a loadable, correct Pi extension --------------------------
const rendered = renderLabExtension({ id: "designer", version: "1.0.0", description: "demo", relayPath, tools: [{ name: "consult_designer", description: "consult the design advisor" }] });
await check("rendered extension declares the consult (direct) and designer (codemode) tools and observers", () => {
	assert.match(rendered, /name: "consult_designer"/);
	assert.match(rendered, /name: "designer"/);
	assert.match(rendered, /exposure: "direct"/);
	assert.match(rendered, /exposure: "codemode"/);
	assert.match(rendered, /pi\.on\("tool_execution_end"/);
	assert.match(rendered, /pi\.on\("agent_settled"/);
});
await check("an observe-only spec renders no tool registration", () => {
	const observeOnly = renderLabExtension({ id: "obs", version: "1.0.0", description: "observe", relayPath, tools: [] });
	assert.doesNotMatch(observeOnly, /name: "consult_designer"/);
	assert.doesNotMatch(observeOnly, /name: "designer"/);
	assert.match(observeOnly, /pi\.on\("tool_execution_end"/);
	assert.match(observeOnly, /pi\.on\("agent_settled"/);
});

// ---- drive the rendered extension with a stub pi -------------------------
interface RegisteredTool {
	name: string;
	exposure?: string;
	execute: (
		id: string,
		params: unknown,
		signal: undefined,
		onUpdate: undefined,
		ctx: { executeTool: (name: string, args: unknown) => Promise<{ content: { type: string; text: string }[]; isError?: boolean }> },
	) => Promise<{ content: { type: string; text: string }[]; isError?: boolean }>;
}
interface StubPi {
	tools: Map<string, RegisteredTool>;
	events: Map<string, (event: unknown) => void>;
}
async function loadRendered(): Promise<StubPi> {
	const extDir = join(root, "rendered");
	mkdirSync(extDir, { recursive: true });
	const extFile = join(extDir, "ext.ts");
	writeFileSync(extFile, rendered, "utf8");
	const mod = await import(extFile);
	const pi: StubPi = { tools: new Map(), events: new Map() };
	pi.on = (event: string, handler: (e: unknown) => void) => {
		pi.events.set(event, handler);
	};
	pi.registerTool = (def: RegisteredTool) => {
		pi.tools.set(def.name, def);
	};
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	(await (mod as any).default)(pi);
	return pi;
}

const pi = await loadRendered();
await check("extension registered both tools with the right exposure", () => {
	assert.equal(pi.tools.get("consult_designer")?.exposure, "direct");
	assert.equal(pi.tools.get("designer")?.exposure, "codemode");
});

await check("extension observes tool_execution_end and agent_settled", () => {
	assert.ok(pi.events.has("tool_execution_end"));
	assert.ok(pi.events.has("agent_settled"));
});

await check("observer writes a detector fingerprint identical to Mobile's exported one", async () => {
	const event = { toolName: "bash", args: { command: "ls" }, result: { text: "a b" }, isError: false, durationMs: 12 };
	pi.events.get("tool_execution_end")!(event);
	const line = readFileSync(relayPath, "utf8").trim().split("\n").pop()!;
	const parsed = parseObservation(line);
	assert.equal(parsed.kind, "tool");
	if (parsed.kind !== "tool") throw new Error("not a tool line");
	const expected = callFingerprint("bash", { command: "ls" }, { text: "a b" }, false);
	assert.equal(parsed.call.argsHash, expected.argsHash);
	assert.equal(parsed.call.resultHash, expected.resultHash);
	assert.equal(parsed.call.tool, "bash");
	assert.equal(parsed.durationMs, 12);
});

await check("an unobserved result is relayed as unknown", async () => {
	pi.events.get("tool_execution_end")!({ toolName: "read", args: { path: "x" }, result: undefined, isError: false, durationMs: undefined });
	const line = readFileSync(relayPath, "utf8").trim().split("\n").pop()!;
	const parsed = parseObservation(line);
	assert.equal(parsed.kind, "tool");
	if (parsed.kind !== "tool") throw new Error("not a tool line");
	assert.equal(parsed.call.resultHash, "unknown");
});

await check("agent_settled is relayed as a settled marker", async () => {
	pi.events.get("agent_settled")!({ aborted: false });
	const line = readFileSync(relayPath, "utf8").trim().split("\n").pop()!;
	assert.equal(parseObservation(line).kind, "settled");
});

await check("consult_designer reaches designer once, records usage, and returns the advice", async () => {
	const calls: string[] = [];
	const ctx = {
		executeTool: async (name: string, args: unknown) => {
			calls.push(name);
			return { content: [{ type: "text", text: "Design note: smallest change." }], isError: false };
		},
	};
	const out = await pi.tools.get("consult_designer")!.execute("c1", { question: "how?" }, undefined, undefined, ctx);
	assert.deepEqual(calls, ["designer"]);
	assert.equal(Boolean(out.isError), false);
	assert.match(out.content[0].text, /smallest change/);
	const line = readFileSync(relayPath, "utf8").trim().split("\n").pop()!;
	assert.equal(parseObservation(line).kind, "consult");
});

await check("a failed consultation is returned as an error and never auto-retried", async () => {
	let n = 0;
	const ctx = {
		executeTool: async () => {
			n += 1;
			return { content: [{ type: "text", text: "boom" }], isError: true };
		},
	};
	const out = await pi.tools.get("consult_designer")!.execute("c2", { question: "how?" }, undefined, undefined, ctx);
	assert.equal(out.isError, true);
	assert.equal(n, 1, "executeTool called exactly once, no retry");
	const line = readFileSync(relayPath, "utf8").trim().split("\n").pop()!;
	const parsed = parseObservation(line);
	assert.equal(parsed.kind, "consult");
	if (parsed.kind !== "consult") throw new Error("not a consult line");
	assert.equal(parsed.isError, true);
});

await check("parseObservation returns corrupt for a bad line", () => {
	assert.equal(parseObservation("{not json").kind, "corrupt");
	assert.equal(parseObservation("not json").kind, "corrupt");
});

rmSync(root, { recursive: true, force: true });
if (failures > 0) {
	console.error(`\n${failures} lab-extension check(s) failed`);
	process.exit(1);
}
console.log("\nAll lab-extension checks passed");
