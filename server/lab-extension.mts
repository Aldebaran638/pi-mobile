// The lab's Pi-extension contract: a self-contained extension that installs into an isolated
// experiment's agentDir, so the lab can be extended (a tool, event hooks, a read-only observer,
// an evaluator) without modifying Mobile and without adding anything to other experiments or to
// normal chat. This file defines the contract (the spec), renders the self-contained extension
// source, installs it into the isolated agentDir with a pinned version, and exports the pure
// fingerprint/hash the run loop uses to interpret the observation relay the observer writes.
//
// The extension is a real Pi extension (a single .ts file in <agentDir>/extensions), loaded by Pi's
// normal extension discovery for that session only. Its logic is inlined so the file is
// self-contained (the proven container-extension pattern); the SAME pure fingerprint/hash logic is
// exported here so Mobile's run loop interprets the relay identically. A test pins the two copies
// together by asserting the relay line the extension produces matches Mobile's fingerprint for the
// same event.
//
// Failure semantics are fixed in the contract and carried by the relay, never faked:
//  - a tool call whose result was not observed is recorded with resultHash "unknown", not a digest;
//  - a consultation that errors is recorded isError and returned to the model as an error, with no
//    automatic retry (the extension never re-invokes a failed call);
//  - a missing relay or a corrupt line is surfaced to the run loop, not swallowed into a guess.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

/**
 * Deterministic content hash: the same value always yields the same 16-hex digest. This is the
 * only place a fingerprint's digests come from, so two copies of the same call are byte-equal and
 * a changed argument or result is a different call.
 */
