// 更新交接时队列里有消息：续跑轮先做完上一条，排队消息不能在续跑开头被插进来。
// 实测：模型调 mobile.restart 时队列里有一条 followUp；切换后第一轮是"继续未完成工作"，
// 这一轮的模型请求里不能带排队消息；那一轮结束后才接续队列，排队消息单独一轮送达且只一次。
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-qafter-"));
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
let restarted = false;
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
  if (!restarted && text.includes("do long work")) {
    restarted = true;
    await gate; // 保持这一轮生成中，等测试把排队消息放进去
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
  return { ws, take, send: (message) => ws.send(JSON.stringify(message)) };
}
const has = (call, needle) => JSON.stringify(call.messages).includes(needle);
try {
  await waitFor(() => output.match(/Ready (\d+) worker/), "ready", 6000);
  const phone = await connect();
  phone.send({ type: "new-session", cwd: job, requestId: "main" });
  const start = await phone.take("hello", (frame) => frame.requestId === "main");
  const file = start.state.sessionFile;
  phone.send({ type: "permission-mode", mode: "allow" });
  phone.send({ type: "prompt", text: "do long work" });
  await phone.take("event", (frame) => frame.event.type === "agent_start");
  // 生成中，用户把下一条消息放进队列（followUp）。
  phone.send({ type: "prompt", sessionFile: file, messageId: "a".repeat(32), text: "queued after restart", queue: "followUp" });
  await phone.take("event", (frame) => frame.event.type === "queue_update" && frame.event.followUp?.length === 1);
  release(); // 放行模型，让它调用 mobile.restart
  const confirm = await phone.take("ui-confirm");
  phone.send({ type: "ui-confirm-answer", id: confirm.id, sessionFile: confirm.sessionFile, value: true });
  await Promise.race([
    waitFor(() => output.match(/Updated worker \d+ resumed/), "update completed", 12000),
    sleep(20000).then(() => { throw new Error(`update did not finish\n${output}`); }),
  ]);

  // 续跑轮：必须先继续上一条工作，排队消息不能出现在这一轮的模型请求里。
  await waitFor(() => calls.some((call) => has(call, "更新已通过启动检查")), "resume call", 600);
  const resumeIndex = calls.findIndex((call) => has(call, "更新已通过启动检查"));
  assert.ok(resumeIndex >= 0, "the resume turn reaches the model");
  assert.ok(!has(calls[resumeIndex], "queued after restart"), "queued message is not injected into the resume turn");

  // 续跑轮结束后才接续队列：排队消息单独一轮送达，只送一次。
  await waitFor(() => calls.some((call, index) => index > resumeIndex && has(call, "queued after restart")), "queued turn", 600);
  const queuedIndex = calls.findIndex((call, index) => index > resumeIndex && has(call, "queued after restart"));
  assert.ok(queuedIndex > resumeIndex, "the queued message arrives only after the resume turn");
  assert.match(JSON.stringify(calls[queuedIndex].messages), /已接续 1 条/, "carried queue is announced");
  assert.equal(calls.filter((call) => has(call, "queued after restart")).length, 1, "delivered exactly once");
  console.log("PASS queued message waits until the resume turn finishes");
} finally {
  responder.close();
  if (svc.exitCode === null && !svc.signalCode) {
    svc.kill("SIGKILL");
    await once(svc, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
