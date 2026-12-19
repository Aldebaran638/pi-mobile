// Real crash with queued input: the restarted server resumes only what is provably undelivered.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-autoqueue-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const job = path.join(scratch, "job");
for (const dir of [home, agent, job]) fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(path.join(scratch, ".pi"));
fs.writeFileSync(path.join(scratch, ".pi", "settings.json"), JSON.stringify({ mobile: { autoResumeQueue: true } }));

const calls = [];
let release;
const gate = new Promise((resolve) => { release = resolve; });
const responder = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  calls.push(request);
  const text = JSON.stringify(request.messages ?? []);
  if (calls.length === 6) return;
  if (calls.length === 1) { await gate; return; } // first turn is held open until the crash
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: { role: "assistant", content: `handled ${calls.length}` }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", created: 1, model: request.model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
  res.end("data: [DONE]\n\n");
  if (text.includes("queued one")) release();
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
    env: { HOME: home, PATH: process.env.PATH, PI_STABLE: path.dirname(workspace),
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
  phone.send({ type: "permission-mode", mode: "allow" });
  const submit = (id, text, queue, files) => ({ type: "prompt", sessionFile: start.state.sessionFile, messageId: id.repeat(32), text, queue, files });
  const first = submit("a", "long running task");
  const receipt = (client, input) => client.take("prompt-receipt", frame => frame.messageId === input.messageId && frame.status === "saved");
  phone.send(first);
  phone.send(first);
  await receipt(phone, first);
  await phone.take("event", (frame) => frame.event.type === "agent_start");
  const one = submit("b", "queued one", "followUp");
  const two = submit("c", "queued two", "followUp");
  phone.send(one);
  phone.send(one);
  phone.send(two);
  await receipt(phone, one);
  for (let i = 0; i < 200; i++) {
    phone.send({ type: "hello" });
    const snapshot = await phone.take("hello");
    if (snapshot.queue?.followUpItems?.length === 2 && snapshot.state.sessionFile) break;
    await sleep(50);
  }
  phone.send({ type: "hello" });
  const opened = await phone.take("hello");
  const file = opened.state.sessionFile;
  assert.ok(file, "session must be persisted before the crash");
  assert.equal(opened.queue.followUpItems.length, 2, "both queued messages are saved");

  // A real crash: no handoff, no stop, no chance to tell the client anything.
  server.child.kill("SIGKILL");
  await once(server.child, "exit");
  phone.ws.terminate();
  server = launch();
  await ready(server);

  const recovered = await connect();
  recovered.send({ type: "open", cwd: job, sessionFile: file, requestId: "recover" });
  await recovered.take("hello", (frame) => frame.requestId === "recover");
  const notice = await recovered.take("ui-notify", (frame) => String(frame.message).includes("已自动接续"));
  assert.match(notice.message, /2 条/);
  for (let i = 0; i < 400 && calls.length < 3; i++) await sleep(50);
  assert.equal(calls.length, 3, "the resumed messages reach the model exactly once");
  const delivered = JSON.stringify(calls.slice(1).map((call) => call.messages));
  assert.match(delivered, /queued one/);
  assert.match(delivered, /queued two/);
  const history = (await (async () => {
    recovered.send({ type: "hello" });
    return recovered.take("hello");
  })()).history;
  const userTexts = history.filter((item) => item.kind === "user").map((item) => item.text);
  assert.equal(userTexts.filter((text) => text === "queued one").length, 1, "no duplicate delivery");
  assert.equal(userTexts.filter((text) => text === "queued two").length, 1);
  assert.equal(calls.length, 3);

  // Second crash in the same run: nothing is queued any more, so nothing may be replayed.
  recovered.ws.terminate();
  server.child.kill("SIGKILL");
  await once(server.child, "exit");
  server = launch();
  await ready(server);
  const again = await connect();
  again.send({ type: "open", cwd: job, sessionFile: file, requestId: "again" });
  await again.take("hello", (frame) => frame.requestId === "again");
  await sleep(800);
  assert.equal(calls.length, 3, "a second crash replays nothing");
  again.send({ type: "hello" });
  const after = await again.take("hello");
  const texts = after.history.filter((item) => item.kind === "user").map((item) => item.text);
  assert.equal(texts.filter((text) => text === "queued one").length, 1);
  assert.equal(texts.filter((text) => text === "queued two").length, 1);
  for (const input of [first, one, two]) {
    again.send({ type: "prompt-status", sessionFile: file, messageId: input.messageId });
    await receipt(again, input);
    again.send(input);
    await receipt(again, input);
  }
  const attachment = [{ name: "note.txt", data: "YQ==", mime: "text/plain", isImage: false }];
  for (const id of ["d", "e"]) {
    const input = submit(id, "same", undefined, attachment);
    again.send(input);
    again.send(input);
    await receipt(again, input);
    await again.take("event", frame => frame.event.type === "agent_settled");
  }
  assert.equal(fs.readdirSync(path.join(job, "uploads")).length, 2);
  assert.equal(calls.length, 5);
  const bad = submit("f", "attachment failure", undefined, [{...attachment[0],name:"x".repeat(300)}]);
  again.send(bad);
  await again.take("error", frame => frame.message.includes("上传保存失败"));
  again.send({type:"prompt-status",sessionFile:file,messageId:bad.messageId});
  assert.equal((await again.take("prompt-receipt", frame => frame.messageId === bad.messageId)).status,"missing");
  assert.equal(calls.length,5);
  again.send({ ...first, sessionFile: file + ".wrong" });
  await again.take("error", frame => frame.message.includes("不匹配"));
  // Force a write failure in this temporary HOME only. An in-memory queue is not a receipt.
  const queues = path.join(home, ".pi-mobile", "queues");
  fs.renameSync(queues, `${queues}-old`);
  fs.writeFileSync(queues, "not a directory");
  const pending = submit("1", "hold again");
  again.send(pending);
  await receipt(again, pending);
  const steer = submit("2", "steer once", "steer");
  again.send(steer);
  assert.equal((await again.take("prompt-receipt", frame => frame.messageId === steer.messageId)).status,"unknown");
  again.send(steer);
  assert.equal((await again.take("prompt-receipt", frame => frame.messageId === steer.messageId)).status,"unknown");
  again.send({type:"hello"});
  assert.equal((await again.take("hello")).queue.steeringItems.length,1);
  again.ws.terminate();
  console.log("PASS mixed chain: offline queue, crash, auto-resume, second crash without duplicates");
} finally {
  responder.close();
  if (server.child.exitCode === null && !server.child.signalCode) {
    server.child.kill("SIGKILL");
    await once(server.child, "exit");
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
