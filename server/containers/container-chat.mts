// Drives the Pi agent inside the dev container over RPC. Host files, credentials and sessions stay untouched.
import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";

export const CONTAINER_CWD = "container:pi-mobile-dev";
export const CONTAINER_SESSION_FILE = CONTAINER_CWD;
export const CONTAINER_TITLE = "开发容器 · example-cart";
export const DEFAULT_CONTAINER = "pi-mobile-dev";
const CONTAINER_WORKDIR = "/workspace";
const REQUEST_TIMEOUT_MS = 30_000;

/** Parse the container name out of a session cwd of the form "container:<name>"; undefined when not a container. */
export function containerNameOf(cwd: string): string | undefined {
	return cwd.startsWith("container:") ? cwd.slice("container:".length) : undefined;
}

export type ContainerModel = {
	provider: string;
	id: string;
	name: string;
	reasoning?: boolean;
	thinkingLevelMap?: Record<string, unknown>;
};

type Reply = { success: boolean; data?: unknown; error?: string };

/** One live RPC process for a container chat; stopped when the chat is closed. */
export class ContainerChat {
	private readonly containerName: string;
	private child?: ChildProcessWithoutNullStreams;
	private seq = 0;
	private pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
	private listeners = new Set<(event: Record<string, unknown>) => void>();
	private buffer = "";
	private stderr = "";
	private starting?: Promise<void>;
	streaming = false;
	model: ContainerModel | null = null;
	thinkingLevel?: string;

	constructor(containerName = DEFAULT_CONTAINER) {
		this.containerName = containerName;
	}

	/** Resolve once the in-container agent is running; a stopped container is reported, never replaced by a host process. */
	async ensure(): Promise<void> {
		if (this.child && this.child.exitCode === null) {
			if (await checkContainer(this.containerName)) return;
			// 容器已停/挂起：停掉旧进程并明说原因，绝不用本机代替
			this.stop();
			throw new Error("开发容器未运行，请先启动开发容器");
		}
		if (this.starting) return this.starting;
		this.starting = this.start().finally(() => { this.starting = undefined; });
		return this.starting;
	}

