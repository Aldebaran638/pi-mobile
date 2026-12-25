// Scripted mock provider that waits before answering the first request so a stop request can arrive
// while the call is in flight. Usage is reported so normal completion is possible when not stopped.
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]);
fs.writeFileSync("/tmp/lab-requests.jsonl", "");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync("/tmp/lab-requests.jsonl", raw + "\n");
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const hasTool = Array.isArray(body.messages) && body.messages.some((m) => m && m.role === "tool");
  if (!hasTool) await sleep(1800);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "mock", object: "chat.completion.chunk", created: 1, model: "Muse-Glimmer-1.5-30B" };
  const send = (delta, finish = null, extra = {}) => { try { res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }], ...extra }) + "\n\n"); } catch { /* Closed after stop. */ } };
  if (!hasTool) {
    send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "call_read_1", type: "function", function: { name: "read", arguments: "" } }] });
    send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify({ path: "/workspace/src/exercise/bookmarks/data.js" }) } }] });
    send({}, "tool_calls", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  } else {
    send({ role: "assistant", content: "已读取初始数据，任务完成。" });
    send({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  }
  try { res.end("data: [DONE]\n\n"); } catch { /* Closed after stop. */ }
}).listen(port, "127.0.0.1");
