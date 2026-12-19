// A crash while the summarization request is in flight: the summary is not re-sent, and the session still works.
// The fake model holds the summarization request open, so the kill lands inside compaction instead of after a delay.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-compact-"));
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

const isSummary = (request) => JSON.stringify(request.messages).includes("conversation to summarize");
const calls = [];
let summaryHeld = false;
let releaseSummary;
const gate = new Promise((resolve) => { releaseSummary = resolve; });
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  if (isSummary(request)) {
    summaryHeld = true;
    await gate; // The worker is killed while this request is unanswered.
    return;
  }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const write = (delta, finish) => res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk",
    created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  write({ role: "assistant", content: "reply" }, null);
  // Reported usage is what makes the transcript count as full, so compaction can trigger.
  // 前两轮报小用量（不压缩，先把转录攒到可以被切分）；之后报超过窗口的用量，触发自动压缩。
  const promptTokens = calls.length <= 2 ? 500 : 25_000;
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: promptTokens, completion_tokens: 10, total_tokens: promptTokens + 10 } })}\n\n`);
  res.end("data: [DONE]\n\n");
});
responder.listen(0, "127.0.0.1");
await once(responder, "listening");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { mock: {
  api: "openai-completions", baseUrl: `http://127.0.0.1:${responder.address().port}/v1`, apiKey: "mock",
  models: [{ id: "work", name: "work", reasoning: false, input: ["text"], contextWindow: 20000, maxTokens: 4000 }] } } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({
  defaultProvider: "mock", defaultModel: "work",
  // 窗口 20000、保留 18000: 一次上报 25000 token 的用量就够越过门限, 不靠堆对话长度。
  compaction: { enabled: true, reserveTokens: 18000, keepRecentTokens: 100 },
}));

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
const waitFor = async (fn, label, tries = 3000) => {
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
  const started = await phone.take("hello", (frame) => frame.requestId === "start");
  const file = started.state.sessionFile;
  assert.ok(file, "the new session is persisted");
  phone.send({ type: "permission-mode", mode: "allow" });
  // 用量报得比窗口还大，pi 在第二轮就进入自动压缩，摘要请求被下面挂住。
  const padding = "a".repeat(1200);
  for (const index of [1, 2]) {
    phone.send({ type: "prompt", text: `turn ${index} ${padding}` });
    await phone.take("event", (frame) => frame.event.type === "agent_settled");
  }
  phone.send({ type: "prompt", text: "third turn" });
  const failure = await Promise.race([
    waitFor(() => summaryHeld, "summarization request", 600).then(() => undefined),
    phone.take("error", () => true).then((frame) => frame.message),
  ]);
  assert.equal(failure, undefined, `compaction never started: ${failure} calls=${calls.length} last=${JSON.stringify(calls.at(-1)?.messages?.length)} out=${output.slice(-400)}`);
  const before = calls.length;
  const worker = [...output.matchAll(/Ready \d+ worker (\d+)/g)].at(-1)?.[1];
  assert.ok(worker);
  const closed = once(phone.ws, "close");
  process.kill(Number(worker), "SIGKILL");
  await closed;
  releaseSummary();
  await waitFor(() => (output.match(/Recovered worker/g) ?? []).length > 0, "worker recovered", 4000);

  const back = await connect();
  back.send({ type: "open", cwd: job, sessionFile: file, requestId: "recover" });
  const reopened = await back.take("hello", (frame) => frame.requestId === "recover");
  assert.equal(reopened.state.sessionFile, file);
  await sleep(800);
  assert.equal(calls.length, before, "an interrupted summary is not re-sent after recovery");
  assert.equal(calls.filter(isSummary).length, 1, "exactly one summarization request was made");

  back.send({ type: "prompt", text: "continue after interrupted compaction" });
  await sleep(600);
  assert.ok(calls.length > before, "the session still answers after the interrupted summary");
  console.log("PASS compaction interrupted mid-summary: one summary request, none replayed, session usable");
  back.ws.terminate();
} finally {
  // Keep-alive sockets from the last request would otherwise hold the server open forever.
  responder.closeAllConnections?.();
  responder.close();
  if (svc.exitCode === null && !svc.signalCode) {
    svc.kill("SIGKILL");
    await once(svc, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
// The fixture and websocket teardown keep handles alive past the assertions; a regression run must not hang here.
process.exit(0);
