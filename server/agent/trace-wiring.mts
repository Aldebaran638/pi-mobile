// Wire the trace to the session events that actually exist. Two boundaries have no subscribable source
// today (session start, and the adapter send), so they are not recorded here instead of being invented.

export type TraceBoundary = "input" | "context" | "send" | "response" | "tool" | "task" | "end";
export type TraceEffect = "observe" | "rewrite" | "reject" | "error";

export interface TraceSink {
	record(event: {
		requestId?: string;
		attempt?: number;
		partCount?: number;
		boundary: TraceBoundary;
		actor: string;
		effect: TraceEffect;
		summary: string;
		diff?: { before: string; after: string };
	}): unknown;
}

/** The parts of a session event this wiring reads; the rest is ignored. */
interface SessionEvent {
	type: string;
	message?: { role?: string; stopReason?: string; model?: string };
	toolName?: string;
	toolCallId?: string;
	args?: unknown;
	result?: unknown;
	isError?: boolean;
}

export interface Subscribable {
	subscribe(listener: (event: SessionEvent) => void): () => void;
}

/**
 * Subscribe a session to a trace. Every event here is one the session really emits; nothing is recorded
 * from a schedule or a guess. Returns the unsubscribe function.
 */
export function wireTrace(session: Subscribable, trace: TraceSink, actor = "session"): () => void {
	const starts = new Map<string, number>();
	return session.subscribe((event) => {
		switch (event.type) {
			case "tool_execution_start":
			case "tool_execution_end": {
				const start = event.type === "tool_execution_start";
				const id = event.toolCallId;
				const since = id ? starts.get(id) : undefined;
				if (id && start) starts.set(id, Date.now());
				else if (id) starts.delete(id);
				const args = event.args;
				const action = event.toolName === "tool_use" && args && typeof args === "object" && "action" in args && typeof args.action === "string" ? ` → ${args.action}` : "";
				const elapsed = !start && since !== undefined ? ` · ${Date.now() - since}ms` : "";
				let detail: string;
				try { detail = JSON.stringify(start ? args : event.result) ?? "未记录"; }
				catch { detail = "无法序列化"; }
				// Pi announces dispatch before checking registration and permission.
				trace.record({ boundary: "tool", actor, effect: event.isError ? "error" : "observe",
					summary: `${start ? "请求调用（尚未确认执行）" : event.isError ? "调用失败" : "工具返回"} ${event.toolName}${action} · ${id ?? "无编号"}${elapsed}：${detail}` });
				return;
			}
			case "message_start": {
				const role = event.message?.role;
				if (role === "user") trace.record({ boundary: "input", actor, effect: "observe", summary: "用户消息进入本轮" });
				else if (role === "assistant") trace.record({ boundary: "response", actor, effect: "observe", summary: "模型开始回复" });
				return;
			}
			case "message_end": {
				if (event.message?.role !== "assistant") return;
				const stop = event.message.stopReason ?? "unknown";
				trace.record({
					boundary: "response",
					actor,
					effect: stop === "error" ? "error" : "observe",
					summary: stop === "error" ? "本轮回复以错误结束" : `本轮回复结束（${stop}）`,
				});
				return;
			}
			case "tool_call": {
				trace.record({ boundary: "tool", actor, effect: "observe", summary: `调用工具 ${event.toolName ?? "unknown"}` });
				return;
			}
			case "tool_result": {
				trace.record({ boundary: "tool", actor, effect: "observe", summary: `工具返回 ${event.toolName ?? "unknown"}` });
				return;
			}
			case "compaction_start": {
				trace.record({ boundary: "context", actor, effect: "observe", summary: "开始压缩上下文" });
				return;
			}
			case "compaction_end": {
				trace.record({ boundary: "context", actor, effect: "observe", summary: "压缩结束，上下文已替换" });
				return;
			}
			case "agent_settled": {
				starts.clear();
				trace.record({ boundary: "end", actor, effect: "observe", summary: "本轮结束，会话空闲" });
				return;
			}
			default:
				return;
		}
	});
}