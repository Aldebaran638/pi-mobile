// Several live states at once across one crash, in managed mode where the PTY is a separate process.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-multistate-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const job = path.join(scratch, "job");
for (const dir of [home, agent, job]) fs.mkdirSync(dir, { recursive: true });
for (const name of ["server", "tools/prepare-service.mjs", "themes", "frontend/src", "frontend/test",
  "frontend/tools", "frontend/public", "frontend/package.json", "frontend/vite.config.ts",
  "frontend/index.html", "frontend/tsconfig.json", "test/checklist-test.mts", "test/ui-bridge-test.mts"]) {
  fs.cpSync(path.join(workspace, name), path.join(scratch, name), { recursive: true });
}
fs.symlinkSync(path.join(workspace, "frontend/node_modules"), path.join(scratch, "frontend/node_modules"));
fs.symlinkSync(path.join(workspace, "node_modules"), path.join(scratch, "node_modules"));
fs.copyFileSync(path.join(workspace, "run.sh"), path.join(scratch, "run.sh"));
fs.mkdirSync(path.join(scratch, "docs"));
fs.copyFileSync(path.join(workspace, "docs/requirements.md"), path.join(scratch, "docs/requirements.md"));

const calls = [];
let release;
const gate = new Promise((resolve) => { release = resolve; });
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  if (calls.length === 1) { await gate; return; } // the first turn is held open until the crash
  if (calls.length === 3) {
    // A third session asks for approval of a tool the phone never approves.
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const args = JSON.stringify({ command: "echo needs-approval" });
    res.write(`data: ${JSON.stringify({ id: "perm", object: "chat.completion.chunk", created: 1, model: request.model,
      choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "perm", type: "function", function: { name: "bash", arguments: args } }] }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: "perm", object: "chat.completion.chunk", created: 1, model: request.model,
      choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
    res.end("data: [DONE]\n\n");
    return;
  }
  // 4 is the auto-sent queued message; the background batch question is now call 6.
  if (calls.length === 2 || calls.length === 6) {
    const delivery = calls.length === 6 ? "background" : "foreground";
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const args = JSON.stringify({ action: "question.ask", input: { delivery, questions: [{ question: "Keep going?" }, { question: "Scope?" }] } });
    res.write(`data: ${JSON.stringify({ id: "ask", object: "chat.completion.chunk", created: 1, model: request.model,
      choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "ask", type: "function", function: { name: "tool_use", arguments: args } }] }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: "ask", object: "chat.completion.chunk", created: 1, model: request.model,
      choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
    res.end("data: [DONE]\n\n");
    return;
  }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const write = (delta, finish) => res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk",
    created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  write({ role: "assistant", content: `reply ${calls.length}` }, null);
  write({}, "stop");
  res.end("data: [DONE]\n\n");
});
responder.listen(0, "127.0.0.1");
await once(responder, "listening");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { mock: {
  api: "openai-completions", baseUrl: `http://127.0.0.1:${responder.address().port}/v1`, apiKey: "mock",
  models: [{ id: "work", name: "work", reasoning: true, input: ["text"] }] } } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "work" }));

