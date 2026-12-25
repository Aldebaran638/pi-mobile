import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { destroyLabEnv } from "../server/lab/lab-env.mts";
import { appResponse } from "../server/apps.mts";
import { redactSummary } from "../containers/lab/extensions/lab-trace.ts";
import { startTrial, type TrialRecord } from "../server/lab/lab-run.mts";
import { prepareStart } from "../server/lab/lab-start.mts";
import { readTrialTrace, type TraceEvent } from "../server/lab/lab-trace-store.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const docker = (args: string[], timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-trace-record-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;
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
      model: { provider: "intranet", id: "Muse-Glimmer-1.5-30B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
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

  assert.equal(trace.usageUnknownEvents, 0);
  assert.equal(trace.truncated, false);
  assert.equal(trace.droppedEvents, 0);
  // Redaction keeps secrets, raw payloads and base64 images out of summaries.
  const redacted = redactSummary({ apiKey: "sk-live-SECRETSECRET123", content: "x".repeat(500), image: { type: "image", mimeType: "image/png", data: "A".repeat(1000) }, command: "curl -H 'Authorization: Bearer abcdefgh12345678'" });
  assert.ok(!redacted.includes("SECRETSECRET"));
  assert.ok(redacted.includes("[redacted]"));
  assert.ok(!redacted.includes("A".repeat(50)));
  assert.ok(redacted.length <= 440);
  assert.ok(!redacted.includes("abcdefgh12345678"));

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
    assert.equal(response.usageSource, "provider-reported");
    assert.equal(response.confirmed, true);
  }
  assert.ok(events.filter((event) => event.type === "pre_send").length >= 8, "pre-send observations are recorded separately from confirmed responses");
  for (const preSend of events.filter((event) => event.type === "pre_send")) {
    assert.match(String(preSend.payloadFingerprint), /^[0-9a-f]{64}$/);
    assert.equal(preSend.boundary, "before-provider-send");
    assert.ok(typeof preSend.payloadSummary === "string" && preSend.payloadSummary.length <= 260);
  }
  const fileChanges = events.find((event) => event.type === "file_changes");
  assert.ok(fileChanges);
  assert.ok(Array.isArray(fileChanges.added) && fileChanges.added.includes("dist/index.html") && fileChanges.added.includes(".lab/screenshots/draft.png"));
  assert.equal(fileChanges.unknown, undefined);
  const termination = events.find((event) => event.type === "termination");
  assert.ok(termination);
  assert.equal(termination.outcome, "delivered");
  assert.equal(termination.delivered, true);
  assert.ok(events.filter((event) => event.type === "task_progress").length >= 1);
  assert.ok(!JSON.stringify(events).includes("iVBORw0KGgo"), "base64 screenshots are not stored in trace summaries");
  const toolCalls = events.filter((event) => event.type === "tool_call");
  const toolResults = events.filter((event) => event.type === "tool_result");
  assert.deepEqual(toolCalls.map((event) => event.toolName), ["write", "lab_check", "lab_build", "lab_screenshot", "lab_read_image", "write", "lab_check"]);
  assert.equal(toolResults.length, toolCalls.length);
  for (const call of toolCalls) {
    assert.match(String(call.argsFingerprint), /^[0-9a-f]{64}$/);
    assert.ok(typeof call.argsSummary === "string" && call.argsSummary.length > 0 && call.argsSummary.length <= 370);
  }
  for (const result of toolResults) {
    assert.match(String(result.resultFingerprint), /^[0-9a-f]{64}$/);
    assert.ok(typeof result.resultSummary === "string" && result.resultSummary.length > 0 && result.resultSummary.length <= 370);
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

  // Authenticated paginated read over HTTP stays read-only.
  let mode: "anonymous" | "authenticated" = "anonymous";
  const server = http.createServer(async (req, res) => {
    const result = await appResponse(req, new URL(req.url!, "http://localhost"), mode, path.join(root, "no-grant"));
    res.writeHead(result.code).end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const traceUrl = `http://127.0.0.1:${address.port}/api/apps/lab/trace?trialId=${record.id}`;
  try {
    assert.equal((await fetch(`${traceUrl}&limit=5`)).status, 401);
    mode = "authenticated";
    const page1 = await fetch(`${traceUrl}&limit=5`);
    assert.equal(page1.status, 200);
    const body1 = (await page1.json()) as { events: TraceEvent[]; nextAfterSeq?: number; index: { trialId: string } };
    assert.deepEqual(body1.events.map((event) => event.seq), [1, 2, 3, 4, 5]);
    assert.equal(body1.nextAfterSeq, 5);
    assert.equal(body1.index.trialId, record.id);
    const page2 = (await (await fetch(`${traceUrl}&afterSeq=5&limit=5`)).json()) as { events: TraceEvent[] };
    assert.deepEqual(page2.events.map((event) => event.seq), [6, 7, 8, 9, 10]);
    assert.equal((await fetch(traceUrl, { method: "PUT" })).status, 405);
    assert.ok([400, 404].includes((await fetch(`${traceUrl}/../../etc`)).status));
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/apps/lab/trace?trialId=../etc`)).status, 400);
  } finally {
    server.close();
  }

  // Asking for help records the waiting event and a non-delivery termination.
  const helpBatch = `trace-${suffix}-help`;
  const help = await startTrial({
    labRoot, batchId: helpBatch, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "help", maxRequests: 10, timeoutMs: 15_000,
  });
  assert.equal(help.record.status, "failed");
  assert.equal(help.record.stopReason, "help");
  const helpEvents = allEvents(help.record);
  assert.ok(helpEvents.some((event) => event.type === "waiting" && event.reason === "ui-confirm"));
  const helpTermination = helpEvents.find((event) => event.type === "termination");
  assert.equal(helpTermination?.outcome, "help");
  assert.equal(helpTermination?.delivered, false);
  assert.equal(helpEvents.some((event) => event.type === "assistant_message" && event.stopReason === "stop"), false);

  // A small trace limit truncates further events and marks it instead of silently growing.
  process.env.PI_LAB_TRACE_SEGMENT_BYTES = "600";
  process.env.PI_LAB_TRACE_MAX_BYTES = "1200";
  const truncatedBatch = `trace-${suffix}-trunc`;
  const truncated = await startTrial({
    labRoot, batchId: truncatedBatch, owner, sample: "bookmarks", repeatIndex: 0, startDirectory: start.directory,
    mode: "mock", mockScenario: "read", maxRequests: 10, timeoutMs: 20_000,
  });
  assert.equal(truncated.record.status, "completed");
  const truncTrace = truncated.record.trace!;
  assert.equal(truncTrace.truncated, true);
  assert.ok(truncTrace.droppedEvents > 0);
  assert.ok(truncTrace.events > 0);
  const truncEvents = allEvents(truncated.record);
  assert.equal(truncEvents.length, truncTrace.events);
  assert.ok(truncEvents.every((event, index) => index === 0 || event.seq > truncEvents[index - 1]!.seq));

  // Archive capacity is not the old 200-event in-memory bound: first and last remain readable across segments.
  const bigId = `big-${suffix}`;
  const bigDir = path.join(labRoot, "library", "trials", bigId, "trace");
  fs.mkdirSync(bigDir, { recursive: true });
  const writeSegment = (file: string, from: number, to: number) => {
    const lines = [];
    for (let seq = from; seq <= to; seq++) lines.push(JSON.stringify({ seq, at: 1_700_000_000_000 + seq, trialId: bigId, batchId: bigId, startDigest: start.manifest.digest, source: "host", type: "sample" }));
    fs.writeFileSync(path.join(bigDir, file), lines.join("\n") + "\n");
  };
  writeSegment("segment-000001.jsonl", 1, 150);
  writeSegment("segment-000002.jsonl", 151, 250);
  fs.writeFileSync(path.join(labRoot, "library", "trials", bigId, "trace-index.json"), JSON.stringify({
    format: 1, trialId: bigId, batchId: bigId, owner, startDigest: start.manifest.digest, sample: "bookmarks", repeatIndex: 0,
    collectedAt: new Date().toISOString(), events: 250, firstSeq: 1, lastSeq: 250, gaps: [], duplicateSeqs: [], truncated: false, droppedEvents: 0, usageUnknownEvents: 0,
    segments: [{ file: "segment-000001.jsonl", events: 150, bytes: 1, firstSeq: 1, lastSeq: 150 }, { file: "segment-000002.jsonl", events: 100, bytes: 1, firstSeq: 151, lastSeq: 250 }],
  }));
  const big = readTrialTrace(labRoot, bigId, { limit: 500 });
  assert.equal(big.events.length, 250);
  assert.equal(big.events[0]!.seq, 1);
  assert.equal(big.events.at(-1)!.seq, 250);
  const bigTail = readTrialTrace(labRoot, bigId, { afterSeq: 245, limit: 10 });
  assert.deepEqual(bigTail.events.map((event) => event.seq), [246, 247, 248, 249, 250]);

  console.log(`PASS lab trace record: ${trace.segments.length} container segments archived, ${trace.events} sequenced associated events, retry link and budget block recorded, pre-send/file changes/redaction/HTTP paging/waiting/truncation and 250-event archive verified`);
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  delete process.env.PI_LAB_TRACE_SEGMENT_BYTES;
  delete process.env.PI_LAB_TRACE_MAX_BYTES;
  delete process.env.PI_MOBILE_LAB_DIR;
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
