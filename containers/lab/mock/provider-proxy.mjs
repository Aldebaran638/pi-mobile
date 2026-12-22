// Loopback model gateway inside a trial container. Every provider HTTP request (including retries
// and compaction summaries) passes through here: it enforces request/token budgets, stops new
// requests when usage is unknown, records budget events, and persists one container-side segmented
// trace of provider and agent events with a single global sequence. Real runs forward through the
// container's egress gateway; mock runs forward to the scripted provider on loopback.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const port = Number(process.argv[2]);
const targetOrigin = process.argv[3];
const maxRequests = Number(process.argv[4]);
const maxTokens = Number(process.argv[5]);
const viaGateway = process.argv[6] === "1";
const rawSegmentBytes = Number(process.argv[7]);
const maxSegmentBytes = Number.isFinite(rawSegmentBytes) && rawSegmentBytes >= 256 ? Math.floor(rawSegmentBytes) : 65536;
const rawMaxTraceBytes = Number(process.argv[8]);
const maxTraceBytes = Number.isFinite(rawMaxTraceBytes) && rawMaxTraceBytes >= 512 ? Math.floor(rawMaxTraceBytes) : 2_000_000;
const eventsFile = "/tmp/lab-provider-events.jsonl";
fs.writeFileSync(eventsFile, "");

let meta = {};
try { meta = JSON.parse(fs.readFileSync("/tmp/lab-meta.json", "utf8")); } catch { /* Metadata is optional for ad hoc probes. */ }

const traceDir = "/tmp/lab-trace";
fs.mkdirSync(traceDir, { recursive: true });
for (const name of fs.readdirSync(traceDir)) if (/^segment-\d+\.jsonl$/.test(name)) fs.rmSync(path.join(traceDir, name), { force: true });
let traceSeq = 0;
let segment = 1;
let segmentBytes = 0;
let totalTraceBytes = 0;
let traceTruncated = false;
let droppedEvents = 0;

function writeTruncatedMarker() {
  try {
    fs.writeFileSync(path.join(traceDir, "truncated.json"), JSON.stringify({ truncated: true, limit: maxTraceBytes, droppedEvents, lastSeq: traceSeq }));
  } catch { /* Marker failure must not break serving. */ }
}

function appendTrace(payload) {
  const { seq: _seq, at: _at, ...rest } = payload;
  const event = { seq: ++traceSeq, at: Date.now(), trialId: meta.trialId ?? null, batchId: meta.batchId ?? null, startDigest: meta.startDigest ?? null, ...rest };
  const line = JSON.stringify(event) + "\n";
  const bytes = Buffer.byteLength(line);
  if (traceTruncated || (totalTraceBytes > 0 && totalTraceBytes + bytes > maxTraceBytes)) {
    traceTruncated = true;
    droppedEvents++;
    writeTruncatedMarker();
    return;
  }
  if (segmentBytes > 0 && segmentBytes + bytes > maxSegmentBytes) {
    segment++;
    segmentBytes = 0;
  }
  fs.appendFileSync(path.join(traceDir, `segment-${String(segment).padStart(6, "0")}.jsonl`), line);
  segmentBytes += bytes;
  totalTraceBytes += bytes;
}

let attempts = 0;
let forwarded = 0;
let blocked = 0;
let totalTokens = 0;
let usageUnknown = false;
let previousHash;
let previousRequestId;
let previousFailedAt;

function log(event) {
  fs.appendFileSync(eventsFile, JSON.stringify({ at: Date.now(), ...event }) + "\n");
}

function reject(res, status, reason, requestId) {
  blocked++;
  log({ type: "blocked", reason });
  appendTrace({ source: "provider", type: "budget_blocked", requestId, reason });
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: { message: `lab_${reason.replace(/-/g, "_")}`, type: "lab_budget" } }));
}

appendTrace({ source: "proxy", type: "trace_ready", port, maxRequests, maxTokens, viaGateway, maxSegmentBytes, maxTraceBytes });

