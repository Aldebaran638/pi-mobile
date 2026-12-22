// Observation-only lab trace extension: sends agent/tool events to the loopback model gateway, which
// assigns a single global sequence and persists them in rotating container-side JSONL segments.
// It never changes tools, prompts, inputs or results; posting failures are ignored.
import { createHash } from "node:crypto";
import http from "node:http";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const TRACE_URL = { host: "127.0.0.1", port: 18992, path: "/__lab_trace", method: "POST" };

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}

const SECRET_KEY = /key|token|secret|password|passwd|authorization|credential|cookie/i;
const SECRET_VALUE = /(sk-[A-Za-z0-9_-]{6,}|ghp_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/g;

function redactText(value: string, max = 160): string {
  const cleaned = value.replace(SECRET_VALUE, "[redacted]");
  return cleaned.length > max ? `${cleaned.slice(0, max)}…(+${cleaned.length - max})` : cleaned;
}

function redactValue(value: unknown, depth = 0, keyHint = ""): unknown {
  if (keyHint && SECRET_KEY.test(keyHint)) return "[redacted]";
  if (depth > 3) return "[depth-limit]";
  if (value === null || typeof value !== "object") {
    if (typeof value === "string") {
      if (/^(content|data|body|text)$/i.test(keyHint)) return `[text ${value.length} chars]`;
      return redactText(value, 160);
    }
    return value;
  }
  if (Array.isArray(value)) {
    const shown = value.slice(0, 5).map((item) => redactValue(item, depth + 1, ""));
    return value.length > 5 ? [...shown, `[+${value.length - 5} items]`] : shown;
  }
  const record = value as Record<string, unknown>;
  if (record.type === "image") return `[image ${String(record.mimeType ?? "image")} ${String(record.data ?? "").length} chars]`;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record).slice(0, 12)) out[key] = redactValue(record[key], depth + 1, key);
  return out;
}

/** A redacted, length-limited summary for trace storage: secrets and raw payload bodies never enter it. */
export function redactSummary(value: unknown, max = 400): string {
  try {
    const text = JSON.stringify(redactValue(value));
    return text.length > max ? `${text.slice(0, max)}…(truncated)` : text;
  } catch {
    return "[summary unavailable]";
  }
}

function postTrace(payload: Record<string, unknown>): Promise<void> {
  return new Promise((resolve) => {
    try {
      const body = JSON.stringify(payload);
      const request = http.request({ ...TRACE_URL, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, timeout: 300 }, (response) => {
        response.resume();
        response.on("end", () => resolve());
      });
      request.on("timeout", () => { request.destroy(); resolve(); });
      request.on("error", () => resolve());
      request.end(body);
    } catch { resolve(); }
  });
}

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (event) => {
    await postTrace({ type: "session_start", reason: (event as { reason?: string }).reason ?? "start" });
  });
  pi.on("agent_start", async () => { await postTrace({ type: "agent_start" }); });
  pi.on("agent_settled", async (event) => { await postTrace({ type: "agent_settled", aborted: event.aborted === true }); });
  pi.on("before_provider_request", async (event) => {
    let bytes = 0;
    try { bytes = Buffer.byteLength(JSON.stringify((event as { payload?: unknown }).payload ?? null)); } catch { bytes = 0; }
    await postTrace({
      type: "pre_send",
      boundary: "before-provider-send",
      payloadFingerprint: fingerprint((event as { payload?: unknown }).payload ?? null),
      payloadSummary: redactSummary((event as { payload?: unknown }).payload ?? null, 240),
      payloadBytes: bytes,
    });
  });
  pi.on("tool_call", async (event) => {
    await postTrace({
      type: "tool_call",
      toolName: event.toolName,
      toolCallId: event.toolCallId,
      ...(event.parentToolCallId ? { parentToolCallId: event.parentToolCallId } : {}),
      argsFingerprint: fingerprint((event as { input?: unknown }).input ?? null),
      argsSummary: redactSummary((event as { input?: unknown }).input ?? null, 360),
    });
  });
  pi.on("tool_result", async (event) => {
    const contentTypes = Array.isArray(event.content) ? event.content.map((part) => part.type) : [];
    await postTrace({
      type: "tool_result",
      toolName: (event as { toolName?: string }).toolName ?? "",
      toolCallId: event.toolCallId,
      isError: event.isError === true,
      contentTypes,
      resultFingerprint: fingerprint({ content: event.content, structured: (event as { structuredContent?: unknown }).structuredContent ?? null }),
      resultSummary: redactSummary({ content: event.content, structured: (event as { structuredContent?: unknown }).structuredContent ?? null }, 360),
    });
  });
  pi.on("message_end", async (event) => {
    const message = event.message as { role?: string; stopReason?: string; content?: unknown; usage?: unknown; errorMessage?: string };
    if (message?.role !== "assistant") return;
    const content = Array.isArray(message.content) ? message.content : [];
    const toolCallCount = content.filter((part) => part && typeof part === "object" && (part as { type?: unknown }).type === "toolCall").length;
    const text = content
      .filter((part) => part && typeof part === "object" && (part as { type?: unknown }).type === "text")
      .map((part) => String((part as { text?: string }).text ?? ""))
      .join("");
    await postTrace({
      type: "assistant_message",
      stopReason: message.stopReason ?? "",
      toolCallCount,
      textHash: fingerprint(text),
      ...(message.usage ? { usage: message.usage } : {}),
      ...(message.errorMessage ? { errorHash: fingerprint(message.errorMessage) } : {}),
    });
    await postTrace({ type: "task_progress", stopReason: message.stopReason ?? "", toolCallCount, textHash: fingerprint(text) });
  });
  pi.on("session_compact", async (event) => {
    await postTrace({ type: "session_compact", reason: (event as { reason?: string }).reason ?? "" });
  });
  pi.on("session_compact_failed", async (event) => {
    await postTrace({ type: "session_compact_failed", reason: (event as { reason?: string }).reason ?? "" });
  });
}
