// Scripted mock provider that asks the human for help through lab_ask_help: the trial must stop
// and be recorded as not independently completed, with no automatic answer.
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
  const send = (delta, finish = null) => res.write("data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n");
  send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "h1", type: "function", function: { name: "lab_ask_help", arguments: "" } }] });
  send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify({ question: "请帮我决定布局。" }) } }] });
  send({}, "tool_calls", { usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } });
  res.end("data: [DONE]\n\n");
}).listen(port, "127.0.0.1");
