// 更新不被待答问题挡住：会话 A 的问答对话框开着时，会话 B 照样能触发更新；
// 切换后 A 的问题原样回来、还能回答，且不重放任何请求。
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-qhandoff-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const jobA = path.join(scratch, "job-a");
const jobB = path.join(scratch, "job-b");
for (const dir of [home, agent, jobA, jobB]) fs.mkdirSync(dir, { recursive: true });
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
let asked = false;
const toolCall = (name, args) => [
  `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "work", choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: name, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "work", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`,
];
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  const text = JSON.stringify(request.messages);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  if (!asked && text.includes("ask the phone")) {
    asked = true;
    for (const line of toolCall("tool_use", { action: "question.ask", input: { questions: [{ question: "Scope?" }, { question: "Notes?" }] } })) res.write(line);
    res.end("data: [DONE]\n\n");
    return;
  }
  if (text.includes("update now")) {
    for (const line of toolCall("tool_use", { action: "mobile.restart", input: {} })) res.write(line);
    res.end("data: [DONE]\n\n");
    return;
  }
  const write = (delta, finish) => res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk",
    created: 1, model: "work", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  write({ role: "assistant", content: `reply ${calls.length}` }, null);
  write({}, "stop");
  res.end("data: [DONE]\n\n");
});
responder.listen(0, "127.0.0.1");
await once(responder, "listening");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { mock: {
  api: "openai-completions", baseUrl: `http://127.0.0.1:${responder.address().port}/v1`, apiKey: "mock",
  models: [{ id: "work", name: "work", reasoning: false, input: ["text"] }] } } }));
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
  return { ws, frames, take, send: (message) => ws.send(JSON.stringify(message)) };
}
async function newSession(phone, cwd, requestId) {
  phone.send({ type: "new-session", cwd, requestId });
  return phone.take("hello", (frame) => frame.requestId === requestId);
}
try {
  await waitFor(() => output.match(/Ready (\d+) worker/), "ready", 6000);
  const phone = await connect();
  // 会话 A：模型提问，对话框开着等用户回答。
  const a = await newSession(phone, jobA, "a");
  const fileA = a.state.sessionFile;
  phone.send({ type: "permission-mode", mode: "allow" });
  phone.send({ type: "prompt", text: "ask the phone" });
  const batch = await phone.take("ui-batch");
  assert.equal(batch.questions.length, 2, "the batch is open on the phone");

  // 会话 B：另一个会话的模型请求更新。A 的问题不能挡住这次切换。
  const b = await newSession(phone, jobB, "b");
  assert.ok(b.state.sessionFile);
  phone.send({ type: "permission-mode", mode: "allow" });
  phone.send({ type: "prompt", text: "update now" });
  const confirm = await phone.take("ui-confirm");
  phone.send({ type: "ui-confirm-answer", id: confirm.id, sessionFile: confirm.sessionFile, value: true });
  await Promise.race([
    waitFor(() => output.match(/Updated worker \d+ resumed/), "update completed", 12000),
    sleep(20000).then(() => { throw new Error(`update did not finish\n${output.slice(-1500)}`); }),
  ]);
  assert.doesNotMatch(output, /请先处理待答问题/, "a pending question never blocks the switch");

  // 切换后：A 的问题还在，能继续回答，且没有重放。
  const back = await connect();
  back.send({ type: "open", cwd: jobA, sessionFile: fileA, requestId: "reopen" });
  const reopened = await back.take("hello", (frame) => frame.requestId === "reopen");
  const questions = reopened.questions ?? [];
  assert.equal(questions.length, 2, `the questions survive the switch: ${JSON.stringify(questions)}`);
  assert.ok(questions.every((question) => !question.deferred), "they stay answerable");

  // 从待办里重新打开其中一题来回答（和手机上点那一条是同一个入口）。
  const before = calls.length;
  back.send({ type: "question-open", sessionFile: fileA, id: questions[0].id });
  const single = await back.take("ui-question", () => true).catch(() => undefined);
  if (single) back.send({ type: "ui-question-answer", id: single.id, sessionFile: fileA, answer: { status: "answered", answer: "ok" } });
  else {
    const again = await back.take("ui-batch");
    back.send({ type: "ui-batch-answer", id: again.id, sessionFile: fileA,
      answers: (again.questions ?? []).map(() => ({ status: "answered", answer: "ok" })) });
  }
  await waitFor(() => calls.length > before, "the answer reaches the model", 400);
  assert.equal(calls.length, before + 1, "one answer, one model request");
  assert.doesNotMatch(JSON.stringify(calls.at(-1).messages), /replay/, "nothing is replayed");
  console.log("PASS a pending question no longer blocks an update and survives the switch");
} finally {
  responder.close();
  if (svc.exitCode === null && !svc.signalCode) {
    svc.kill("SIGKILL");
    await once(svc, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}