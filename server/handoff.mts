// Planned updates can interrupt a model request or pause after recorded tool results, never mid-command.
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Type } from "typebox";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { RESUME_AFTER_CRASH, RESUME_AFTER_MAINTENANCE, RESUME_AFTER_TOOLS, resumeTailNotice, resumeUpdateFailed } from "./prompt-defaults.mts";
import type { Generation } from "./generation-journal.mts";
import type { ToolUseAction } from "@earendil-works/pi-coding-agent/core/tool-use";

export interface Checkpoint {
	file: string;
	cwd: string;
	leaf: string;
	ticket: string;
	requester: boolean;
	provider: string;
	model: string;
	queue?: string[];
	phase?: "generation";
}

interface RequestWindow {
	signal: AbortSignal;
	previous: AgentSession["messages"][number] | undefined;
}

function replyText(message: AgentSession["messages"][number] | undefined) {
	if (message?.role !== "assistant") return "";
	return message.content.filter(part => part.type === "text").map(part => part.text).join("\n");
}

/** Recover visible text from the session itself; no reply content crosses supervisor IPC. */
function interruptedText(session: AgentSession) {
	const leaf = session.sessionManager.getLeafEntry();
	if (leaf?.type === "message" && leaf.message.role === "assistant" && leaf.message.stopReason === "aborted") {
		return replyText(leaf.message);
	}
	if (leaf?.type === "custom" && leaf.customType === "mobile-interrupted" && typeof leaf.data === "string") {
		return leaf.data;
	}
	throw new Error("生成中断记录已变化");
}

function checkpoint(session: AgentSession, leaf: string, ticket?: string): Checkpoint {
	if (!session.sessionFile || !session.model) throw new Error("Missing session file or model");
	return {
		file: session.sessionFile,
		cwd: session.sessionManager.getCwd(),
		leaf,
		ticket: ticket ?? randomUUID(),
		requester: !!ticket,
		provider: session.model.provider,
		model: session.model.id,
	};
}
type Command =
	| { kind: "probe"; id: number }
	| { kind: "drain"; id: number; ticket?: string }
	| { kind: "restore"; id: number; checkpoint: Checkpoint[] }
	| { kind: "activate"; ticket?: string }
	| { kind: "cancel"; ticket?: string; reason: string };

export class Handoff {
	frozen = false;
	operations = 0;
	private pending?: { session: AgentSession; ticket: string; leaf?: string };
	private drain?: AbortController;
	private waitingFor?: string;
	private pauseFailure?: string;
	private paused = new Map<AgentSession, Checkpoint>();
	private stopped = new WeakSet<AgentSession>();
	private requests = new WeakMap<AgentSession, RequestWindow>();
	private interrupting = new Map<AgentSession, { point: Checkpoint; text: string }>();
	private readonly startup = new AbortController();
	readonly managed = !!process.env.PI_MOBILE_SOCKET && !!process.send;
	/** 调用方用来在重启请求发出的同一刻挂起排队消息（不让当前 run 顺手把下一条拉进来）。 */
	onRestartRequest?: (session: AgentSession) => void;

	/** Cold boots and snapshot recovery don't receive activate. Only the active child gets a status reply. */
	confirmColdStart(): Promise<boolean> {
		const signal = this.startup.signal;
		if (signal.aborted || !process.connected) return Promise.resolve(false);
		return new Promise(resolve => {
			const token = randomUUID();
			// probe returns before the supervisor checks static assets and promotes this child.
			const timer = setInterval(() => process.send?.({ kind: "status", token }), 100);
			const deadline = setTimeout(cancel, 30000);
			function receive(message: { kind: string; reply?: string }) {
				if (message.kind === "reply" && message.reply === token) finish(true);
			}
			function cancel() { finish(false); }
			function finish(active: boolean) {
				clearInterval(timer);
				clearTimeout(deadline);
				process.off("message", receive);
				signal.removeEventListener("abort", cancel);
				resolve(active);
			}
			process.on("message", receive);
			signal.addEventListener("abort", cancel, { once: true });
		});
	}

