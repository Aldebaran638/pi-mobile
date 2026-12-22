// Scripted mock provider that accepts the request and never responds, to exercise the independent clock limit.
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]);
fs.writeFileSync("/tmp/lab-requests.jsonl", "");
http.createServer(async (req, res) => {
  for await (const chunk of req) { /* consume */ }
  if (req.method === "POST") fs.appendFileSync("/tmp/lab-requests.jsonl", "{}\n");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(": waiting\n\n");
  setInterval(() => { try { res.write(": still waiting\n\n"); } catch { /* closed */ } }, 5000).unref();
}).listen(port, "127.0.0.1");
