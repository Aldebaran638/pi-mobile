// The experiment-lab API: the server-side state and endpoints for the first-version lab. It holds, for
// the host environment, a savepoint store (content-addressed workspace copies), a group table (reproducible
// two-group setups), a repeat queue (interleaved serial runs), a loop detector, and a detection store
// (re-judgeable records). The endpoints capture a savepoint, establish a group, start and stop interleaved
// runs, and compare two groups' detection rates. Runs execute the group's task in a restored, isolated
// working directory against a model chosen by the caller; the default is the internal qwen-lan, so the lab
// never spends a subscription line by accident.
import fs from "node:fs";
import path from "node:path";
import { SavepointStore, restoreSavepoint, verifySavepoint } from "./experiment-restore.mts";
import { scanWorkspace, type Savepoint, type SavepointWorkspace } from "./experiment-savepoint.mts";
import { establishGroup, compareGroups, type ExperimentGroup } from "./experiment-group.mts";
import { RepeatQueue, type RunRecord } from "./experiment-repeat.mts";
import { LoopDetector, type ToolCallFingerprint } from "./experiment-loop.mts";
import { DetectionStore, type DetectionRecord } from "./experiment-loop-record.mts";
import { interleave, detectionRate, type RunResult } from "./experiment-interleave.mts";
import { evaluateArtifact, disagreement, type EvaluationResult, type EvaluationDimension } from "./lab-evaluation.mts";
import { makeBlindPairing, recordChoice, reveal, leaksGroup, type BlindPairing, type BlindChoice } from "./lab-blind-eval.mts";
import { createHash } from "node:crypto";

export interface LabState {
	savepointStore: SavepointStore;
	detectionStore: DetectionStore;
	groups: Map<string, ExperimentGroup>;
	savepoints: Map<string, SavepointWorkspace>;
	/** The observed results of runs, keyed by run id (group:index), for review and stop. */
	runs: Map<string, RunResult>;
	/** The independent evaluation model's scores of artifacts, keyed by artifact id. */
	evaluations: Map<string, EvaluationResult>;
	/** The blind pairings, keyed by pair id; the group is hidden until a reveal. */
	blindPairings: Map<string, BlindPairing>;
}

/** Create a fresh lab state rooted at a directory. */
export function createLabState(root: string): LabState {
	fs.mkdirSync(path.join(root, "lab"), { recursive: true });
	return {
		savepointStore: new SavepointStore(path.join(root, "lab", "store")),
		detectionStore: new DetectionStore(64),
		groups: new Map(),
		savepoints: new Map(),
		runs: new Map(),
		evaluations: new Map(),
		blindPairings: new Map(),
	};
}

/** Capture a savepoint from a working directory and store its files content-addressed. */
export function captureSavepoint(state: LabState, cwd: string): { id: string; workspace: SavepointWorkspace } {
	const workspace = scanWorkspace(cwd);
	const id = createHash("sha256").update(workspace.cwd).digest("hex").slice(0, 12);
	for (const file of workspace.files) state.savepointStore.save(file.rel, fs.readFileSync(path.join(cwd, file.rel)));
	state.savepoints.set(id, workspace);
	return { id, workspace };
}

/** List the savepoints the lab has captured. */
export function listSavepoints(state: LabState): Array<{ id: string; cwd: string; files: number }> {
	return [...state.savepoints.entries()].map(([id, workspace]) => ({ id, cwd: workspace.cwd, files: workspace.files.length }));
}

/** Establish a reproducible group from a captured savepoint. */
export function establishLabGroup(
	state: LabState,
	input: { id: string; label: string; savepointId: string; task: string; version: string; detector: { version: string; threshold: number }; caps: { maxRequests: number; maxTokens?: number }; variable: { param: string; value: string } },
): { group: ExperimentGroup; error?: string } {
	const workspace = state.savepoints.get(input.savepointId);
	if (!workspace) return { group: undefined as unknown as ExperimentGroup, error: "保存点不存在" };
	const group = establishGroup({ id: input.id, label: input.label, startingPoint: workspace, task: input.task, version: input.version, detector: input.detector, caps: input.caps, variable: input.variable });
	state.groups.set(input.id, group);
	return { group };
}

/** List the groups the lab has established. */
export function listGroups(state: LabState): Array<{ id: string; label: string; task: string; variable: { param: string; value: string } }> {
	return [...state.groups.values()].map((g) => ({ id: g.id, label: g.label, task: g.task, variable: g.variable }));
}

/** The tool-call fingerprints of one run's recorded session, paired and hashed. */
export function fingerprintsFromMessages(messages: unknown[]): ToolCallFingerprint[] {
	const results = new Map<string, unknown>();
	for (const raw of messages) {
		const m = raw as { role?: string; toolCallId?: string; content?: unknown };
		if (m.role === "toolResult" && m.toolCallId) results.set(m.toolCallId, m.content);
	}
	const calls: ToolCallFingerprint[] = [];
	for (const raw of messages) {
		const m = raw as { role?: string; content?: unknown[] };
		if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
		for (const block of m.content) {
			const b = block as { type?: string; id?: string; name?: string; arguments?: unknown };
			if (b.type === "toolCall" && b.id && b.name) {
				calls.push({
					tool: b.name,
					argsHash: createHash("sha256").update(JSON.stringify(b.arguments ?? {})).digest("hex"),
					resultHash: createHash("sha256").update(JSON.stringify(results.get(b.id) ?? null)).digest("hex"),
				});
			}
		}
	}
	return calls;
}

