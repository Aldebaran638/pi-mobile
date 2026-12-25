// Scripted mock provider for the rework rehearsal: broken draft -> failed check -> build ->
// screenshot -> view image -> repair -> passing check -> final answer. One trial, no human help.
import http from "node:http";
import fs from "node:fs";

const port = Number(process.argv[2]);
const out = "/tmp/lab-requests.jsonl";
fs.writeFileSync(out, "");
const original = [
  "export const bookmarks = [",
  '  { id: "color", title: "色彩手册", category: "设计" },',
  '  { id: "fonts", title: "字体地图", category: "设计" },',
  '  { id: "react", title: "React 手册", category: "开发" },',
  '  { id: "debug", title: "调试指南", category: "开发" },',
  "];",
  "",
].join("\n");
const broken = 'export const bookmarks = [{ id: "broken", title: "坏标题", category: "设计" }];\n';

http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync(out, raw + "\n");
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const toolMessages = messages.filter((m) => m && m.role === "tool");
  const n = toolMessages.length;
  const lastText = JSON.stringify(toolMessages.at(-1)?.content ?? "");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "mock", object: "chat.completion.chunk", created: 1, model: "Muse-Glimmer-1.5-30B" };
  const send = (delta, finish = null, extra = {}) => res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }], ...extra }) + "\n\n");
  const tool = (id, name, args, text = null) => {
    send({ role: "assistant", content: text, tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: "" } }] });
    send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] });
    send({}, "tool_calls", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  };
  if (n === 0) tool("w1", "write", { path: "/workspace/src/exercise/bookmarks/data.js", content: broken }, "初稿先写好了。");
  else if (n === 1) tool("c1", "lab_check", {});
  else if (n === 2) tool("b1", "lab_build", {});
  else if (n === 3) tool("s1", "lab_screenshot", { width: 390, height: 820, name: "draft" });
  else if (n === 4) {
    const found = lastText.match(/\/workspace\/\.lab\/screenshots\/[a-zA-Z0-9._-]+\.png/);
    tool("r1", "lab_read_image", { path: found ? found[0] : "/workspace/.lab/screenshots/draft.png" });
  } else if (n === 5) tool("w2", "write", { path: "/workspace/src/exercise/bookmarks/data.js", content: original }, "看到截图和失败的检查了，我来修。");
  else if (n === 6) tool("c2", "lab_check", {});
  else {
    send({ role: "assistant", content: "已修复并重新通过检查，交付完成。" });
    send({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  }
  res.end("data: [DONE]\n\n");
}).listen(port, "127.0.0.1");
