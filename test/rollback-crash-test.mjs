// 更新失败自动回退，随后再崩一次：候选起不来时旧 worker 继续服务，崩溃后从快照恢复，会话不重放。
// 更新只能由模型调用 mobile.restart 触发，所以这里让假模型自己发起。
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-rollback-"));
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
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const write = (delta, finish) => res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk",
    created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  if (calls.length === 1) {
    const args = JSON.stringify({ action: "mobile.restart", input: {} });
    res.write(`data: ${JSON.stringify({ id: "up", object: "chat.completion.chunk", created: 1, model: request.model,
      choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "up", type: "function", function: { name: "tool_use", arguments: args } }] }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: "up", object: "chat.completion.chunk", created: 1, model: request.model,
      choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
    res.end("data: [DONE]\n\n");
    return;
  }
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
try {
  await waitFor(() => output.match(/Ready (\d+) worker/), "ready", 6000);
  const phone = await connect();
  phone.send({ type: "new-session", cwd: job, requestId: "start" });
  const started = await phone.take("hello", (frame) => frame.requestId === "start");
  const file = started.state.sessionFile;
  assert.ok(file, "the session is persisted before an update can be requested");
  const worker = [...output.matchAll(/Ready \d+ worker (\d+)/g)].at(-1)?.[1];
  assert.ok(worker, "the supervisor reports its worker");
  phone.send({ type: "permission-mode", mode: "allow" });

  // 候选代码坏掉：候选进程起不来（加载即失败），更新必须整体取消。
  fs.appendFileSync(path.join(scratch, "server/server.mts"), "\nthis is not valid typescript (\n");
  const before = calls.length;
  phone.send({ type: "prompt", text: "please update" });
  // 重启确认：手机端要显式同意，这里代替用户点“确认”。
  const confirm = await phone.take("ui-confirm", () => true).catch(async () => {
    await sleep(3000);
    return phone.take("ui-confirm", () => true);
  });
  phone.send({ type: "ui-confirm-answer", id: confirm.id, sessionFile: confirm.sessionFile, value: true });
  await waitFor(() => output.match(/Update cancelled/), "update rejected", 15000);

  // 旧 worker 仍在服务：进程还活着，而且还能再答一轮（这次提示只送达一次）。
  assert.doesNotThrow(() => process.kill(Number(worker), 0), "the old worker keeps serving");
  await sleep(1500); // 取消通知本身也会发起一轮，等它结束再取基线
  const baseline = calls.length;
  phone.send({ type: "prompt", text: "still there?" });
  await waitFor(() => calls.length === baseline + 1, "one request for one prompt", 200);
  await sleep(600);
  assert.equal(calls.length, baseline + 1, "one prompt, one model request after a cancelled update");

  // 再崩一次：工作区是坏的，只能从快照起来。
  const back = once(phone.ws, "close");
  process.kill(Number(worker), "SIGKILL");
  await back;
  await waitFor(() => output.match(/Recovered worker \d+ from snapshot/), "recovered from snapshot", 8000);

  const again = await connect();
  again.send({ type: "open", cwd: job, sessionFile: file, requestId: "reopen" });
  const reopened = await again.take("hello", (frame) => frame.requestId === "reopen");
  assert.equal(reopened.state.sessionFile, file, "the session survives the crash");
  const settled = calls.length;
  await sleep(800);
  assert.equal(calls.length, settled, "recovery does not replay the interrupted prompt");
  again.send({ type: "prompt", text: "after recovery" });
  await again.take("event", (frame) => frame.event.type === "agent_settled");
  assert.equal(calls.length, settled + 1, "the recovered session still answers once per prompt");
  console.log("PASS update rollback keeps the old worker, a later crash recovers from snapshot, no replay");
  again.ws.close();
} finally {
  responder.close();
  if (svc.exitCode === null && !svc.signalCode) {
    svc.kill("SIGKILL");
    await once(svc, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}