const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "POST" && req.url === "/__lab_trace") {
    try {
      const payload = JSON.parse(raw);
      if (payload && typeof payload === "object" && typeof payload.type === "string") appendTrace({ ...payload, source: "agent" });
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "bad trace event" }));
    }
    return;
  }
  attempts++;
  const requestId = `http-${attempts}`;
  const bodyHash = createHash("sha256").update(raw).digest("hex");
  const sameAsPrevious = previousHash !== undefined && previousHash === bodyHash;
  let parsed = {};
  try { parsed = JSON.parse(raw); } catch { /* Keep raw summary only. */ }
  const toolNames = Array.isArray(parsed.tools) ? parsed.tools.map((tool) => tool?.function?.name ?? tool?.name).filter(Boolean) : [];
  appendTrace({
    source: "provider",
    type: "provider_request",
    requestId,
    attempt: attempts,
    bodyHash,
    sameAsPrevious,
    ...(sameAsPrevious && previousRequestId ? { linkedRequestId: previousRequestId } : {}),
    model: typeof parsed.model === "string" ? parsed.model : "",
    messageCount: Array.isArray(parsed.messages) ? parsed.messages.length : 0,
    toolNames,
    bytes: Buffer.byteLength(raw),
    ...(previousFailedAt !== undefined ? { waitedSinceLastMs: Date.now() - previousFailedAt, previousResponseFailed: true } : {}),
  });
  previousHash = bodyHash;
  previousRequestId = requestId;
  if (attempts > maxRequests) return reject(res, 429, "request-limit", requestId);
  if (usageUnknown) return reject(res, 429, "usage-unknown", requestId);
  if (totalTokens >= maxTokens) return reject(res, 429, "token-limit", requestId);
  forwarded++;
  const startedAt = Date.now();
  const target = new URL(targetOrigin);
  const options = viaGateway
    ? { host: "gw", port: 3128, path: targetOrigin + req.url, method: req.method, headers: { ...req.headers, host: target.host } }
    : { host: target.hostname, port: Number(target.port), path: req.url, method: req.method, headers: req.headers };
  let respondedUsage = 0;
  let respondedUsageRaw;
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
              if (Number.isFinite(total) && total >= 0) { respondedUsage = total; respondedUsageRaw = usage; sawUsage = true; }
            }
          } catch { /* Non-JSON line. */ }
        }
        if (sawUsage) {
          totalTokens += respondedUsage;
          const num = (value) => typeof value === "number" && Number.isFinite(value) ? value : undefined;
          const usageRaw = respondedUsageRaw && typeof respondedUsageRaw === "object" ? respondedUsageRaw : {};
          const details = usageRaw.prompt_tokens_details && typeof usageRaw.prompt_tokens_details === "object" ? usageRaw.prompt_tokens_details : {};
          const completionDetails = usageRaw.completion_tokens_details && typeof usageRaw.completion_tokens_details === "object" ? usageRaw.completion_tokens_details : {};
          const inputTokens = num(usageRaw.prompt_tokens ?? usageRaw.input_tokens);
          const outputTokens = num(usageRaw.completion_tokens ?? usageRaw.output_tokens);
          const cacheReadTokens = num(details.cached_tokens ?? usageRaw.cache_read_input_tokens ?? usageRaw.cache_read);
          const cacheWriteTokens = num(usageRaw.cache_creation_input_tokens ?? usageRaw.cache_write);
          const reasoningTokens = num(completionDetails.reasoning_tokens ?? usageRaw.reasoning_tokens);
          log({ type: "response", status: responseStatus, usageKnown: true, usage: respondedUsage, totalTokens });
          appendTrace({ source: "provider", type: "provider_response", requestId, status: responseStatus, confirmed: true, usageKnown: true, usageSource: "provider-reported", usage: respondedUsage, totalTokens, durationMs: Date.now() - startedAt, ...(inputTokens !== undefined ? { inputTokens } : {}), ...(outputTokens !== undefined ? { outputTokens } : {}), ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}), ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}), ...(reasoningTokens !== undefined ? { reasoningTokens } : {}) });
        } else {
          usageUnknown = true;
          log({ type: "response", status: responseStatus, usageKnown: false, totalTokens });
          appendTrace({ source: "provider", type: "provider_response", requestId, status: responseStatus, confirmed: true, usageKnown: false, usageSource: "unknown", totalTokens, durationMs: Date.now() - startedAt });
        }
      } else {
        log({ type: "response", status: responseStatus, usageKnown: false, failed: true, totalTokens });
        previousFailedAt = Date.now();
        appendTrace({ source: "provider", type: "provider_response", requestId, status: responseStatus, confirmed: true, usageKnown: false, usageSource: "unknown", failed: true, totalTokens, durationMs: Date.now() - startedAt });
      }
    });
  });
  log({ type: "forward", attempt: attempts, forwarded });
  upstream.on("error", (error) => {
    log({ type: "error", message: error.message });
    previousFailedAt = Date.now();
    appendTrace({ source: "provider", type: "provider_error", requestId, confirmed: false, message: error.message });
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: `lab_upstream_error: ${error.message}` } }));
  });
  upstream.end(raw);
});

server.listen(port, "127.0.0.1");
log({ type: "ready", port, maxRequests, maxTokens, viaGateway });
