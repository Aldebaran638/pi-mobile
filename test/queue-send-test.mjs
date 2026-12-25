// Sending the head of a held queue: only while the AI is idle, exactly once, and never while streaming.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-queuesend-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const job = path.join(scratch, "job");
for (const dir of [home, agent, job]) fs.mkdirSync(dir, { recursive: true });

const calls = [];
let release;
const gate = new Promise((resolve) => { release = resolve; });
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  if (calls.length === 1) { await gate; if (!res.destroyed) res.end(); return; }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: { role: "assistant", content: `handled ${calls.length}` }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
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

function launch() {
  const child = spawn("bash", ["run.sh"], {
    cwd: workspace,
    env: { HOME: home, PATH: process.env.PATH,
      PI_MOBILE_WORKSPACE: scratch, PI_CODING_AGENT_DIR: agent,
      PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_PORT: String(port), PI_OFFLINE: "1" },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
  return { child, output: () => output };
}

async function ready(server) {
  for (let i = 0; i < 600; i++) {
    if (server.output().includes(`local:    http://127.0.0.1:${port}/`)) return;
    if (server.child.exitCode !== null) break;
    await sleep(50);
  }
  throw new Error(`server did not start\n${server.output().slice(-800)}`);
}

const token = () => fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token()}`);
  await once(ws, "open");
  const frames = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw)));
  const take = async (type, match = () => true) => {
    for (let i = 0; i < 400; i++) {
      const index = frames.findIndex((frame) => frame.type === type && match(frame));
      if (index >= 0) return frames.splice(index, 1)[0];
      await sleep(25);
    }
    throw new Error(`timeout ${type}`);
  };
  await take("hello");
  return { ws, take, send: (message) => ws.send(JSON.stringify(message)) };
}

let server = launch();
try {
  await ready(server);
  const phone = await connect();
  phone.send({ type: "new-session", cwd: job, requestId: "start" });
  const start = await phone.take("hello", (frame) => frame.requestId === "start");
  const file = start.state.sessionFile;
  phone.send({ type: "permission-mode", mode: "allow" });

  const submit = (id, text, queue) => ({ type: "prompt", sessionFile: file, messageId: id.repeat(32), text, queue });
  const receipt = (input) => phone.take("prompt-receipt", (frame) => frame.messageId === input.messageId && frame.status === "saved");
  const first = submit("a", "long running task");
  phone.send(first);
  await receipt(first);
  await phone.take("event", (frame) => frame.event.type === "agent_start");

  const queued = submit("b", "queued one", "followUp");
  phone.send(queued);
  await receipt(queued);
  const drop = submit("c", "queued to delete", "followUp");
  phone.send(drop);
  await receipt(drop);
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if (snapshot.queue?.followUpItems?.length === 2) break;
    await sleep(50);
  }

  // While the AI is running the request is refused and the queue keeps its item.
  phone.send({ type: "queue-send", sessionFile: file });
  const busy = await phone.take("error", (frame) => String(frame.message).includes("AI 正在运行"));
  assert.match(busy.message, /AI 正在运行/);
  assert.equal(calls.length, 1);
  phone.send({ type: "hello" });
  assert.equal((await phone.take("hello")).queue.followUpItems.length, 2, "a refused send leaves the queue untouched");
  phone.send({ type: "queue-edit", sessionFile: file, id: queued.messageId, text: "too early" });
  assert.match((await phone.take("error", (frame) => String(frame.message).includes("AI 正在运行"))).message, /AI 正在运行/);

  // Stop the running turn: the queue becomes held instead of auto-continuing.
  phone.send({ type: "abort" });
  release();
  await phone.take("event", (frame) => frame.event.type === "agent_settled");
  phone.send({ type: "hello" });
  const held = await phone.take("hello");
  assert.equal(held.queue.followUpItems.length, 2, "an aborted turn holds the queue");
  assert.equal(calls.length, 1, "nothing was sent on its own");

  // While idle, edit the head and delete the other item through the queue actions.
  phone.send({ type: "queue-edit", sessionFile: file, id: queued.messageId, text: "queued edited" });
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if (snapshot.queue?.followUpItems?.some((item) => item.text === "queued edited")) break;
    await sleep(50);
  }
  phone.send({ type: "queue-delete", sessionFile: file, id: drop.messageId });
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if ((snapshot.queue?.followUpItems?.length ?? 0) === 1) break;
    await sleep(50);
  }
  phone.send({ type: "hello" });
  const edited = await phone.take("hello");
  assert.equal(edited.queue.followUpItems.length, 1, "the deleted item is gone");
  assert.equal(edited.queue.followUpItems[0].text, "queued edited", "the edited text is saved");

  // Now that the AI is idle, the head goes out as an ordinary user turn.
  phone.send({ type: "queue-send", sessionFile: file });
  for (let i = 0; i < 400 && calls.length < 2; i++) await sleep(50);
  assert.equal(calls.length, 2, "the queued message reached the model once");
  assert.match(JSON.stringify(calls[1].messages), /queued edited/);
  await phone.take("event", (frame) => frame.event.type === "agent_settled");
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if ((snapshot.queue?.followUpItems?.length ?? 0) === 0) break;
    await sleep(50);
  }
  phone.send({ type: "hello" });
  const after = await phone.take("hello");
  assert.equal(after.queue.followUpItems.length, 0, "the sent item leaves the queue");
  const userTexts = after.history.filter((item) => item.kind === "user").map((item) => item.text);
  assert.equal(userTexts.filter((text) => text === "queued edited").length, 1, "no duplicate delivery");

  // Nothing left: a second click is answered instead of silently doing nothing.
  phone.send({ type: "queue-send", sessionFile: file });
  const empty = await phone.take("error", (frame) => String(frame.message).includes("没有可发送的排队消息"));
  assert.match(empty.message, /没有可发送/);
  assert.equal(calls.length, 2, "an empty queue sends nothing");

  console.log("PASS queue-send: refused while running, sends the held head once when idle");
} finally {
  responder.close();
  if (server.child.exitCode === null && !server.child.signalCode) {
    server.child.kill("SIGKILL");
    await once(server.child, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