	private async start(): Promise<void> {
		const running = await checkContainer(this.containerName);
		if (!running) throw new Error("开发容器未运行，请先启动开发容器");
		const child = spawn("docker", ["exec", "-i", "-w", "/workspace", this.containerName, "pi", "--mode", "rpc", "--continue"], {
			stdio: ["pipe", "pipe", "pipe"],
		});
		this.child = child;
		this.buffer = "";
		this.stderr = "";
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => this.onData(chunk));
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk: string) => { this.stderr = (this.stderr + chunk).slice(-2000); });
		child.once("exit", (code) => {
			if (this.child !== child) return;
			this.child = undefined;
			this.streaming = false;
			const detail = this.stderr.trim();
			const error = new Error(`开发容器会话已停止${code === null ? "" : `（退出码 ${code}）`}${detail ? `：${detail}` : ""}`);
			for (const { reject, timer } of this.pending.values()) {
				clearTimeout(timer);
				reject(error);
			}
			this.pending.clear();
			for (const listener of this.listeners) listener({ type: "container_exit", error: error.message });
		});
		child.once("error", (error) => {
			if (this.child !== child) return;
			this.child = undefined;
			const reason = new Error(`无法启动开发容器会话：${error.message}`);
			for (const { reject, timer } of this.pending.values()) {
				clearTimeout(timer);
				reject(reason);
			}
			this.pending.clear();
		});
	}

	/** Forward in-container session events (and the agent start/settled transitions) to listeners. */
	subscribe(listener: (event: Record<string, unknown>) => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	private onData(chunk: string) {
		this.buffer += chunk;
		let index = this.buffer.indexOf("\n");
		while (index >= 0) {
			const line = this.buffer.slice(0, index).replace(/\r$/, "");
			this.buffer = this.buffer.slice(index + 1);
			if (line.trim()) this.handleLine(line);
			index = this.buffer.indexOf("\n");
		}
	}

	private handleLine(line: string) {
		let record: Record<string, unknown>;
		try { record = JSON.parse(line) as Record<string, unknown>; } catch { return; }
		if (record.type === "response") {
			const id = typeof record.id === "string" ? record.id : "";
			const waiter = this.pending.get(id);
			if (!waiter) return;
			clearTimeout(waiter.timer);
			this.pending.delete(id);
			waiter.resolve({ success: record.success === true, data: record.data, error: typeof record.error === "string" ? record.error : undefined });
			return;
		}
		if (record.type === "agent_start") this.streaming = true;
		if (record.type === "agent_settled") this.streaming = false;
		if (record.type === "message_end") {
			const message = record.message as { role?: unknown; timestamp?: unknown } | undefined;
			const historyId = message ? containerAssistantHistoryId(message) : undefined;
			if (historyId) record = { ...record, historyId };
		}
		for (const listener of this.listeners) listener(record);
	}

	private request(command: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Reply> {
		const child = this.child;
		if (!child || child.exitCode !== null) return Promise.reject(new Error("开发容器会话未启动"));
		const id = String(++this.seq);
		return new Promise<Reply>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error("开发容器响应超时"));
			}, timeoutMs);
			this.pending.set(id, { resolve: (value) => resolve(value as Reply), reject, timer });
			child.stdin.write(`${JSON.stringify({ ...command, id })}\n`);
		});
	}

	private async call(command: Record<string, unknown>): Promise<unknown> {
		const reply = await this.request(command);
		if (!reply.success) throw new Error(reply.error ?? "开发容器命令失败");
		return reply.data;
	}

	/** Refresh model, thinking level and streaming state from the container session. */
	async state(): Promise<Record<string, unknown>> {
		const data = (await this.call({ type: "get_state" })) as Record<string, unknown>;
		const model = data.model as Record<string, unknown> | undefined;
		this.model = model ? {
			provider: String(model.provider ?? ""),
			id: String(model.id ?? ""),
			name: String(model.name ?? model.id ?? ""),
			reasoning: model.reasoning === true,
			thinkingLevelMap: model.thinkingLevelMap as Record<string, unknown> | undefined,
		} : null;
		this.thinkingLevel = typeof data.thinkingLevel === "string" ? data.thinkingLevel : undefined;
		this.streaming = data.isStreaming === true;
		return data;
	}

	/** All messages of the container session, in provider-neutral AgentMessage form. */
	async messages(): Promise<unknown[]> {
		const data = (await this.call({ type: "get_messages" })) as { messages?: unknown[] };
		return Array.isArray(data.messages) ? data.messages : [];
	}

	/** Send a user message; a running turn queues it as a follow-up instead of starting a second run. Re-enters the persisted session if the RPC process died. */
	async prompt(text: string, images?: unknown[]): Promise<string> {
		await this.ensure();
		const command: Record<string, unknown> = { type: "prompt", message: text };
		if (images?.length) command.images = images;
		if (this.streaming) command.streamingBehavior = "followUp";
		const data = (await this.call(command)) as { disposition?: string };
		return data.disposition ?? "started";
	}

	/** Stop the running turn inside the container; re-enters the persisted session if the RPC process died. */
	async abort(): Promise<void> {
		await this.ensure();
		if (!this.streaming) return;
		await this.call({ type: "abort" });
	}

	/** Compact the container session's context inside the container; re-enters the session if the RPC died. */
	async compact(): Promise<void> {
		await this.ensure();
		await this.call({ type: "compact" });
	}

	/** Switch the container session's model to an available provider/modelId. */
	async setModel(provider: string, modelId: string): Promise<unknown> {
		await this.ensure();
		return (await this.call({ type: "set_model", provider, modelId })).data;
	}

	/** Switch the container session's thinking level. */
	async setThinkingLevel(level: string): Promise<void> {
		await this.ensure();
		await this.call({ type: "set_thinking_level", level });
	}

	/** The models the container's own config allows; this is the container's catalog, not the host's. */
	async availableModels(): Promise<unknown[]> {
		await this.ensure();
		const data = (await this.call({ type: "get_available_models" })) as { models?: unknown[] };
		return Array.isArray(data.models) ? data.models : [];
	}

	/** Relay the phone's answer back to the container Pi's pending extension UI request (input/select/confirm). */
	async extensionUiResponse(requestId: string, response: { value?: string; confirmed?: boolean; cancelled?: boolean }): Promise<void> {
		const child = this.child;
		if (!child || child.exitCode !== null) return;
		const payload: Record<string, unknown> = { type: "extension_ui_response", id: requestId };
		if (response.cancelled) payload.cancelled = true;
		else if (response.confirmed !== undefined) payload.confirmed = response.confirmed;
		else payload.value = response.value ?? "";
		child.stdin.write(`${JSON.stringify(payload)}\n`);
	}

	/** Write the container task-run state to the container's own workspace; the nudge extension reads it. */
	async setTaskRun(state: "running" | "paused" | "cancelled" | "finished"): Promise<void> {
		await this.ensure();
		const payload = JSON.stringify({ state });
		const result = await dockerFile(["exec", this.containerName, "sh", "-c", `mkdir -p /workspace/.pi-mobile && printf '%s' '${payload.replace(/'/g, "'\\''")}' > /workspace/.pi-mobile/task-run.json`]);
		if (result.code !== 0) throw new Error("写入容器任务运行状态失败");
	}

	/** Read the container task-run state, or undefined when it has never been set. */
	async getTaskRun(): Promise<{ state: string } | undefined> {
		const result = await dockerFile(["exec", this.containerName, "cat", "--", "/workspace/.pi-mobile/task-run.json"]);
		if (result.code !== 0) return undefined;
		try {
			const parsed = JSON.parse(result.stdout.toString("utf8")) as { state?: string };
			return typeof parsed.state === "string" ? { state: parsed.state } : undefined;
		} catch {
			return undefined;
		}
	}

	/** Close the container agent process; the container keeps running and its session stays on disk. */
	stop(): void {
		const child = this.child;
		if (!child) return;
		this.child = undefined;
		this.streaming = false;
		try { child.stdin.end(); } catch { /* Already closed. */ }
		const timer = setTimeout(() => { try { child.kill(); } catch { /* Already gone. */ } }, 1500);
		child.once("exit", () => clearTimeout(timer));
	}
}

