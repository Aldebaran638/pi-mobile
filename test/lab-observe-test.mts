import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import { startTrial, type TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { readTrialTrace, type TraceEvent } from "../server/lab/lab-trace-store.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-observe-"));
const labRoot = path.join(root, "lab");
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const destroyed = new Set<string>();

function allEvents(record: TrialRecord): TraceEvent[] {
  const events: TraceEvent[] = [];
  let afterSeq = 0;
  for (;;) {
    const page = readTrialTrace(labRoot, record.id, { afterSeq, limit: 500 });
    events.push(...page.events);
    if (page.nextAfterSeq === undefined) break;
    afterSeq = page.nextAfterSeq;
  }
  return events;
}

interface ToolCallEvidence { tool: string; argsFingerprint: string; resultFingerprint: string; callSeq: number; resultSeq: number }

function toolEvidence(events: TraceEvent[]): ToolCallEvidence[] {
  const results = new Map<string, TraceEvent>();
  for (const event of events) if (event.type === "tool_result") results.set(String(event.toolCallId), event);
  return events.filter((event) => event.type === "tool_call").map((call) => {
    const result = results.get(String(call.toolCallId));
    assert.ok(result, `tool call ${String(call.toolCallId)} has no result event`);
    assert.ok(result.seq > call.seq, "tool result must follow its call");
    return {
      tool: String(call.toolName), argsFingerprint: String(call.argsFingerprint),
      resultFingerprint: String(result.resultFingerprint), callSeq: call.seq, resultSeq: result.seq,
    };
  });
}

const key = (call: ToolCallEvidence) => `${call.tool}|${call.argsFingerprint}|${call.resultFingerprint}`;

function longestIdenticalRun(calls: ToolCallEvidence[]): number {
  let best = 0;
  let current = 0;
  for (let i = 0; i < calls.length; i++) {
    if (i > 0 && key(calls[i]!) === key(calls[i - 1]!)) current++;
    else current = 1;
    best = Math.max(best, current);
  }
  return best;
}

function repeatedUnitAt(calls: ToolCallEvidence[], start: number, unit: number, repeats: number): boolean {
  if (start + unit * repeats > calls.length) return false;
  for (let repeat = 1; repeat < repeats; repeat++) {
    for (let offset = 0; offset < unit; offset++) {
      if (key(calls[start + offset]!) !== key(calls[start + repeat * unit + offset]!)) return false;
    }
  }
  return true;
}

function cleanupTrials() {
  const dir = path.join(labRoot, "library", "trials");
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(dir, entry), "utf8")) as TrialRecord;
      if (record.env && !destroyed.has(record.env.name)) {
        destroyLabEnv(record.env);
        destroyed.add(record.env.name);
      }
    } catch { /* Best effort. */ }
  }
}

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(skill, "assets"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: 前端练习规范\n---\nUse tokens.\n");
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rules = path.join(root, "rules.md");
  fs.writeFileSync(rules, "# 前端规则\n不要横向溢出。\n");
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });
  process.env.PI_MOBILE_LAB_MOCK = "1";

  // 1. One trial gives the evidence for consecutive repeats, a cross-tool cycle and a changed result.
  const observe = await startTrial({
    labRoot, batchId: `obs-${suffix}`, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "observe", maxRequests: 20, timeoutMs: 90_000,
  });
  assert.equal(observe.record.status, "completed");
  const events = allEvents(observe.record);
  assert.ok(events.every((event, index) => index === 0 || event.seq > events[index - 1]!.seq));
  const calls = toolEvidence(events);
  assert.deepEqual(calls.map((call) => call.tool), ["read", "read", "read", "write", "read", "write", "read", "write", "read"]);

  // Consecutive repeat: three identical read calls with the same arguments and result fingerprints.
  assert.equal(key(calls[0]!), key(calls[1]!));
  assert.equal(key(calls[1]!), key(calls[2]!));
  assert.ok(longestIdenticalRun(calls) >= 3, "three consecutive identical calls are visible as a run");
  // Cross-tool cycle: [write same content, read] repeated twice with identical fingerprints.
  assert.equal(calls[3]!.tool, "write");
  assert.equal(calls[4]!.tool, "read");
  assert.ok(repeatedUnitAt(calls, 3, 2, 2), "the two-tool unit write->read repeats with identical fingerprints");
  // Result changed: same read arguments, but the result fingerprint changes after the last write.
  assert.equal(calls[8]!.tool, "read");
  assert.equal(calls[8]!.argsFingerprint, calls[0]!.argsFingerprint);
  assert.notEqual(calls[8]!.resultFingerprint, calls[0]!.resultFingerprint);
  assert.equal(longestIdenticalRun(calls.slice(3)), 1, "changing results/hand arguments break the cycle evidence");

  // 2. Normal waiting is recorded as its own evidence, not as a tool call or repeat.
  const help = await startTrial({
    labRoot, batchId: `obs-${suffix}-help`, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "help", maxRequests: 10, timeoutMs: 15_000,
  });
  assert.equal(help.record.status, "failed");
  assert.equal(help.record.stopReason, "help");
  const helpEvents = allEvents(help.record);
  const waiting = helpEvents.find((event) => event.type === "waiting");
  assert.ok(waiting);
  assert.equal(waiting.reason, "ui-confirm");
  assert.equal(waiting.toolCallId, undefined);
  const afterWaiting = helpEvents.filter((event) => event.seq > waiting.seq);
  assert.equal(afterWaiting.some((event) => event.type === "tool_call"), false, "waiting does not create a tool call");
  const termination = afterWaiting.find((event) => event.type === "termination");
  assert.equal(termination?.outcome, "help");
  assert.equal(termination?.delivered, false);

  console.log("PASS lab observe: observation leaves tools/input unchanged (parity test); trace evidence distinguishes consecutive repeat, cross-tool cycle, normal wait and changed result offline");
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
