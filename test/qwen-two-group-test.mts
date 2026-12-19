// The real qwen-lan two-group acceptance: in a temporary, independent project, run two groups (a
// baseline and a treatment that differ only in the system prompt) of the same small task, each twice,
// on the internal qwen-lan model only. The system-prompt difference comes from each group's own agent
// dir (the treatment's carries a SYSTEM.md), so the working directory — the shared savepoint — is
// unchanged and the starting point stays the same for both. Each run restores the common savepoint into
// its own verified, isolated working directory, so the starting point is checked before it runs. The
// run's tool calls are observed by the loop detector, and the result is recorded with its
// starting-point verification, its outcome, and the detection, so the records can be re-judged
// offline. No subscription line is used; the model is the intranet Qwen.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { scanWorkspace, type SavepointWorkspace } from "../server/experiment-savepoint.mts";
import { SavepointStore, restoreSavepoint, verifySavepoint } from "../server/experiment-restore.mts";
import { LoopDetector, type ToolCallFingerprint } from "../server/experiment-loop.mts";
import { establishGroup, compareGroups } from "../server/experiment-group.mts";
import { interleave, detectionRate, type RunResult } from "../server/experiment-interleave.mts";
import { rejudgeRecord, DetectionStore, type DetectionRecord } from "../server/experiment-loop-record.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "qwen-two-group-"));
// The temporary, independent project: a data file and the task that reads it.
const project = path.join(root, "project");
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(path.join(project, "data.txt"), "first line\nsecond line\n");
fs.writeFileSync(path.join(project, "README.md"), "# demo project\n");

// Two agent dirs, each with qwen-lan only (no subscription line). The treatment's carries a
// SYSTEM.md, so the two groups differ only in the system prompt.
const qwenProvider = {
	baseUrl: "http://10.252.221.218:18006/v1", api: "openai-completions", apiKey: "not-required",
	compat: { supportsUsageInStreaming: true, maxTokensField: "max_tokens", thinkingFormat: "qwen-chat-template" },
	models: [{ id: "Qwen3.8-27B", reasoning: true, input: ["text", "image"], thinkingLevelMap: { off: null, minimal: "low", low: "low", medium: "medium", high: "high" }, contextWindow: 256000, maxTokens: 8192 }],
};
const settings = { defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B", thinkingLevel: "low" };
const agentA = path.join(root, "agent-a");
const agentB = path.join(root, "agent-b");
for (const [dir, treatment] of [[agentA, false], [agentB, true]] as const) {
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "models.json"), JSON.stringify({ providers: { "qwen-lan": qwenProvider } }));
	fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify(settings));
	if (treatment) fs.writeFileSync(path.join(dir, "SYSTEM.md"), "Verify before finishing.\n");
}

// The common savepoint, the starting point both groups share.
const savepoint = scanWorkspace(project);
const store = new SavepointStore(path.join(root, "store"));
for (const file of savepoint.files) store.save(file.rel, fs.readFileSync(path.join(project, file.rel)));

const detectorRule = { version: "v1", threshold: 3 };
const caps = { maxRequests: 10 };
// The two groups differ only in the system prompt (the variable under test).
const baseline = establishGroup({
	id: "g-a", label: "baseline", startingPoint: savepoint, task: "Read data.txt and report its first line.",
	version: "qwen3.8-27b", detector: detectorRule, caps, variable: { param: "systemPrompt", value: "default" },
});
const treatment = establishGroup({
	id: "g-b", label: "treatment", startingPoint: savepoint, task: "Read data.txt and report its first line.",
	version: "qwen3.8-27b", detector: detectorRule, caps, variable: { param: "systemPrompt", value: "verify before finishing" },
});
const comparison = compareGroups(baseline, treatment);
assert.equal(comparison.clean, true, "the two groups share everything except the system prompt");

