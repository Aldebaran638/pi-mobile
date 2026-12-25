// Observe provider payload callbacks after existing hooks and link persisted assistant replies.
import { randomUUID } from "node:crypto";
import type { AgentSession } from "./pi.mts";
import { createInspection, type Inspection } from "./request-inspect.mts";
import { splitSystemPrompt } from "../prompts/system-prompt-split.mts";
import type { TraceSink } from "./trace-wiring.mts";
import type { PrefixDiagnostics, PrefixTrigger } from "./prefix-cache.mts";

const inspections = new WeakMap<object, Inspection>();

/** Join a message's text content, whether it is a string or an array of content blocks. */
function contentText(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) return content.filter(block => block && typeof block === "object" && (block as {type?:string}).type === "text").map(block => String((block as {text?:string}).text ?? "")).join("\n");
	return "";
}

/**
 * Split a provider payload into source-level parts: each system-prompt source (via Pi's tags), the
 * non-system messages, the tool declarations, and the remaining parameters. The system split is the
 * point of the inspector: it shows what the task board, skill catalog, project files and addendum each occupy.
 */
function splitPayload(payload: unknown, provider: string, model: string): { part: string; text: string }[] {
	const parts: { part: string; text: string }[] = [];
	if (!payload || typeof payload !== "object") return [{ part: "params", text: JSON.stringify({ provider, model, payload }) }];
	const p = payload as Record<string, unknown>;
	const systemTexts: string[] = [];
	const messages: unknown[] = [];
	if (Array.isArray(p.messages)) {
		for (const message of p.messages) {
			const m = message as { role?: string; content?: unknown };
			if (m.role === "system") systemTexts.push(contentText(m.content));
			else messages.push(message);
		}
	}
	if (typeof p.system === "string") systemTexts.push(p.system);
	for (const systemText of systemTexts)
		for (const source of splitSystemPrompt(systemText)) parts.push({ part: `system:${source.source}`, text: source.text });
	if (messages.length > 0) parts.push({ part: "messages", text: JSON.stringify(messages) });
	if (p.tools !== undefined) parts.push({ part: "tools", text: JSON.stringify(p.tools) });
	const params: Record<string, unknown> = { provider, model };
	for (const [key, value] of Object.entries(p)) if (!["messages", "system", "tools"].includes(key)) params[key] = value;
	parts.push({ part: "params", text: JSON.stringify(params) });
	return parts;
}

// Only observe known inference controls, never headers or arbitrary string values.
function scalarFields(payload: object) {
	const fields = new Map<string, number | boolean>();
	for (const key of ["temperature", "top_p", "max_tokens", "max_completion_tokens", "enable_thinking"]) {
		const field: unknown = Object.getOwnPropertyDescriptor(payload, key)?.value;
		if (typeof field === "number" || typeof field === "boolean") fields.set(key, field);
	}
	return fields;
}

/** Return captured records for this live instance, never reconstructed history. */
export function sessionInspection(session: object): Inspection | undefined {
	return inspections.get(session);
}

/**
 * Install once; count observable payload callbacks, never infer hidden transport retries. When a trace
 * is given, each payload callback is recorded as a "send" boundary: the adapter's observable send attempt,
 * distinct from the request-construction parts stored in the inspection.
 */
