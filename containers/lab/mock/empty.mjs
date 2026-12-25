// Scripted mock provider that finishes normally with an empty answer; the trial must record 空答, not a delivery.
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]);
fs.writeFileSync("/tmp/lab-requests.jsonl", "");
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync("/tmp/lab-requests.jsonl", raw + "\n");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const base = { id: "mock", object: "chat.completion.chunk", created: 1, model: "Muse-Glimmer-1.5-30B" };
  const send = (delta, finish = null, extra = {}) => res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }], ...extra }) + "\n\n");
  send({ role: "assistant", content: "" });
  send({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 0, total_tokens: 10 } });
  res.end("data: [DONE]\n\n");
}).listen(port, "127.0.0.1");