function checkContainer(containerName = DEFAULT_CONTAINER): Promise<boolean> {
	return new Promise((resolve) => {
		const probe = spawn("docker", ["inspect", "--format", "{{.State.Status}}", containerName], { stdio: ["ignore", "pipe", "ignore"] });
		let out = "";
		probe.stdout.setEncoding("utf8");
		probe.stdout.on("data", (chunk: string) => { out += chunk; });
		probe.once("error", () => resolve(false));
		probe.once("exit", () => resolve(out.trim() === "running"));
	});
}

type WireMessage = {
	role?: string;
	content?: unknown;
	timestamp?: number;
	model?: string;
	provider?: string;
	usage?: unknown;
	stopReason?: string;
	errorMessage?: string;
	toolCallId?: string;
	toolName?: string;
	isError?: boolean;
	details?: unknown;
};

function textOf(content: unknown, pick: (block: { type?: string; text?: string }) => string | undefined): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.map((block) => pick(block as { type?: string; text?: string }) ?? "").join("\n");
}

/** Stable identity for a container assistant reply: its request timestamp is kept in session history and live events. */
export function containerAssistantHistoryId(message: { role?: unknown; timestamp?: unknown }): string | undefined {
	return message.role === "assistant" && typeof message.timestamp === "number" ? `container:assistant:${message.timestamp}` : undefined;
}

