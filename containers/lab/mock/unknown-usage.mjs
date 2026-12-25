// Scripted mock provider whose successful response omits token usage: the next provider request must be stopped.
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]);
fs.writeFileSync("/tmp/lab-requests.jsonl", "");
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync("/tmp/lab-requests.jsonl", raw + "\n");
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const hasTool = Array.isArray(body.messages) && body.messages.some((m) => m && m.role === "tool");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "mock", object: "chat.completion.chunk", created: 1, model: "Muse-Glimmer-1.5-30B" };
  const send = (delta, finish = null) => res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n");
  if (!hasTool) {
    send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "call_read_1", type: "function", function: { name: "read", arguments: "" } }] });
    send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify({ path: "/workspace/src/exercise/bookmarks/data.js" }) } }] });
    send({}, "tool_calls");
  } else {
    send({ role: "assistant", content: "不应到达下一次请求。" });
    send({}, "stop");
  }
  res.end("data: [DONE]\n\n");
}).listen(port, "127.0.0.1");