	infoAction(kind: "status" | "validate"): ToolUseAction {
		return {
			description:
				kind === "status"
					? "Show Mobile supervisor state, active source and last update issue. Does not restart."
					: "Build and test a temporary workspace copy, then probe a private candidate. No switch, model calls or restart.",
			parameters: Type.Object({}, { additionalProperties: false }),
			execute: (_input, signal) =>
				new Promise((resolve, reject) => {
					if (!this.managed || !process.connected || signal?.aborted)
						return reject(new Error("Supervisor unavailable"));
					const token = randomUUID();
					const timer = setTimeout(cancel, kind === "status" ? 5000 : 480000);
					function cleanup() {
						clearTimeout(timer);
						process.off("message", receive);
						signal?.removeEventListener("abort", cancel);
					}
					function cancel() {
						cleanup();
						reject(new Error("Supervisor request cancelled or timed out"));
					}
					const receive = (message: { reply?: string; result?: unknown }) => {
						if (message.reply !== token) return;
						cleanup();
						const result = message.result;
						if (kind === "status" && this.waitingFor && result && typeof result === "object") {
							resolve({ ...result, waitingFor: this.waitingFor });
						} else resolve(result);
					};
					signal?.addEventListener("abort", cancel, { once: true });
					process.on("message", receive);
					process.send?.({ kind, token }, (error: Error | null) => {
						if (error) cancel();
					});
				}),
		};
	}

	action(session: AgentSession): ToolUseAction {
		return {
			description:
				"Safely reload Pi and Mobile from the workspace. Call alone, only when authorized. The supervisor will continue this session after verification. Never kill or restart ports directly.",
			parameters: Type.Object({}, { additionalProperties: false }),
			terminate: true,
			execute: () => {
				if (!this.managed || !process.connected) throw new Error("Supervisor unavailable. Do not restart manually.");
				if (this.pending || this.drain) throw new Error("An update is already in progress");
				if (!session.sessionFile || !session.sessionManager.isPersisted()) throw new Error("Session is not persisted");
				this.pending = { session, ticket: randomUUID() };
				this.onRestartRequest?.(session);
				return { status: "restart_requested", ticket: this.pending.ticket, message: "已申请更新，尚未切换。请等待结果，在本会话发送新消息会取消交接。" };
			},
		};
	}

	/** Track the provider window including the wait for the first byte, not the entire tool loop. */
	track(session: AgentSession, onRequest: (signal: AbortSignal) => void) {
		if (!this.managed) return;
		const prepare = session.agent.prepareRequest;
		session.agent.prepareRequest = async (request, signal) => {
			const update = await prepare?.(request, signal);
			if (signal && !signal.aborted) {
				this.requests.set(session, { signal, previous: session.messages.at(-1) });
				if (this.canPauseGeneration(session)) onRequest(signal);
			}
			return update ?? undefined;
		};
	}

	requestEnded(session: AgentSession) {
		this.requests.delete(session);
	}

	canPauseGeneration(session: AgentSession) {
		const request = this.requests.get(session);
		const partial = session.agent.state.streamingMessage;
		// The agent commits the final message before dispatching listeners. Check identity too:
		// extensions can be awaiting work before our message_end handler observes completion.
		return !!request && request.signal === session.agent.signal && !request.signal.aborted &&
			request.previous === session.messages.at(-1) && !session.agent.state.pendingToolCalls.size &&
			(!partial || (partial.role === "assistant" && !partial.content.some(part => part.type === "toolCall"))) &&
			!!session.sessionFile && !!session.model && !!session.sessionManager.getLeafId() &&
			session.sessionManager.isPersisted() && session.isStreaming && !session.isCompacting &&
			!this.stopped.has(session) && !this.owns(session);
	}

	private pauseGeneration(session: AgentSession) {
		if (!this.canPauseGeneration(session)) return;
		const point = checkpoint(session, session.sessionManager.getLeafId()!);
		const text = replyText(session.agent.state.streamingMessage);
		this.interrupting.set(session, { point, text });
		void session.abort().catch(() => console.error("Unable to interrupt model request"));
	}

	owns(session: AgentSession) {
		return this.pending?.session === session || this.paused.has(session) || this.interrupting.has(session);
	}

	started(session: AgentSession) {
		this.stopped.delete(session);
	}

	cancelResume(session: AgentSession) {
		this.stopped.add(session);
		this.interrupting.delete(session);
		this.paused.delete(session);
		if (this.pending?.session === session) this.pending = undefined;
	}

