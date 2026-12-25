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
let release, releaseSecond;
const gate = new Promise((resolve) => { release = resolve; });
const secondGate = new Promise((resolve) => { releaseSecond = resolve; });
function reply(res, request) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: { role: "assistant", content: `handled ${calls.length}` }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  if (calls.length === 1) { await gate; if (!res.destroyed) reply(res, request); return; }
  if (calls.length === 3) { await secondGate; if (!res.destroyed) res.end(); return; }
  reply(res, request);
});
responder.listen(0, "127.0.0.1");
await once(responder, "listening");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { mock: {
  api: "openai-completions", baseUrl: `http://127.0.0.1:${responder.address().port}/v1`, apiKey: "mock",
  models: [{ id: "work", name: "work", reasoning: true, input: ["text", "image"] }] } } }));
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

  const imageData = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKElEQVR4nO3NsQ0AAAzCMP5/un0CNkuZ41wybXsHAAAAAAAAAAAAxR4yw/wuPL6QkAAAAABJRU5ErkJggg==";
  const queued = { ...submit("b", "queued one", "followUp"), files: [
    { name: "old.png", mime: "image/png", isImage: true, data: imageData },
    { name: "old.txt", mime: "text/plain", isImage: false, data: Buffer.from("old attachment").toString("base64") },
  ] };
  phone.send(queued);
  await receipt(queued);
  const drop = submit("c", "queued to delete", "steer");
  phone.send(drop);
  await receipt(drop);
  let oldImagePath;
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    const files = snapshot.queue?.followUpItems?.[0]?.files ?? [];
    if (snapshot.queue?.followUpItems?.length === 1 && snapshot.queue?.steeringItems?.length === 1 && files.length === 2) {
      oldImagePath = files.find((file) => file.name === "old.png")?.path;
      break;
    }
    await sleep(50);
  }
  assert.ok(oldImagePath, "the queued message keeps its initial attachments");

  // While the AI is running, immediate send is refused but edit/delete are allowed.
  phone.send({ type: "queue-send", sessionFile: file });
  const busy = await phone.take("error", (frame) => String(frame.message).includes("AI 正在运行"));
  assert.match(busy.message, /AI 正在运行/);
  assert.equal(calls.length, 1);
  phone.send({ type: "queue-edit", sessionFile: file, id: queued.messageId, text: "edited while running",
    keep: [oldImagePath], files: [{ name: "new.txt", mime: "text/plain", isImage: false, data: Buffer.from("new attachment").toString("base64") }] });
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    const files = snapshot.queue?.followUpItems?.[0]?.files ?? [];
    if (snapshot.queue?.followUpItems?.[0]?.text === "edited while running" && files.map((file) => file.name).join(",") === "old.png,new.txt") break;
    await sleep(50);
  }
  assert.ok(fs.existsSync(path.join(job, "uploads", "new.txt")), "the new attachment was saved");
  phone.send({ type: "queue-delete", sessionFile: file, id: drop.messageId });
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if ((snapshot.queue?.steeringItems?.length ?? 0) === 0) break;
    await sleep(50);
  }
  phone.send({ type: "hello" });
  const during = await phone.take("hello");
  assert.equal(during.queue.followUpItems.length, 1, "the edited follow-up stays");
  assert.equal(during.queue.followUpItems[0].text, "edited while running", "editing works while streaming");
  assert.deepEqual(during.queue.followUpItems[0].files.map((file) => file.name), ["old.png", "new.txt"], "attachments can be kept, removed and added");
  assert.equal(during.queue.steeringItems.length, 0, "deleting steering works while streaming");
  assert.equal(calls.length, 1, "editing/deleting while running does not send early");

  // Finish the running turn normally: Pi's in-memory queue must contain the edited text, not the old copy.
  release();
  for (let i = 0; i < 400 && calls.length < 2; i++) await sleep(50);
  assert.equal(calls.length, 2, "the queued follow-up auto-continues once the turn finishes");
  const delivered = JSON.stringify(calls[1].messages);
  assert.match(delivered, /edited while running/, "the next model request sees the edited queue text");
  assert.match(delivered, /uploads\/new\.txt/, "the added attachment note reaches the model");
  assert.match(delivered, /image_url/, "the kept image still reaches the model");
  assert.doesNotMatch(delivered, /old\.txt/, "the removed text attachment is gone");
  assert.doesNotMatch(delivered, /queued to delete/, "deleted steering is not delivered");
  await phone.take("event", (frame) => frame.event.type === "agent_settled");
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if ((snapshot.queue?.followUpItems?.length ?? 0) === 0) break;
    await sleep(50);
  }
  phone.send({ type: "hello" });
  const after = await phone.take("hello");
  assert.equal(after.queue.followUpItems.length, 0, "the delivered item leaves the queue");
  const userTexts = after.history.filter((item) => item.kind === "user").map((item) => item.text);
  assert.equal(userTexts.filter((text) => text.startsWith("edited while running")).length, 1, "no duplicate delivery");
  assert.equal(userTexts.filter((text) => text === "queued to delete").length, 0);

  // Aborted turn parks the queue; single send works only once idle.
  const second = submit("d", "second running task");
  phone.send(second);
  await receipt(second);
  for (let i = 0; i < 200 && calls.length < 3; i++) await sleep(50);
  assert.equal(calls.length, 3, "second running task reached the model");
  const parked = submit("e", "queued before abort", "followUp");
  phone.send(parked);
  await receipt(parked);
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if (snapshot.queue?.followUpItems?.length === 1) break;
    await sleep(50);
  }
  phone.send({ type: "queue-send", sessionFile: file });
  assert.match((await phone.take("error", (frame) => String(frame.message).includes("AI 正在运行"))).message, /AI 正在运行/);
  phone.send({ type: "abort" });
  releaseSecond();
  await phone.take("event", (frame) => frame.event.type === "agent_settled");
  phone.send({ type: "hello" });
  const held = await phone.take("hello");
  assert.equal(held.queue.followUpItems.length, 1, "an aborted turn holds the queue");
  assert.equal(calls.length, 3, "nothing was sent on its own");

  phone.send({ type: "queue-send", sessionFile: file });
  for (let i = 0; i < 400 && calls.length < 4; i++) await sleep(50);
  assert.equal(calls.length, 4, "the held head is sent once idle");
  assert.match(JSON.stringify(calls[3].messages), /queued before abort/);
  await phone.take("event", (frame) => frame.event.type === "agent_settled");
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if ((snapshot.queue?.followUpItems?.length ?? 0) === 0) break;
    await sleep(50);
  }

  // Nothing left: a second click is answered instead of silently doing nothing.
  phone.send({ type: "queue-send", sessionFile: file });
  const empty = await phone.take("error", (frame) => String(frame.message).includes("没有可发送的排队消息"));
  assert.match(empty.message, /没有可发送/);
  assert.equal(calls.length, 4, "an empty queue sends nothing");

  console.log("PASS queue-send: edits/deletes work while streaming, send waits for idle, held head sends once");
} finally {
  responder.close();
  if (server.child.exitCode === null && !server.child.signalCode) {
    server.child.kill("SIGKILL");
    await once(server.child, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