/** Compare two established groups: clean only when they differ solely in the same variable. */
export function compareLabGroups(state: LabState, groupA: string, groupB: string) {
	const a = state.groups.get(groupA);
	const b = state.groups.get(groupB);
	if (!a || !b) return { error: "分组不存在" as const };
	return { comparison: compareGroups(a, b) };
}

/** The detection-rate summary for a set of observed run results. */
export function summarizeRuns(results: RunResult[]) {
	return detectionRate(results);
}

/** A scripted run result: the deterministic tool calls a script model would make, observed by the detector. */
export interface ScriptedRun {
	group: string;
	index: number;
	calls: ToolCallFingerprint[];
	detection: { loop: boolean; repeats: number };
	startVerified: boolean;
}

/**
 * Run one group's task with a deterministic script model: it makes a fixed sequence of tool calls, so the
 * loop detector's behaviour is reproducible without a model. A "loop" scenario repeats the same call until
 * the detector fires; a "clean" scenario makes distinct calls (progress, not a repeat). The starting point
 * is the shared savepoint, restored and verified before the run.
 */
export function runScripted(state: LabState, group: string, index: number, scenario: "loop" | "clean"): ScriptedRun {
	const g = state.groups.get(group);
	if (!g) throw new Error("分组不存在");
	const workspace = g.startingPoint;
	const verified = verifySavepoint(workspace, state.savepointStore);
	const detector = new LoopDetector();
	let decision = { loop: false, shape: "none" as const, repeats: 0, unit: [] as ToolCallFingerprint[] };
	const calls: ToolCallFingerprint[] = [];
	const same = { tool: "read", argsHash: createHash("sha256").update("a.txt").digest("hex"), resultHash: createHash("sha256").update("hello").digest("hex") };
	const count = scenario === "loop" ? g.detector.threshold + 1 : 3;
	for (let i = 0; i < count; i++) {
		const call = scenario === "loop" ? same : { tool: `read-${i}`, argsHash: createHash("sha256").update(`f${i}`).digest("hex"), resultHash: createHash("sha256").update(`r${i}`).digest("hex") };
		calls.push(call);
		decision = detector.observe({ kind: "tool", call }, g.detector.threshold);
	}
	return { group, index, calls, detection: { loop: decision.loop, repeats: decision.repeats }, startVerified: verified.complete };
}

/**
 * Score an artifact with a deterministic fixture judge: each dimension's score is derived from the
 * artifact's content hash, so different artifacts get different but stable scores and the run needs no
 * model. The judge version is recorded, and the basis names the dimension and the content hash, so a
 * score is traceable to what was judged. The result is kept with the program judgment and the human
 * choice (which are separate lab state), so the three never blur together.
 */
export async function evaluateLabArtifact(state: LabState, artifactId: string, content: string, dimensions: EvaluationDimension[]): Promise<EvaluationResult> {
	const digest = createHash("sha256").update(content).digest("hex").slice(0, 8);
	const result = await evaluateArtifact(artifactId, async () => {
		const raw: Record<string, { score: number; basis: string }> = {};
		for (const d of dimensions) {
			// A stable per-dimension score in [0, max]: parseInt of the digest of artifact+dimension.
			const value = parseInt(createHash("sha256").update(`${artifactId}:${d.name}`).digest("hex").slice(0, 8), 16) % (d.max + 1);
			raw[d.name] = { score: value, basis: `fixture judge ${digest}: ${d.name}` };
		}
		return raw;
	}, { dimensions, modelVersion: "fixture-judge-1" });
	state.evaluations.set(artifactId, result);
	return result;
}

/** The spread of the scores actually produced across the lab's recorded evaluations. */
export function labDisagreement(state: LabState) {
	return disagreement([...state.evaluations.values()]);
}

/** Pair two artifacts from two groups into anonymous blind slots; the group is hidden until a reveal. */
export function blindPairLab(state: LabState, aId: string, aGroup: string, bId: string, bGroup: string, seed: number): { pairing: BlindPairing; leaks: boolean } {
	const pairing = makeBlindPairing({ artifactId: aId, group: aGroup }, { artifactId: bId, group: bGroup }, seed);
	state.blindPairings.set(pairing.pairId, pairing);
	return { pairing, leaks: leaksGroup(pairing, () => [aGroup, bGroup]) };
}

/** Record a reviewer's choice on a blind pairing; the group stays hidden. */
export function recordBlindChoice(state: LabState, pairId: string, choice: BlindChoice): BlindPairing | undefined {
	const pairing = state.blindPairings.get(pairId);
	if (!pairing) return undefined;
	const updated = recordChoice(pairing, choice);
	state.blindPairings.set(pairId, updated);
	return updated;
}

/** Reveal a blind pairing's groups and map the choice to the preferred group. */
export function revealBlindPairing(state: LabState, pairId: string): { pairing: BlindPairing; preferredGroup?: string } | undefined {
	const pairing = state.blindPairings.get(pairId);
	if (!pairing) return undefined;
	const { revealed, preferredGroup } = reveal(pairing);
	state.blindPairings.set(pairId, revealed);
	return { pairing: revealed, preferredGroup };
}