const port = await new Promise((resolve) => {
  const probe = net.createServer();
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const svc = spawn("bash", ["run.sh", "--supervise"], {
  cwd: workspace,
  env: { HOME: home, PATH: process.env.PATH, PI_SOURCE: path.dirname(workspace),
    PI_MOBILE_WORKSPACE: scratch, PI_CODING_AGENT_DIR: agent,
    PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_PORT: String(port), PI_OFFLINE: "1" },
});
let output = "";
for (const stream of [svc.stdout, svc.stderr]) stream.on("data", (chunk) => { output += chunk; });
const waitFor = async (fn, label, tries = 2000) => {
  for (let i = 0; i < tries; i++) {
    const value = fn();
    if (value) return value;
    await sleep(50);
  }
  throw new Error(`timeout: ${label}\n${output.slice(-1500)}`);
};
const token = () => fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token()}`);
  await once(ws, "open");
  const frames = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw)));
  const take = (type, match = () => true) => waitFor(() => {
    const index = frames.findIndex((frame) => frame.type === type && match(frame));
    if (index >= 0) return frames.splice(index, 1)[0];
  }, type);
  await take("hello");
  return { ws, take, send: (message) => ws.send(JSON.stringify(message)) };
}
try {
  await waitFor(() => output.match(/Ready (\d+) worker/), "ready", 4000);
  const phone = await connect();
  phone.send({ type: "new-session", cwd: job, requestId: "start" });
  await phone.take("hello", (frame) => frame.requestId === "start");
  phone.send({ type: "permission-mode", mode: "allow" });
  phone.send({ type: "prompt", text: "hold" });
  await phone.take("event", (frame) => frame.event.type === "agent_start");
  const marker = path.join(job, "shell-alive");
  phone.send({ type: "terminal-start", name: "mixed", description: "survives the crash",
    command: `echo $PPID > '${marker}'; sleep 600; echo finished >> '${marker}'` });
  const started = await phone.take("terminal-start-result");
  assert.ok(started.ok, started.error);
  await waitFor(() => fs.existsSync(marker), "shell started");
  phone.send({ type: "prompt", text: "queued while busy", queue: "followUp" });
  let hello;
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    hello = await phone.take("hello");
    if (hello.queue?.followUpItems?.length === 1 && hello.state.sessionFile) break;
    await sleep(50);
  }
  const file = hello.state.sessionFile;
  assert.ok(file, "the session is persisted");
  assert.equal(hello.queue.followUpItems.length, 1, "the queued message is saved");

  // A second session holds an unanswered two-question batch.
  const asker = await connect();
  asker.send({ type: "new-session", cwd: job, requestId: "asker" });
  await asker.take("hello", (frame) => frame.requestId === "asker");
  asker.send({ type: "permission-mode", mode: "allow" });
  asker.send({ type: "prompt", text: "ask me" });
  const batch = await asker.take("ui-batch");
  assert.equal(batch.questions.length, 2, "the batch is waiting for the phone");
  asker.send({ type: "hello" });
  const askerHello = await asker.take("hello");
  const askerFile = askerHello.state.sessionFile;
  assert.ok(askerFile, "the asking session is persisted");

  // A third session is waiting for a permission the phone has not answered.
  const asker2 = await connect();
  asker2.send({ type: "new-session", cwd: job, requestId: "perm" });
  await asker2.take("hello", (frame) => frame.requestId === "perm");
  asker2.send({ type: "prompt", text: "need approval" });
  const approval = await asker2.take("ui-select");
  assert.ok(approval.options.includes("Allow once"), "the tool asks for approval");
  asker2.send({ type: "hello" });
  const permFile = (await asker2.take("hello")).state.sessionFile;
  assert.ok(permFile);


  const before = calls.length;
  const worker = [...output.matchAll(/Ready \d+ worker (\d+)/g)].at(-1)?.[1];
  assert.ok(worker);
  const killedAt = Date.now();
  const closed = once(phone.ws, "close");
  process.kill(Number(worker), "SIGKILL");
  await closed;
  await waitFor(() => (output.match(/Recovered worker/g) ?? []).length > 0, "worker recovered", 4000);

  const back = await connect();
  back.send({ type: "open", cwd: job, sessionFile: file, requestId: "recover" });
  await back.take("hello", (frame) => frame.requestId === "recover");
  const elapsed = Date.now() - killedAt;
  back.send({ type: "terminals" });
  const shells = (await back.take("terminals")).terminals;
  assert.deepEqual(shells.map((item) => item.id), [started.id], "the shell process outlived the worker");
  assert.equal(shells[0].commandState, "running");
  // Queued input no longer blocks: safe queues auto-send exactly once, and the crashed
  // generation itself stays gated (eligibleForRecovery requires an empty queue), so the one
  // new call must be the queued message, not a replayed generation resume.
  await sleep(800);
  assert.equal(calls.length, before + 1, "the queued message auto-sends once and the crashed generation is not replayed");
  assert.match(JSON.stringify(calls[before].messages).slice(-200), /queued while busy/);
  assert.match(fs.readFileSync(marker, "utf8").trim(), /^\d+$/, "the shell command ran once and is still sleeping");
  back.send({ type: "open", cwd: job, sessionFile: askerFile, requestId: "asker-back" });
  await back.take("hello", (frame) => frame.requestId === "asker-back");
  back.send({ type: "hello" });
  const askerAfter = await back.take("hello");
  assert.equal((askerAfter.questions ?? []).length, 2, "both questions still wait for an answer");
  assert.ok(batch.batchId);
  back.send({ type: "question-open", sessionFile: askerFile, id: askerAfter.questions[1].id });
  const restored = await back.take("ui-batch");
  assert.equal(restored.batchId, batch.batchId);
  assert.deepEqual(restored.questions, batch.questions);
  assert.notEqual(restored.id, batch.id);
  await sleep(500);
  assert.equal(calls.length, before + 1, "an unanswered batch never answers itself (only the queue auto-send already counted)");
  back.send({ type: "open", cwd: job, sessionFile: permFile, requestId: "perm-back" });
  await back.take("hello", (frame) => frame.requestId === "perm-back");
  await sleep(500);
  // The pending approval is expired on reopen, so it must not reappear as a live dialog.
  back.send({ type: "hello" });
  const permAfter = await back.take("hello");
  assert.equal((permAfter.questions ?? []).length, 0, "no question is left waiting");
  assert.equal(calls.length, before + 1, "an unanswered approval is never granted by itself (only the queue auto-send already counted)");
  assert.ok(elapsed < 15000, `recovery took ${elapsed} ms`);
  console.log(`PASS five states across one crash: shell, queue, batch, approval, generation; nothing replayed, ${elapsed} ms`);
  back.send({ type: "open", cwd: job, sessionFile: askerFile, requestId: "answer-after-crash" });
  await back.take("hello", frame => frame.requestId === "answer-after-crash");
  const answer = { type: "ui-batch-answer", sessionFile: askerFile, id: restored.id,
    answers: [{ status: "answered", answer: "answer-alpha" }, { status: "answered", answer: "answer-beta" }] };
  back.send({ ...answer, answers: answer.answers.slice(0, 1) });
  await back.take("error");
  back.send(answer);
  back.send(answer);
  await back.take("ui-dismiss", frame => frame.id === restored.id);
  await waitFor(() => calls.length > before, "batch notification", 200);
  await back.take("event", frame => frame.sessionFile === askerFile && frame.event.type === "agent_settled");
  assert.equal(calls.length, before + 2);
  const received = JSON.stringify(calls.at(-1).messages);
  assert.match(received, /answer-alpha.*answer-beta/);
  assert.equal(received.match(/answer-alpha|answer-beta/g)?.length, 2);
  console.log("PASS restored batch rejects partial frame and delivers duplicate submission once");
  back.send({ type: "prompt", text: "background batch" });
  const pending = (await back.take("questions-state", frame => frame.questions.length === 2 && frame.questions[0].id !== restored.questions[0].questionId)).questions;
  assert.ok(pending[0].batch);
  assert.equal(pending[1].batch, pending[0].batch);
  await waitFor(() => calls.length === 7, "independent tool continuation", 200);
  await back.take("event", frame => frame.event.type === "agent_settled" && frame.sessionFile === askerFile);
  back.send({ type: "prompt", text: "independent work" });
  await back.take("event", frame => frame.event.type === "agent_settled" && frame.sessionFile === askerFile);
  assert.equal(calls.length, 8);
  const open = { type: "question-open", sessionFile: askerFile, id: pending[1].id };
  back.send(open);
  const later = await back.take("ui-batch", frame => frame.canDefer);
  const drafts = ["draft one", "draft two"].map(text => ({selectedOptions: [], customAnswer: "", text}));
  back.send({ ...answer, id: later.id, answers: drafts.map(draft => ({ status: "deferred", draft })) });
  await back.take("questions-state", frame => frame.questions.length === 2 && frame.questions.every(item => item.deferred));
  back.send(open);
  const again = await back.take("ui-batch", frame => frame.id !== later.id && frame.canDefer);
  assert.deepEqual(again.questions.map(item => item.draft), drafts);
  assert.equal(calls.length, 8);
  console.log("PASS background group, independent turn, defer, reopen without model");
  back.send({ ...answer, id: again.id, answers: pending.map(() => ({status:"cancelled"})) });
  await back.take("ui-dismiss", frame => frame.id === again.id);
  back.send({type:"hello"});
  const afterCancel = await back.take("hello", frame => frame.state.sessionFile === askerFile);
  assert.equal(afterCancel.questions.length, 0);
  await sleep(500);
  assert.equal(calls.length, 8);
  const results = fs.readFileSync(askerFile, "utf8").trim().split("\n").map(line => JSON.parse(line))
    .filter(row => row.customType === "collaboration-question" && row.data.stage === "resolved");
  assert.deepEqual(results.map(row => row.data.result.status), ["answered", "answered", "cancelled", "cancelled"]);
  assert.deepEqual(results.slice(0,2).map(row => row.data.result.answer), ["answer-alpha", "answer-beta"]);
  console.log("PASS cancelling leaves previous answers intact and no pending questions or new requests");

  // Per session, not just in total: each session's own work reached the model exactly once.
  // A delivery is the request whose last message is that prompt; older history alone does not count.
  const prompts = (marker) =>
    calls.filter((request) => JSON.stringify(request.messages.at(-1)).includes(`\"${marker}`)).length;
  for (const marker of ["hold", "ask me", "need approval"]) {
    assert.equal(prompts(marker), 1, `${marker} reached the model once for its own session`);
  }
  assert.ok(prompts("queued while busy") <= 1, "a queued message is delivered at most once");
  console.log("PASS per-session call counts stay at one across the crash");
  back.ws.close();
  phone.ws.terminate();
} finally {
  responder.close();
  if (svc.exitCode === null && !svc.signalCode) {
    svc.kill("SIGKILL");
    await once(svc, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