	/** For tool turns, wait for turn_end: all results must be recorded before pausing. */
	boundary(session: AgentSession) {
		if (!this.drain || this.frozen || this.owns(session) || !session.isStreaming) return;
		const file = session.sessionFile;
		const leaf = session.sessionManager.getLeafId();
		if (
			!file ||
			!leaf ||
			!session.model ||
			this.stopped.has(session) ||
			!session.sessionManager.isPersisted() ||
			session.messages.at(-1)?.role !== "toolResult"
		)
			return;
		this.paused.set(session, checkpoint(session, leaf));
		// abort() waits for this very event loop to settle; never await it inside the event listener.
		void session.abort().catch((error) => console.error("Unable to pause session", error));
	}

	/** Called only after verifying the original history, model and absence of unsafe work. */
	recover(session: AgentSession, record: Generation, text: string) {
		if (text) session.appendCustomEntry("mobile-interrupted", text);
		const point = checkpoint(session, session.sessionManager.getLeafId()!);
		point.ticket = record.ticket;
		point.phase = "generation";
		void this.resume(session, point, undefined, text).catch(() => console.error("无法接续意外中断的生成"));
	}

	private async resume(session: AgentSession, point: Checkpoint, reason?: string, crashText?: string) {
		await session.waitForIdle();
		if (this.stopped.has(session) || session.sessionManager.getLeafId() !== point.leaf) return;
		if (point.phase === "generation") {
			// Providers omit aborted replies from their next input. Send only a bounded text excerpt,
			// never thinking blocks or tool fragments. The full visible reply is already in history.
			const tail = (crashText ?? interruptedText(session)).slice(-2048);
			if (tail) await session.sendCustomMessage({
				customType: "mobile-update-context",
				content: resumeTailNotice(tail),
				display: false,
			}, { deliverAs: "nextTurn" });
		}
		const content = crashText !== undefined
			? RESUME_AFTER_CRASH
			: point.phase === "generation"
			? RESUME_AFTER_MAINTENANCE
			: !point.requester
			? RESUME_AFTER_TOOLS
			: reason
				? resumeUpdateFailed(reason)
				: "更新已通过启动检查。请验证修改并继续未完成的任务。";
		await session.sendCustomMessage(
			{ customType: "mobile-update", content, display: true, details: { ticket: point.ticket } },
			{ triggerTurn: true },
		);
	}

	settled(session: AgentSession, aborted: boolean) {
		this.requests.delete(session);
		const interrupted = this.interrupting.get(session);
		if (interrupted) {
			this.interrupting.delete(session);
			const { point, text } = interrupted;
			const leaf = session.sessionManager.getLeafEntry();
			// A normal completion, an intervening user action, or an unrecorded result must never be replayed.
			if (!aborted || leaf?.type !== "message" || leaf.parentId !== point.leaf ||
				leaf.message.role !== "assistant" || leaf.message.stopReason !== "aborted") {
				this.pauseFailure = "生成中断点未确认，已停止自动交接，请核对会话状态";
				return;
			}
			// Most providers retain partial text on abort. Some return only an empty error message.
			if (text && !replyText(leaf.message).includes(text)) {
				try {
					session.appendCustomEntry("mobile-interrupted", text);
				} catch {
					this.pauseFailure = "未能保存中断前的回复，请检查会话文件";
					return;
				}
			}
			point.leaf = session.sessionManager.getLeafId()!;
			point.phase = "generation";
			this.paused.set(session, point);
			// Cancellation can arrive before a slow provider acknowledges abort. Keep ownership
			// until all settlement listeners have run, or they will disarm the queue and task run.
			if (!this.drain) setImmediate(() => {
				if (this.paused.get(session) !== point || this.drain) return;
				this.paused.delete(session);
				void this.resume(session, point).catch(() => console.error("Cancelled update continuation failed"));
			});
			return;
		}
		const pending = this.pending;
		if (!pending || pending.session !== session || pending.leaf) return;
		const last = session.messages.at(-1);
		// Another tool in the batch, manual stop or a queued follow-up invalidates automatic continuation.
		if (
			aborted ||
			last?.role !== "toolResult" ||
			last.isError ||
			(last.details as { ticket?: string } | undefined)?.ticket !== pending.ticket
		) {
			this.pending = undefined;
			return;
		}
		pending.leaf = session.sessionManager.getLeafId() ?? undefined;
		if (!pending.leaf) {
			this.pending = undefined;
			return;
		}
		process.send?.({ kind: "restart", ticket: pending.ticket });
	}

