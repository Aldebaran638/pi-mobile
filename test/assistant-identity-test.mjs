// Real host worker + fake OpenAI-compatible stream: live message_end carries stable historyId and raw usage; history matches.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

const workspace = path.resolve(import.meta.dirname, "..");
const reservation = net.createServer();
await new Promise((resolve, reject) => reservation.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const root = await mkdtemp(path.join(os.tmpdir(), "pi-bill-identity-"));
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const cwd = path.join(root, "work");
const token = "isolated-identity-fixture";
for (const dir of [home, agent, cwd, path.join(home, ".pi-mobile")]) await mkdir(dir, { recursive: true });
await writeFile(path.join(home, ".pi-mobile/token"), token);
let modelRequests = 0;
const model = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  modelRequests++;
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const emit = (delta, finish, extra = {}) => res.write(`data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", created: 1, model: "work", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`);
  emit({ role: "assistant", content: "answer" }, null);
  emit({}, "stop", { usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150, prompt_tokens_details: { cached_tokens: 40 } } });
  res.end("data: [DONE]\n\n");
});
await new Promise(resolve => model.listen(0, "127.0.0.1", resolve));
await writeFile(path.join(agent, "models.json"), JSON.stringify({ providers: { mock: { api: "openai-completions", baseUrl: `http://127.0.0.1:${model.address().port}/v1`, apiKey: "mock", models: [{ id: "work", name: "work", input: ["text"], contextWindow: 65536, maxTokens: 4096 }] } } }));
await writeFile(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "work" }));
const child = spawn(process.execPath, [path.join(workspace, "server/server.mts")], {
  env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_WORKSPACE: workspace, PI_MOBILE_WEB: "react", PI_OFFLINE: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { log += String(chunk); });
let ws;
try {
  let ready = false;
  for (let i = 0; i < 300 && !ready; i++) {
    const response = await fetch(`${origin}/api/state`).catch(() => undefined);
    ready = response?.status === 401 || response?.status === 200;
    if (!ready) await sleep(150);
  }
  assert.ok(ready, `worker did not start: ${log.slice(-400)}`);
  const frames = [];
  ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
  ws.on("message", data => frames.push(JSON.parse(String(data))));
  const wait = async fn => { for (let i = 0; i < 800; i++) { const value = fn(); if (value) return value; await sleep(30); } throw new Error(`timeout\n${log.slice(-400)}`); };
  await wait(() => frames.find(frame => frame.type === "hello"));
  ws.send(JSON.stringify({ type: "new-session", cwd, requestId: "new" }));
  const hello = await wait(() => frames.find(frame => frame.type === "hello" && frame.requestId === "new"));
  const file = hello.state.sessionFile;
  frames.length = 0;
  await fetch(`${origin}/api/state`, { headers: { Authorization: `Bearer ${token}` } });
  // Permission mode is not needed for a plain text answer; send prompt over the same session WS.
  ws.send(JSON.stringify({ type: "prompt", text: "bill please" }));
  const event = await wait(() => frames.find(frame => frame.type === "event" && frame.event.type === "message_end" && frame.event.message?.role === "assistant" && frame.event.message?.usage));
  assert.equal(typeof event.event.historyId, "string", "live message_end has stable historyId");
  assert.ok(event.event.historyId.length > 0);
  assert.equal(event.event.message.model, "work");
  assert.equal(event.event.message.provider, "mock");
  assert.equal(event.event.message.stopReason, "stop");
  assert.equal(typeof event.event.message.usage.cost.total, "number");
  await wait(() => frames.find(frame => frame.type === "event" && frame.event.type === "agent_settled"));
  assert.ok(frames.indexOf(event) < frames.findIndex(frame => frame.type === "event" && frame.event.type === "agent_settled"), "message_end must be broadcast before agent_settled");
  const response = await fetch(`${origin}/api/history?sessionFile=${encodeURIComponent(file)}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
  const page = await response.json();
  const historyAssistant = page.history.find(item => item.kind === "assistant");
  assert.ok(historyAssistant, "persisted assistant item exists");
  assert.equal(historyAssistant.historyId, event.event.historyId, "live and history identity match");
  assert.deepEqual(historyAssistant.usage, event.event.message.usage, "raw usage preserved identically");
  assert.equal(historyAssistant.model, "work");
  assert.equal(historyAssistant.provider, "mock");
  assert.equal(historyAssistant.stopReason, "stop");
  assert.equal(modelRequests, 1, "reading history does not call model again");
  console.log("PASS assistant identity: live historyId, raw usage/model/provider, matching persisted history");
} finally {
  ws?.close();
  child.kill("SIGTERM");
  await Promise.race([new Promise(resolve => child.once("exit", resolve)), sleep(3000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
  model.closeAllConnections?.();
  model.close();
  await rm(root, { recursive: true, force: true });
}
process.exit(0);