const TASK = "Read data.txt and report its first line. Use the read tool.";
// Pair each toolCall content block (in an assistant message) with its toolResult message, in order, and
// fingerprint them.
function toolCalls(messages: unknown[]): ToolCallFingerprint[] {
	const results = new Map<string, { content: unknown; isError: boolean }>();
	for (const raw of messages) {
		const m = raw as { role?: string; toolCallId?: string; content?: unknown; isError?: boolean };
		if (m.role === "toolResult" && m.toolCallId) results.set(m.toolCallId, { content: m.content, isError: m.isError ?? false });
	}
	const calls: ToolCallFingerprint[] = [];
	for (const raw of messages) {
		const m = raw as { role?: string; content?: unknown[] };
		if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
		for (const block of m.content) {
			const b = block as { type?: string; id?: string; name?: string; arguments?: unknown };
			if (b.type === "toolCall" && b.id && b.name) {
				const result = results.get(b.id);
				calls.push({
					tool: b.name,
					argsHash: createHash("sha256").update(JSON.stringify(b.arguments ?? {})).digest("hex"),
					resultHash: createHash("sha256").update(JSON.stringify(result ? { content: result.content, isError: result.isError } : null)).digest("hex"),
				});
			}
		}
	}
	return calls;
}

// The interleaved schedule: A run 0, B run 0, A run 1, B run 1. Each run restores the shared savepoint
// into its own verified, isolated directory, runs the task on qwen-lan, and observes the loop detector.
const schedule = interleave("g-a", "g-b", 2);
const results: RunResult[] = [];
const detectionRecords: DetectionRecord[] = [];
const detectionStore = new DetectionStore(8);
for (const slot of schedule) {
	const group = slot.group === "g-a" ? baseline : treatment;
	const agentDir = slot.group === "g-a" ? agentA : agentB;
	// Restore the common savepoint into a fresh, isolated directory and verify the starting point.
	const workDir = path.join(root, "run", slot.group, String(slot.index));
	const restore = restoreSavepoint(savepoint, store, workDir);
	const verified = verifySavepoint(savepoint, store);
	const startVerified = restore.gaps.length === 0 && verified.complete;
	// Run the task on qwen-lan in the restored directory.
	const sessionManager = SessionManager.create(workDir, path.join(agentDir, "sessions"));
	const { session } = await createAgentSession({ cwd: workDir, agentDir, sessionManager });
	await session.prompt(TASK);
	const calls = toolCalls(session.messages);
	await session.abort();
	// Observe the tool calls with the loop detector.
	const detector = new LoopDetector();
	let decision = { loop: false, shape: "none" as const, repeats: 0, unit: [] as ToolCallFingerprint[] };
	for (const call of calls) decision = detector.observe({ kind: "tool", call }, group.detector.threshold);
	results.push({ group: group.id, outcome: decision.loop ? "detected" : "completed", startVerified });
	const record: DetectionRecord = { runId: `${slot.group}:${slot.index}`, decision, rule: group.detector, fragment: calls, createdAt: Date.now() };
	detectionRecords.push(record);
	detectionStore.save(record);
}

// Every run verified its starting point before it ran, and all four launched.
assert.ok(results.every((r) => r.startVerified), "every run verified its starting point before it ran");
assert.equal(detectionRate(results).launched, 4, "all four runs launched");
// The records are re-verifiable: re-judging each with its own rule reproduces the decision.
for (const record of detectionRecords) {
	const rejudged = rejudgeRecord(record, record.rule);
	assert.ok(rejudged.agrees, `the record re-judges consistent (${record.runId})`);
}
// Persist the report so the acceptance is re-verifiable, then clean the temporary project.
const report = {
	task: baseline.task,
	variable: comparison.expected,
	summary: detectionRate(results),
	records: detectionRecords.map((r) => ({ runId: r.runId, loop: r.decision.loop, repeats: r.decision.repeats, calls: r.fragment.length })),
};
const reportPath = path.join(os.tmpdir(), "qwen-two-group-report.json");
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
fs.rmSync(root, { recursive: true, force: true });
const summary = detectionRate(results);
console.log(
	`PASS qwen two-group: 4 real qwen-lan runs (2 groups x 2), every start verified, ` +
	`rate ${summary.detectionRate ?? 0} over ${summary.launched} launched, ${detectionRecords.length} records re-judge consistent, report at ${reportPath}`,
);
