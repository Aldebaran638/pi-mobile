// Scripted mock provider that always returns 503 so Pi retries; the proxy's request limit must stop the retries.
import http from "node:http";
import fs from "node:fs";
const port = Number(process.argv[2]);
fs.writeFileSync("/tmp/lab-requests.jsonl", "");
http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST") fs.appendFileSync("/tmp/lab-requests.jsonl", raw + "\n");
  res.writeHead(503, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: { message: "temporary upstream failure" } }));
}).listen(port, "127.0.0.1");
