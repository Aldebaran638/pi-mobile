// Demonstrate the consult_designer tool the way the model uses it: the model decides when to call it
// (direct exposure, so it is a model-visible tool the model chooses), each call reaches the codemode
// designer exactly once through ctx.executeTool (one parent-child link, never a hidden second
// execution flow), the consultations are recorded to the relay with their durations so usage can be
// summarized, a nested re-entry is rejected by the recursion bound, and a failed consultation is
// returned as an error without an auto-retry. Driven with a stub pi, so it runs offline and
// deterministically.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderLabExtension, parseObservation, type LabExtensionSpec } from "../server/lab-extension.mts";

const { join } = path;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-consult-"));
const relayPath = join(root, "relay.jsonl");
const rendered = renderLabExtension({
	id: "consult", version: "1.0.0", description: "consult demo", relayPath,
	tools: [{ name: "consult_designer", description: "consult the design advisor" }],
} satisfies LabExtensionSpec);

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
	on: (event: string, handler: (event: unknown) => void) => void;
	registerTool: (tool: RegisteredTool) => void;
}
async function loadRendered(): Promise<StubPi> {
	const extDir = join(root, "rendered");
	fs.mkdirSync(extDir, { recursive: true });
	const extFile = join(extDir, "ext.ts");
	fs.writeFileSync(extFile, rendered, "utf8");
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const mod = await import(extFile) as any;
	const pi: StubPi = { tools: new Map(), events: new Map() };
	pi.on = (event, handler) => { pi.events.set(event, handler); };
	pi.registerTool = (def) => { pi.tools.set(def.name, def); };
	await mod.default(pi);
	return pi;
}
function readRelay(): import("../server/lab-extension.mts").LabObservation[] {
	if (!fs.existsSync(relayPath)) return [];
	return fs.readFileSync(relayPath, "utf8").trim().split("\n").map((l) => parseObservation(l));
}

const pi = await loadRendered();
const consult = pi.tools.get("consult_designer")!;
assert.ok(consult, "the model-callable consult tool is registered");
assert.equal(consult.exposure, "direct", "consult_designer is model-visible, so the model chooses to call it");
let designerRuns = 0; // counts how many times the designer actually executed

// 1. The model autonomously consults once: one parent-child call, one relay line with a duration.
{
	const ctx = {
		executeTool: async (_name: string, _args: unknown) => {
			designerRuns++;
			await new Promise((r) => setTimeout(r, 20)); // a real consultation takes time
			return { content: [{ type: "text", text: "Prefer the smallest change." }], isError: false };
		},
	};
	const out = await consult.execute("c1", { question: "how to lay this out?" }, undefined, undefined, ctx);
	assert.equal(Boolean(out.isError), false, "a successful consultation returns the advice");
	assert.equal(designerRuns, 1, "the designer ran exactly once for one consult (no second execution flow)");
	const lines = readRelay();
	const consultLine = lines.find((l) => l.kind === "consult");
	assert.ok(consultLine, "the consultation is recorded to the relay");
	assert.equal(consultLine?.isError, false, "a clean consultation is recorded as non-error");
	assert.ok(typeof consultLine?.durationMs === "number" && consultLine.durationMs >= 10, "the recorded duration reflects the real (simulated) cost");
}

// 2. The model consults again: usage is the sum of the per-consult durations, correlated by count.
{
	const ctx = {
		executeTool: async (_name: string, _args: unknown) => {
			designerRuns++;
			await new Promise((r) => setTimeout(r, 20));
			return { content: [{ type: "text", text: "Keep it readable." }], isError: false };
		},
	};
	await consult.execute("c2", { question: "and the spacing?" }, undefined, undefined, ctx);
	const consultLines = readRelay().filter((l) => l.kind === "consult");
	assert.equal(consultLines.length, 2, "each model consultation produces one relay line");
	assert.equal(designerRuns, 2, "the designer ran once per consult, never an extra hidden run");
	const totalMs = consultLines.reduce((sum, l) => sum + (l.kind === "consult" ? l.durationMs : 0), 0);
	assert.ok(totalMs >= 10, "usage is the summed duration of the consultations the model made");
}

// 3. A failed consultation: returned as an error, recorded as error, and NOT auto-retried.
{
	let runs = 0;
	const ctx = {
		executeTool: async (_name: string, _args: unknown) => {
			runs++;
			return { content: [{ type: "text", text: "designer unavailable" }], isError: true };
		},
	};
	const out = await consult.execute("c3", { question: "color?" }, undefined, undefined, ctx);
	assert.equal(Boolean(out.isError), true, "a failed consultation is surfaced as an error");
	assert.equal(runs, 1, "a failed consultation is not auto-retried: the designer runs exactly once");
	const failLine = readRelay().filter((l) => l.kind === "consult").at(-1)!;
	assert.equal(failLine.isError, true, "the failure is recorded in the relay");
}

// 4. Recursion bound: a designer that tries to consult again is stopped, and the designer runs only once.
{
	let runs = 0;
	const ctx = {
		executeTool: async (name: string, args: unknown) => {
			if (name === "designer") {
				runs++;
				// the designer re-enters consult_designer, simulating a pathological recursive consultation
				const nested = await consult.execute("nested", args, undefined, undefined, ctx);
				return nested;
			}
			return { content: [{ type: "text", text: "?" }], isError: false };
		},
	};
	const out = await consult.execute("c4", { question: "recursion?" }, undefined, undefined, ctx);
	assert.equal(runs, 1, "the recursion bound stops the nested re-entry: the designer runs only once");
	assert.equal(Boolean(out.isError), true, "the re-entrant consult is rejected, so the outer call reports the error");
	const relay = fs.readFileSync(relayPath, "utf8").trim().split("\n").pop()!;
	const last = parseObservation(relay);
	assert.equal(last.kind === "consult" && last.isError, true, "the rejected re-entry is recorded as an error consultation");
}

console.log("PASS lab consult demo: model-driven consult, one parent-child call, summed usage, recursion bound, no hidden second run");
fs.rmSync(root, { recursive: true, force: true });