	listen(handlers: {
		probe: () => Promise<void>;
		blockers: (generating: AgentSession[]) => string | undefined;
		notify: (session: AgentSession, message: string) => void;
		queue: (file: string) => string[] | undefined;
		restore: (point: Checkpoint) => Promise<AgentSession>;
		restoreTerminals: () => Promise<void>;
		activated: () => void;
		/** Optional: drop dialogs a switch can rebuild, once, before waiting for safe boundaries. */
		release?: () => void;
	}) {
		if (!this.managed) return;
		process.once("disconnect", () => process.exit(1));
		process.on("message", async (cmd: Command | { kind: "reply" }) => {
			if (cmd.kind === "reply") return;
			if (cmd.kind === "restore" || cmd.kind === "activate") this.startup.abort();
			if (cmd.kind === "cancel" || cmd.kind === "activate") {
				this.drain?.abort();
				this.drain = undefined;
				this.waitingFor = undefined;
				this.frozen = false;
				const pending = this.pending;
				if (pending && pending.ticket === cmd.ticket) {
					this.pending = undefined;
					const { session, leaf, ticket } = pending;
					if (cmd.kind === "cancel") handlers.notify(session, `更新未切换，原版本继续运行。${cmd.reason}`);
					if (session.sessionFile && session.model && leaf && session.sessionManager.getLeafId() === leaf) {
						this.paused.set(session, checkpoint(session, leaf, ticket));
					}
				}
				const paused = this.paused;
				this.paused = new Map();
				for (const [session, point] of paused) {
					void this.resume(session, point, cmd.kind === "cancel" ? cmd.reason : undefined).catch((error) =>
						console.error("Update continuation failed", error),
					);
				}
				handlers.activated();
				return;
			}
			try {
				const sessions: Checkpoint[] = [];
				if (cmd.kind === "probe") await handlers.probe();
				if (cmd.kind === "drain") {
					this.pauseFailure = undefined;
					handlers.release?.();
					const controller = (this.drain = new AbortController());
					const started = Date.now();
					const deadline = started + 60000;
					if (this.pending) handlers.notify(this.pending.session, "验证通过，正在等待安全交接。请暂时不要在本会话发消息。");
					while (true) {
						// A changed requester can never resume this ticket. Do not wait for unrelated work to finish.
						const pending = this.pending;
						if (cmd.ticket !== pending?.ticket) throw new Error("更新请求已取消或被替换");
						if (pending && (!pending.leaf || !pending.session.sessionFile || pending.leaf !== pending.session.sessionManager.getLeafId())) {
							throw new Error("发起会话已有新记录，原交接位置失效。请等会话空闲后再更新。");
						}
						if (this.pauseFailure) throw new Error(this.pauseFailure);
						const generating: AgentSession[] = [];
						this.waitingFor = handlers.blockers(generating);
						if (!this.waitingFor && generating.length) {
							// Prompt handlers remain open until their model run settles. Do not wait on them
							// before aborting, but still require zero outstanding operations before freezing.
							this.waitingFor = "正在保存模型生成进度";
							if (Date.now() - started >= 500 && Date.now() < deadline - 2000) {
								for (const session of generating) this.pauseGeneration(session);
							}
						}
						if (!this.waitingFor && this.operations) this.waitingFor = "有客户端操作尚未完成";
						if (!this.waitingFor) {
							if (pending?.leaf) sessions.push(checkpoint(pending.session, pending.leaf, pending.ticket));
							break;
						}
						if (Date.now() >= deadline) throw new Error(`等待安全交接超过 60 秒：${this.waitingFor}`);
						await delay(100, undefined, { signal: controller.signal });
					}
					for (const [session, point] of this.paused) {
						if (session.sessionManager.getLeafId() !== point.leaf) throw new Error("暂停的会话已有新记录，取消交接");
						sessions.push(point);
					}
					for (const point of sessions) point.queue = handlers.queue(point.file);
					this.frozen = true;
				}
				if (cmd.kind === "restore") {
					// A private candidate can inspect shells but must never deliver notices before promotion.
					this.frozen = true;
					for (const point of cmd.checkpoint) {
						const session = await handlers.restore(point);
						if (session.sessionManager.getLeafId() !== point.leaf) throw new Error("Session changed during reload");
						if (point.phase === "generation") interruptedText(session);
						this.paused.set(session, point);
					}
					await handlers.restoreTerminals();
				}
				process.send?.({ id: cmd.id, sessions });
			} catch (error) {
				process.send?.({ id: cmd.id, error: String(error) });
			}
		});
	}
}