export function wireRequestInspection(session: Pick<AgentSession, "agent" | "sessionManager" | "subscribe">, trace?: TraceSink, diagnostics?: PrefixDiagnostics): Inspection {
	const existing = inspections.get(session);
	if (existing) return existing;
	const inspection = createInspection();
	inspections.set(session, inspection);
	const previous = session.agent.onPayload;
	let pending: { requestId: string; sessionFile: string; attempt: number } | undefined;
	let run = 0;
	// Keep streamFunction untouched: Pi keys its authentication routing metadata by that function.
	session.agent.onPayload = async (payload, model) => {
		const before = trace && previous && payload && typeof payload === "object" ? scalarFields(payload) : undefined;
		const replacement = await previous?.(payload, model);
		const effective = replacement === undefined ? payload : replacement;
		const sessionFile = session.sessionManager.getSessionFile();
		if (sessionFile) {
			pending ??= { requestId: randomUUID(), sessionFile, attempt: 0 };
			pending.attempt++;
			// The send boundary is the adapter's observable attempt, not proof the provider received it.
			if (before && effective && typeof effective === "object") {
				const after = scalarFields(effective);
				for (const key of new Set([...before.keys(), ...after.keys()])) {
					if (before.get(key) === after.get(key)) continue;
					trace?.record({ boundary: "context", actor: "onPayload", effect: "rewrite",
						requestId: pending.requestId, attempt: pending.attempt, summary: `发送前参数改写：${key}`,
						diff: { before: `${key}=${before.get(key) ?? "未传"}`, after: `${key}=${after.get(key) ?? "未传"}` } });
				}
			}
			if (diagnostics?.enabled) {
				// The newest entry before this request names what started the turn; unknown stays unknown.
				const branch = session.sessionManager.getBranch();
				const tail = branch[branch.length - 1];
				let trigger: PrefixTrigger = "unknown";
				if (tail?.type === "message") {
					if (tail.message.role === "toolResult") trigger = "tool-continuation";
					else if (tail.message.role === "user") trigger = "user";
					else if (tail.message.role === "custom" && tail.message.customType === "mobile-reminder") trigger = "reminder";
				} else if (tail?.type === "custom_message" && tail.customType === "mobile-reminder") trigger = "reminder";
				else if (tail?.type === "compaction") trigger = "compaction";
				diagnostics.observe({ scope: { environment: "host", sessionFile }, requestId: pending.requestId,
					attempt: pending.attempt, trigger, run, payload: effective, model });
			}
			const parts = splitPayload(effective, model.provider, model.id);
			trace?.record({ boundary: "send", actor: "adapter", effect: "observe",
				requestId: pending.requestId, attempt: pending.attempt, partCount: parts.length,
				summary: `发送尝试 ${pending.attempt}（${model.provider}/${model.id}），只证明发送前观察` });
			// Serialization is at the provider trust boundary, not a value-comparison mechanism.
			for (const { part, text } of parts)
				inspection.record({ environment: "host", sessionFile, requestId: pending.requestId, attempt: pending.attempt,
					kind: "pre-send", part, source: "chat", text });
		}
		return replacement;
	};
	session.subscribe(event => {
		// The summarization request is a separate stream call that never reaches the agent's onPayload hook;
		// the compaction event is the adapter's only observation of it, so it is recorded as a boundary marker.
		if (event.type === "compaction_start") {
			const compactionFile = session.sessionManager.getSessionFile();
			if (compactionFile) {
				inspection.record({ environment: "host", sessionFile: compactionFile, requestId: randomUUID(), attempt: 1,
					kind: "pre-send", part: "params", source: "compaction", irreducible: true,
					text: `compaction ${event.reason}: summary runs as a separate stream call not routed through the agent onPayload hook; the pre-compaction context is discarded, so its content is not recoverable from this record.` });
			}
		}
		if (event.type === "agent_start") run++;
		if (event.type === "message_end" && event.message.role === "assistant") {
			const request = pending;
			pending = undefined;
			if (!request) return;
			// Subscribers run before appendMessage; wait until its stable entry id exists.
			queueMicrotask(() => {
				const entry = session.sessionManager.getBranch().findLast(row => row.type === "message" && row.message === event.message);
				if (entry) inspection.bindReply({ environment: "host", sessionFile: request.sessionFile }, request.requestId, entry.id);
			});
			if (diagnostics?.enabled && event.message.usage
				&& (event.message.usage.totalTokens ?? 0) > 0)
				diagnostics.noteUsage({ environment: "host", sessionFile: request.sessionFile }, request.requestId);
		}
		if (event.type === "agent_settled") pending = undefined;
	});
	return inspection;
}
