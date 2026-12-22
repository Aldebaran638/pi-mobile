// Loopback model gateway inside a trial container. Every provider HTTP request (including retries
// and compaction summaries) passes through here: it enforces the request and token budgets, stops
// new requests when usage is unknown, and records what it saw. Real runs forward through the
// container's egress gateway; mock runs forward to the scripted provider on loopback.
import http from "node:http";
import fs from "node:fs";

const port = Number(process.argv[2]);
const targetOrigin = process.argv[3];
const maxRequests = Number(process.argv[4]);
const maxTokens = Number(process.argv[5]);
const viaGateway = process.argv[6] === "1";
const eventsFile = "/tmp/lab-provider-events.jsonl";
fs.writeFileSync(eventsFile, "");

let attempts = 0;
let forwarded = 0;
let blocked = 0;
let totalTokens = 0;
let usageUnknown = false;

function log(event) {
  fs.appendFileSync(eventsFile, JSON.stringify({ at: Date.now(), ...event }) + "\n");
}

function reject(res, status, reason) {
  blocked++;
  log({ type: "blocked", reason });
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: { message: `lab_${reason.replace(/-/g, "_")}`, type: "lab_budget" } }));
}

const server = http.createServer(async (req, res) => {
  attempts++;
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (attempts > maxRequests) return reject(res, 429, "request-limit");
  if (usageUnknown) return reject(res, 429, "usage-unknown");
  if (totalTokens >= maxTokens) return reject(res, 429, "token-limit");
  forwarded++;
  const target = new URL(targetOrigin);
  const options = viaGateway
    ? { host: "gw", port: 3128, path: targetOrigin + req.url, method: req.method, headers: { ...req.headers, host: target.host } }
    : { host: target.hostname, port: Number(target.port), path: req.url, method: req.method, headers: req.headers };
  let respondedUsage = 0;
  let sawUsage = false;
  let responseStatus = 502;
  const upstream = http.request(options, (upRes) => {
    responseStatus = upRes.statusCode ?? 502;
    res.writeHead(upRes.statusCode ?? 502, upRes.headers);
    let text = "";
    upRes.on("data", (chunk) => {
      res.write(chunk);
      text += chunk.toString("utf8");
      if (text.length > 4_000_000) text = text.slice(-4_000_000);
    });
    upRes.on("end", () => {
      res.end();
      if (responseStatus < 400) {
        for (const line of text.split("\n")) {
          const match = line.match(/^data:\s*(\{.*\})\s*$/);
          if (!match) continue;
          try {
            const body = JSON.parse(match[1]);
            const usage = body.usage;
            if (usage && typeof usage === "object") {
              const total = Number(usage.total_tokens ?? (Number(usage.prompt_tokens ?? 0) + Number(usage.completion_tokens ?? 0)));
              if (Number.isFinite(total) && total >= 0) { respondedUsage = total; sawUsage = true; }
            }
          } catch { /* Non-JSON line. */ }
        }
        if (sawUsage) {
          totalTokens += respondedUsage;
          log({ type: "response", status: responseStatus, usageKnown: true, usage: respondedUsage, totalTokens });
        } else {
          usageUnknown = true;
          log({ type: "response", status: responseStatus, usageKnown: false, totalTokens });
        }
      } else {
        log({ type: "response", status: responseStatus, usageKnown: false, failed: true, totalTokens });
      }
    });
  });
  log({ type: "forward", attempt: attempts, forwarded });
  upstream.on("error", (error) => {
    log({ type: "error", message: error.message });
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: `lab_upstream_error: ${error.message}` } }));
  });
  upstream.end(raw);
});

server.listen(port, "127.0.0.1");
log({ type: "ready", port, maxRequests, maxTokens, viaGateway });