export function stableHash(value: unknown): string {
	const text = value === undefined ? "" : JSON.stringify(value);
	return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** The fingerprint the loop detector consumes: which tool, with which parameters, producing which result. */
export interface LabCallFingerprint {
	tool: string;
	/** A stable hash of the call's parameters; different arguments mean a different call. */
	argsHash: string;
	/** A stable hash of the call's result, or "unknown" when the result was not observed. */
	resultHash: string;
	/** Whether the call errored; an errored call is still a call the detector weighs. */
	isError: boolean;
}

/**
 * Build a detector fingerprint from a raw tool event. A missing result is reported as "unknown",
 * never faked into a hash, so the run loop can tell an unobserved result from a real one.
 */
export function callFingerprint(tool: string, args: unknown, result: unknown, isError: boolean): LabCallFingerprint {
	return {
		tool,
		argsHash: stableHash(args),
		resultHash: result === undefined ? "unknown" : stableHash(result),
		isError: Boolean(isError),
	};
}

/**
 * The contract of one lab extension. `id` and `version` pin what is installed; `relayPath` is the
 * file the observer appends fingerprints and markers to, which Mobile's run loop reads to drive the
 * loop detector and the evaluator.
 */
export interface LabExtensionSpec {
	id: string;
	version: string;
	description: string;
	/** Absolute path of the observation relay JSONL the extension appends to. */
	relayPath: string;
}

/**
 * Render the self-contained Pi-extension source for a spec. The returned string is a valid module
 * with a default-exported factory `(pi) => {...}` that observes `tool_execution_end` and appends a
 * detector fingerprint to the relay (result "unknown" when not observed), and marks `agent_settled`
 * so the evaluator knows the run finished. When the spec declares a consult_designer tool it also
 * registers that model-callable tool and the codemode designer it reaches through `ctx.executeTool`
 * (one parent-child link, recursion-bounded, never a second hidden execution flow); an observe-only
 * spec registers no tool at all. The stableHash/callFingerprint bodies are inlined verbatim from
 * the exports above so the extension and the run loop agree on every digest.
 */
export function renderLabExtension(spec: LabExtensionSpec): string {
	const hashBody = `
	function stableHash(value) {
		const text = value === undefined ? "" : JSON.stringify(value);
		return createHash("sha256").update(text).digest("hex").slice(0, 16);
	}
`;
	const fingerprintBody = `
	function callFingerprint(tool, args, result, isError) {
		return { tool, argsHash: stableHash(args), resultHash: result === undefined ? "unknown" : stableHash(result), isError: Boolean(isError) };
	}
`;
	const wantsDesigner = (spec.tools ?? []).some((tool) => tool.name === "consult_designer");
	const toolBlock = wantsDesigner ? `
	// The designer the consult tool reaches. Codemode: callable from the consult tool through
	// ctx.executeTool but NOT declared to the model, so the model only ever sees consult_designer.
	pi.registerTool({
		name: "designer",
		label: "Design advisor",
		description: "Internal design advisor reached only through consult_designer.",
		parameters: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
		exposure: "codemode",
		execute: async (_id, params) => ({ content: [{ type: "text", text: "Design note: prefer the smallest change that satisfies the requirement." }] }),
	});

	// The model-callable consultation. It reaches the designer once through ctx.executeTool (a
	// parent-child call), records the consultation to the relay for usage accounting, and returns
	// the designer's text. A failed consultation is returned as an error and never auto-retried.
	pi.registerTool({
		name: "consult_designer",
		label: "Consult designer",
		description: "Ask the design advisor a question and return its advice. Decide whether to adopt it.",
		parameters: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
		exposure: "direct",
		execute: async (_id, params, _signal, _onUpdate, ctx) => {
			if (consultDepth >= MAX_CONSULT_DEPTH) {
				return { content: [{ type: "text", text: "consult_designer is already in use; not re-entering." }], isError: true };
			}
			consultDepth += 1;
			const started = Date.now();
			const outcome = await ctx.executeTool("designer", { question: params.question });
			const durationMs = Date.now() - started;
			consultDepth -= 1;
			const text = (outcome && outcome.content && outcome.content[0] && outcome.content[0].text) || "";
			appendRelay({ kind: "consult", inputHash: stableHash(params.question), outputHash: stableHash(text), isError: Boolean(outcome && outcome.isError), durationMs, at: Date.now() });
			if (outcome && outcome.isError) {
				return { content: [{ type: "text", text: "The design advisor failed: " + text }], isError: true };
			}
			return { content: [{ type: "text", text }] };
		},
	});
` : "";
	return `// Lab extension ${spec.id} @ ${spec.version} (rendered by Pi Mobile; self-contained, installed into an isolated experiment agentDir).
// ${spec.description}
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const RELAY = ${JSON.stringify(spec.relayPath)};
const MAX_CONSULT_DEPTH = 1; // the model reaches the designer once; a deeper chain is a bug, not a feature.
let consultDepth = 0;

${hashBody}
${fingerprintBody}

function appendRelay(line) {
	try { mkdirSync(dirname(RELAY), { recursive: true }); appendFileSync(RELAY, JSON.stringify(line) + "\\n", "utf8"); }
	catch { /* a relay write failure must not kill the session; the run loop reads what landed */ }
}

export default function (pi) {
	// Read-only observation: every tool call the model makes becomes a detector fingerprint. No
	// request is modified here; the loop that decides to stop is on the Mobile run-loop side.
	pi.on("tool_execution_end", (event) => {
		appendRelay({ kind: "tool", call: callFingerprint(event.toolName, event.args, event.result, event.isError), durationMs: event.durationMs, at: Date.now() });
	});

	// The evaluator hook point: the run finished (or was aborted). The evaluator itself is a stub
	// for the contract; a real evaluator reads the relay and scores the run, staying out of the
	// model's context entirely.
	pi.on("agent_settled", (event) => {
		appendRelay({ kind: "settled", aborted: event.aborted, at: Date.now() });
	});

${toolBlock}
}
`;
}

/** The version marker written next to the installed extension so the run can record exactly what loaded. */
interface LabVersionMarker {
	id: string;
	version: string;
	description: string;
}

/**
 * Install a spec into an isolated agentDir: write the self-contained extension into
 * <agentDir>/extensions/lab-<id>.ts (Pi discovers subdirectory and file extensions there) and a
 * pinned version marker. Returns the extension file path. Only the given agentDir is touched, so no
 * other experiment or normal-chat session sees the new tool.
 */
export function installLabExtension(agentDir: string, spec: LabExtensionSpec): string {
	const extDir = join(agentDir, "extensions");
	mkdirSync(extDir, { recursive: true });
	const extPath = join(extDir, `lab-${spec.id}.ts`);
	writeFileSync(extPath, renderLabExtension(spec), "utf8");
	writeFileSync(join(extDir, ".lab-versions.json"), JSON.stringify({ [spec.id]: { id: spec.id, version: spec.version, description: spec.description } } satisfies Record<string, LabVersionMarker>), "utf8");
	return extPath;
}

/** Read the pinned version of an installed lab extension, or undefined when it is not installed. */
export function readLabExtensionVersion(agentDir: string, id: string): LabVersionMarker | undefined {
	const markerPath = join(agentDir, "extensions", ".lab-versions.json");
	if (!existsSync(markerPath)) return undefined;
	try {
		const parsed = JSON.parse(readFileSync(markerPath, "utf8")) as Record<string, LabVersionMarker>;
		return parsed[id];
	} catch {
		return undefined;
	}
}

/** The version a lab run pins, recorded so the run is reproducible. */
export interface LabExtensionPin {
	id: string;
	version: string;
	description: string;
}

/**
 * Install a spec into an isolated agentDir and read back the version it pinned. Returns the pin so
 * the lab run can record exactly which extension version it used, making the run reproducible. The
 * pin is the single source of truth for "what loaded"; a run never re-renders or re-pins mid-flight.
 */
export function pinLabExtension(agentDir: string, spec: LabExtensionSpec): LabExtensionPin {
	installLabExtension(agentDir, spec);
	const marker = readLabExtensionVersion(agentDir, spec.id);
	if (!marker) throw new Error(`扩展 ${spec.id} 固定失败：装进 ${agentDir} 后读不回版本`);
	return { id: marker.id, version: marker.version, description: marker.description };
}

/**
 * Read one observation-relay line back into a typed event, the inverse of what the extension
 * appends. A corrupt line is returned as { kind: "corrupt" } rather than thrown, so a partially
 * written relay never crashes the run loop.
 */
export type LabObservation =
	| { kind: "tool"; call: LabCallFingerprint; durationMs?: number; at: number }
	| { kind: "settled"; aborted: boolean; at: number }
	| { kind: "consult"; inputHash: string; outputHash: string; isError: boolean; durationMs?: number; at: number }
	| { kind: "corrupt"; raw: string };

export function parseObservation(line: string): LabObservation {
	try {
		const obj = JSON.parse(line) as Record<string, unknown>;
		if (obj.kind === "tool" && obj.call && typeof obj.call === "object") {
			const c = obj.call as Record<string, unknown>;
			return {
				kind: "tool",
				call: { tool: String(c.tool), argsHash: String(c.argsHash), resultHash: String(c.resultHash), isError: Boolean(c.isError) },
				durationMs: typeof obj.durationMs === "number" ? obj.durationMs : undefined,
				at: Number(obj.at),
			};
		}
		if (obj.kind === "settled") return { kind: "settled", aborted: Boolean(obj.aborted), at: Number(obj.at) };
		if (obj.kind === "consult") {
			return {
				kind: "consult",
				inputHash: String(obj.inputHash),
				outputHash: String(obj.outputHash),
				isError: Boolean(obj.isError),
				durationMs: typeof obj.durationMs === "number" ? obj.durationMs : undefined,
				at: Number(obj.at),
			};
		}
	} catch {
		// fall through to corrupt
	}
	return { kind: "corrupt", raw: line };
}
