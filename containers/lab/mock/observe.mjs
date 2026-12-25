// Scripted mock provider generating offline-analysis samples in one trial: three identical reads,
// a repeating two-tool cycle (write same content/read), then a write that changes the next read's result.
import http from "node:http";
import fs from "node:fs";

const port = Number(process.argv[2]);
fs.writeFileSync("/tmp/lab-requests.jsonl", "");
const original = [
  "export const bookmarks = [",
  '  { id: "color", title: "色彩手册", category: "设计" },',
  '  { id: "fonts", title: "字体地图", category: "设计" },',
  '  { id: "react", title: "React 手册", category: "开发" },',
  '  { id: "debug", title: "调试指南", category: "开发" },',
  "];",
  "",
].join("\n");
const changed = original + "// changed by observe sample\n";
const dataPath = "/workspace/src/exercise/bookmarks/data.js";

http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync("/tmp/lab-requests.jsonl", raw + "\n");
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const n = messages.filter((m) => m && m.role === "tool").length;
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "mock", object: "chat.completion.chunk", created: 1, model: "Muse-Glimmer-1.5-30B" };
  const send = (delta, finish = null, extra = {}) => res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }], ...extra }) + "\n\n");
  const tool = (id, name, args) => {
    send({ role: "assistant", content: null, tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: "" } }] });
    send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] });
    send({}, "tool_calls", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  };
  if (n <= 2) tool(`r${n}`, "read", { path: dataPath });
  else if (n === 3) tool("w1", "write", { path: dataPath, content: original });
  else if (n === 4) tool("r3", "read", { path: dataPath });
  else if (n === 5) tool("w2", "write", { path: dataPath, content: original });
  else if (n === 6) tool("r4", "read", { path: dataPath });
  else if (n === 7) tool("w3", "write", { path: dataPath, content: changed });
  else if (n === 8) tool("r5", "read", { path: dataPath });
  else {
    send({ role: "assistant", content: "观察样本完成。" });
    send({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  }
  res.end("data: [DONE]\n\n");
}).listen(port, "127.0.0.1");
