import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { destroyLabEnv } from "../server/lab-env.mts";
import { startTrial, type TrialRecord } from "../server/lab-run.mts";
import { prepareStart } from "../server/lab-start.mts";
import { readTrialTrace, type TraceEvent } from "../server/lab-trace-store.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-trace-record-"));
const labRoot = path.join(root, "lab");
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const batchId = `trace-${suffix}`;
const destroyed = new Set<string>();

function rawCount(record: TrialRecord) {
  const result = docker(["exec", "--user", "node", record.env!.container, "cat", "/tmp/lab-requests.jsonl"]);
  return (result.stdout ?? "").trim().split("\n").filter(Boolean).length;
}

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
      model: { provider: "qwen-lan", id: "Qwen3.8-27B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });
  process.env.PI_MOBILE_LAB_MOCK = "1";
  process.env.PI_LAB_TRACE_SEGMENT_BYTES = "1200";

  // 1. A complete rework trial persists rotating container-side segments with associations and sequence.
  const { record } = await startTrial({
    labRoot, batchId, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "rework", maxRequests: 20, timeoutMs: 120_000,
  });
  assert.equal(record.status, "completed");
  assert.ok(record.env);
  const trace = record.trace;
  assert.ok(trace);
  assert.equal(trace.error, undefined);
  assert.equal(trace.trialId, record.id);
  assert.equal(trace.batchId, batchId);
  assert.equal(trace.owner, owner);
  assert.equal(trace.startDigest, start.manifest.digest);
  assert.equal(trace.sample, "bookmarks");
  assert.equal(trace.repeatIndex, 0);
  assert.ok(trace.segments.length > 1, `expected several trace segments, got ${trace.segments.length}`);
  assert.deepEqual(trace.gaps, []);
  assert.deepEqual(trace.duplicateSeqs, []);
  assert.equal(trace.firstSeq, 1);
  assert.equal(trace.lastSeq, trace.events);
  const traceDir = path.join(labRoot, "library", "trials", record.id, "trace");
  assert.ok(fs.existsSync(path.join(labRoot, "library", "trials", record.id, "trace-index.json")));
  assert.equal(fs.readdirSync(traceDir).filter((name) => name.endsWith(".jsonl")).length, trace.segments.length);

  // Pagination reads the archive without any model call and without changing the stored files.
  const filesBefore = trace.segments.map((segment) => fs.statSync(path.join(traceDir, segment.file)).mtimeMs);
  const requestsBefore = rawCount(record);
  const events = allEvents(record);
  assert.equal(events.length, trace.events);
  assert.deepEqual(events.map((event) => event.seq), Array.from({ length: trace.events }, (_, index) => index + 1));
  const firstPage = readTrialTrace(labRoot, record.id, { limit: 5 });
  assert.equal(firstPage.events.length, 5);
  assert.equal(firstPage.nextAfterSeq, 5);
  const secondPage = readTrialTrace(labRoot, record.id, { afterSeq: 5, limit: 5 });
  assert.deepEqual(secondPage.events.map((event) => event.seq), [6, 7, 8, 9, 10]);
  assert.equal(rawCount(record), requestsBefore, "reading the trace must not call the model");
  assert.deepEqual(trace.segments.map((segment) => fs.statSync(path.join(traceDir, segment.file)).mtimeMs), filesBefore);
  for (const event of events) {
    assert.equal(event.trialId, record.id);
    assert.equal(event.batchId, batchId);
    assert.equal(event.startDigest, start.manifest.digest);
  }
  const providerRequests = events.filter((event) => event.type === "provider_request");
  const providerResponses = events.filter((event) => event.type === "provider_response");
  assert.equal(providerRequests.length, 8);
  assert.equal(providerResponses.length, 8);
  assert.deepEqual(providerRequests.map((event) => event.attempt), [1, 2, 3, 4, 5, 6, 7, 8]);
  const responseIds = new Set(providerResponses.map((event) => event.requestId));
  for (const request of providerRequests) {
    assert.equal(typeof request.requestId, "string");
    assert.ok(responseIds.has(request.requestId), `request ${String(request.requestId)} has no matching response`);
    assert.equal(request.sameAsPrevious, false);
  }
  for (const response of providerResponses) {
    assert.equal(response.status, 200);
    assert.equal(response.usageKnown, true);
  }
  const toolCalls = events.filter((event) => event.type === "tool_call");
  const toolResults = events.filter((event) => event.type === "tool_result");
  assert.deepEqual(toolCalls.map((event) => event.toolName), ["write", "lab_check", "lab_build", "lab_screenshot", "lab_read_image", "write", "lab_check"]);
  assert.equal(toolResults.length, toolCalls.length);
  for (const call of toolCalls) {
    assert.match(String(call.argsFingerprint), /^[0-9a-f]{64}$/);
  }
  for (const result of toolResults) {
    assert.match(String(result.resultFingerprint), /^[0-9a-f]{64}$/);
  }
  const assistantMessages = events.filter((event) => event.type === "assistant_message");
  assert.equal(assistantMessages.filter((event) => event.stopReason === "stop").length, 1);
  assert.equal(assistantMessages.at(-1)?.stopReason, "stop");
  assert.ok(!JSON.stringify(events).includes("已修复并重新通过检查，交付完成。"), "trace stores fingerprints/hashes, not full answer text");

  destroyLabEnv(record.env);
  destroyed.add(record.env.name);
  assert.equal(fs.existsSync(traceDir), true, "archived segments remain after the container is gone");
  assert.deepEqual(allEvents(record).map((event) => event.seq), events.map((event) => event.seq));

  // 2. Retries reuse the same body: the trace links the retry to the previous request and records the budget block.
  const retryBatch = `trace-${suffix}-retry`;
  const retry = await startTrial({
    labRoot, batchId: retryBatch, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "retry", maxRequests: 1, timeoutMs: 30_000,
  });
  assert.equal(retry.record.status, "failed");
  assert.equal(retry.record.stopReason, "request-limit");
  assert.ok(retry.record.env);
  const retryTrace = retry.record.trace!;
  assert.equal(retryTrace.batchId, retryBatch);
  assert.equal(retryTrace.error, undefined);
  const retryEvents = allEvents(retry.record);
  const retryRequests = retryEvents.filter((event) => event.type === "provider_request");
  assert.ok(retryRequests.length >= 2);
  assert.equal(retryRequests[0]!.sameAsPrevious, false);
  const repeated = retryRequests.slice(1).every((event) => event.sameAsPrevious === true && event.linkedRequestId === retryRequests[retryRequests.indexOf(event) - 1]!.requestId);
  assert.equal(repeated, true, "retry attempts link to the previous request");
  const blocked = retryEvents.filter((event) => event.type === "budget_blocked");
  assert.ok(blocked.length >= 1);
  assert.equal(blocked.at(-1)?.reason, "request-limit");
  assert.ok(retryRequests.some((event) => event.requestId === blocked.at(-1)?.requestId));

  console.log(`PASS lab trace record: ${trace.segments.length} container segments archived, ${trace.events} sequenced associated events, retry link and budget block recorded, reads call no model`);
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  delete process.env.PI_LAB_TRACE_SEGMENT_BYTES;
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