/** Convert container session messages into the mobile history item format. */
export function containerHistory(messages: unknown[]): unknown[] {
	const items: unknown[] = [];
	messages.forEach((raw, index) => {
		const message = raw as WireMessage;
		const timestamp = new Date(typeof message.timestamp === "number" ? message.timestamp : Date.now()).toISOString();
		const historyId = containerAssistantHistoryId(message) ?? `container:${index}`;
		if (message.role === "user") {
			const images = Array.isArray(message.content)
				? message.content.filter((block) => (block as { type?: string }).type === "image").map((block) => {
						const image = block as { data?: string; mimeType?: string };
						return { data: String(image.data ?? ""), mimeType: String(image.mimeType ?? "") };
					})
				: [];
			const text = textOf(message.content, (block) => (block.type === "text" ? block.text : undefined));
			items.push({ kind: "user", text, ...(images.length ? { images } : {}), timestamp, historyId });
		} else if (message.role === "assistant") {
			const parts = Array.isArray(message.content)
				? message.content.map((block) => {
						const part = block as { type?: string; text?: string; thinking?: string; id?: string; name?: string; arguments?: unknown };
						if (part.type === "text") return { type: "text", text: part.text ?? "" };
						if (part.type === "thinking") return { type: "thinking", text: part.thinking ?? "" };
						if (part.type === "toolCall") return { type: "toolCall", toolCallId: part.id ?? "", toolName: part.name ?? "", args: part.arguments };
						return null;
					}).filter(Boolean)
				: [];
			items.push({
				kind: "assistant", messageTimestamp: message.timestamp, parts, model: message.model, provider: message.provider,
				...(message.usage !== undefined && message.usage !== null ? { usage: message.usage } : {}),
				stopReason: message.stopReason, errorMessage: message.errorMessage, timestamp, historyId,
			});
		} else if (message.role === "toolResult") {
			const text = textOf(message.content, (block) => (block.type === "text" ? block.text : undefined));
			items.push({
				kind: "toolResult", toolCallId: message.toolCallId ?? "", toolName: message.toolName ?? "", text,
				isError: message.isError === true, details: message.details, timestamp, historyId,
			});
		} else if (message.role === "bashExecution") {
			const bash = raw as WireMessage & { command?: string; output?: string; exitCode?: number | null; cancelled?: boolean };
			items.push({
				kind: "bash", command: bash.command ?? "", output: bash.output ?? "", exitCode: bash.exitCode ?? null,
				cancelled: bash.cancelled === true, timestamp, historyId,
			});
		}
	});
	return items;
}

/** Absolute path inside the container for a chat link: absolute stays, relative resolves against the container workdir. */
export function containerPath(link: string): string {
	const posix = path.posix;
	return posix.resolve(CONTAINER_WORKDIR, link);
}

export { checkContainer as containerRunning };

/** Size of a regular file inside the container, or undefined when it is missing or not a file. */
export async function containerFileSize(target: string, containerName = DEFAULT_CONTAINER): Promise<number | undefined> {
	if (!(await checkContainer(containerName))) throw new Error("开发容器未运行");
	const result = await dockerFile(["exec", containerName, "stat", "-c", "%F\t%s", "--", target]);
	if (result.code !== 0) return undefined;
	const [kind, size] = result.stdout.toString("utf8").trim().split("\t");
	if (kind !== "regular file") return undefined;
	const bytes = Number(size);
	return Number.isFinite(bytes) && bytes >= 0 ? bytes : undefined;
}

/** Read a file inside the container. Only the container filesystem is touched, never the host. */
export async function readContainerFile(target: string, containerName = DEFAULT_CONTAINER): Promise<Buffer> {
	if (!(await checkContainer(containerName))) throw new Error("开发容器未运行");
	const result = await dockerFile(["exec", containerName, "cat", "--", target]);
	if (result.code !== 0) throw new Error("file not found");
	return result.stdout;
}

function dockerFile(args: string[]): Promise<{ code: number; stdout: Buffer }> {
	return new Promise((resolve, reject) => {
		execFile("docker", args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
			if (error && typeof (error as { code?: unknown }).code !== "number") return reject(error);
			resolve({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, stdout });
		});
	});
}
