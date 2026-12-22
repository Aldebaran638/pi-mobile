// Worker-side view of an independent PTY host. Never retry a mutation after losing its reply.
import { fork } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { WebSocket } from "ws";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import type { TerminalInfo, TerminalCommandResult } from "@earendil-works/pi-coding-agent/core/persistent-terminal";
import { activeMarker, endpoint, type Frame, type Operation, Owner, PROTOCOL } from "./terminal-protocol.mts";

export const interrupted = "终端连接中断，命令结果未知。请先核实，不要重复执行。";

export class TerminalLink {
	private readonly address: string;
	private launching?: Promise<void>;
	private readonly session: AgentSession;
	private readonly changed: () => void;
	private readonly reported = new Set<string>();
	private readonly pending = new Map<number, (value: unknown, error?: string) => void>();
	private seq = 0;
	private socket?: WebSocket;
	private connecting?: Promise<void>;
	private items: TerminalInfo[] = [];
	private results: TerminalCommandResult[] = [];
	private disposed = false;
	lost = false;

	constructor(directory: string, session: AgentSession, changed: () => void) {
		this.session = session;
		this.address = endpoint(directory, session.sessionFile!);
		this.changed = changed;
	}

	get active() { return this.items.filter(item => item.state !== "exited").length; }
	get running() { return this.items.filter(item => item.command?.state === "running").length; }
	get transferable() {
		return !this.connecting && (!this.active || (!this.lost && fs.existsSync(this.session.sessionFile!) && fs.existsSync(`${this.address}.json`)));
	}

	async attach() {
		if (!fs.existsSync(`${this.address}.json`)) {
			this.lost = fs.existsSync(activeMarker(this.session.sessionFile!, this.session.sessionId));
			return;
		}
		await this.connect();
		await this.replaceStaleHost();
	}

	// 宿主进程为保住 PTY 会长期存活，所以它跑的是旧代码。代码比登记文件新、且当前没有
	// 存活终端时，让它退场后重开一个：否则渲染一类的改动永远到不了已有会话。
	private async replaceStaleHost() {
		if (this.active || !this.staleCode() || !this.supportsRetire()) return;
		try {
			await this.request({ kind: "retire" });
		} catch {
			// 旧宿主会把不认识的 retire 当成协议违规直接断开，这不算失败，只是不能重组。
			return;
		}
		this.socket?.close();
		this.socket = undefined;
		// 登记文件消失才算对方真的退场；在那之前直接连会接到半死的 socket。
		for (let attempt = 0; attempt < 30 && fs.existsSync(`${this.address}.json`); attempt++) {
			await new Promise(resolve => setTimeout(resolve, 100));
		}
		if (this.disposed) return;
		try {
			await this.connect();
			this.lost = false;
		} catch {
			this.lost = true;
		}
	}

	private supportsRetire(): boolean {
		try {
			const owner: unknown = JSON.parse(fs.readFileSync(`${this.address}.json`, "utf8"));
			return Value.Check(Owner, owner) && (owner.protocol ?? 0) >= PROTOCOL;
		} catch {
			return false;
		}
	}

	private staleCode(): boolean {
		try {
			const manifest = fs.statSync(`${this.address}.json`).mtimeMs;
			const files = [
				new URL("./terminal-host.mts", import.meta.url),
				new URL("../server/terminal-protocol.mts", import.meta.url),
				new URL(import.meta.resolve("@earendil-works/pi-coding-agent/core/persistent-terminal")),
			];
			return files.some(file => fs.statSync(file).mtimeMs > manifest);
		} catch {
			return false;
		}
	}

	private launch() {
		const session = this.session;
		const owner: Owner = {
			file: session.sessionFile!, sessionId: session.sessionId, cwd: session.sessionManager.getCwd(),
			anchor: session.sessionManager.getLeafId(),
		};
		return new Promise<void>((resolve, reject) => {
			// Keep the host's own crash output: "启动失败" alone cannot be diagnosed later.
			const errors = fs.openSync(path.join(path.dirname(this.address), "host.log"), "a");
			const child = fork(new URL("./terminal-host.mts", import.meta.url), [String(process.ppid)], {
				detached: true, stdio: ["ignore", "ignore", errors, "ipc"],
			});
			fs.closeSync(errors);
			const timeout = setTimeout(() => failed("启动超时"), 20000);
			function failed(reason = "已退出") {
				clearTimeout(timeout);
				reject(new Error(`终端进程启动失败：${reason}`));
			}
			const onError = (error: Error) => failed(error.message);
			const onExit = () => failed();
			child.once("message", message => {
				if (message !== "ready") return failed();
				clearTimeout(timeout);
				child.off("exit", onExit);
				child.unref();
				resolve();
			});
			child.once("error", onError).once("exit", onExit);
			child.send(owner);
		});
	}

	private async connect() {
		// A cold worker can ask for the host from two places at once; one launch must serve both.
		if (!fs.existsSync(`${this.address}.json`)) {
			// No manifest means no peer this worker can verify. A host that died without unlinking
			// leaves its socket file behind, and a fresh host then fails to bind (EADDRINUSE).
			fs.rmSync(this.address, { force: true });
			this.launching ??= this.launch().finally(() => { this.launching = undefined; });
			await this.launching;
		}
		if (this.disposed) throw new Error("会话已关闭");
		await new Promise<void>((resolve, reject) => {
			const socket = new WebSocket(`ws+unix://${this.address}:/`, "pi-terminal-v1", { handshakeTimeout: 5000 });
			this.socket = socket;
			const timer = setTimeout(() => socket.terminate(), 6000);
			let verified = false;
			socket.on("error", () => socket.terminate());
			socket.on("close", () => {
				clearTimeout(timer);
				reject(new Error(interrupted));
				for (const finish of this.pending.values()) finish(undefined, interrupted);
				this.lost = true;
				if (!this.disposed) this.changed();
			});
			socket.on("message", data => {
				// Only our versioned peer in the guardian's private directory writes these frames.
				const frame = JSON.parse(String(data)) as Frame;
				if (frame.kind === "reply") return this.pending.get(frame.seq)?.(frame.value, frame.error);
				if (!verified) {
					const session = this.session;
					if (frame.owner.sessionId !== session.sessionId || frame.owner.file !== session.sessionFile ||
						frame.owner.cwd !== session.sessionManager.getCwd() ||
						(frame.owner.anchor && !session.sessionManager.getBranch().some(entry => entry.id === frame.owner.anchor))) return socket.terminate();
					verified = true;
					clearTimeout(timer);
					this.lost = false;
				}
				// 仍在跑旧代码的 PTY 宿主会把已退出的终端留在 list 里；工作进程一律过滤，
				// 退出即从列表消失（没有协议版本的旧宿主没法 retire，只能在这里拦）。
				this.items = frame.list.filter(item => item.state !== "exited");
				this.results = frame.results.filter(item => !this.reported.has(item.id));
				this.changed();
				resolve();
			});
		});
	}

	private request(op: Operation, signal?: AbortSignal) {
		const socket = this.socket;
		if (this.disposed || !socket || socket.readyState !== WebSocket.OPEN) throw new Error(interrupted);
		signal?.throwIfAborted();
		const seq = ++this.seq;
		return new Promise<unknown>((resolve, reject) => {
			const cancel = () => {
				if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ seq: 0, op: { kind: "cancel", request: seq } }));
				finish(undefined, "Read cancelled");
			};
			const finish = (value: unknown, error?: string) => {
				clearTimeout(timeout);
				signal?.removeEventListener("abort", cancel);
				this.pending.delete(seq);
				if (error) reject(new Error(error));
				else resolve(value);
			};
			const timeout = setTimeout(() => finish(undefined, interrupted), 20000);
			this.pending.set(seq, finish);
			signal?.addEventListener("abort", cancel, { once: true });
			socket.send(JSON.stringify({ seq, op }));
		});
	}

	async open(_sessionId: string, input: { name: string; description: string; cwd: string }, shell?: string, signal?: AbortSignal) {
		if (!this.socket || this.connecting) {
			this.connecting ??= this.connect().finally(() => { this.connecting = undefined; });
			await this.connecting;
		}
		signal?.throwIfAborted();
		return await this.request({ kind: "open", ...input, shell }) as TerminalInfo;
	}

	list(_sessionId: string) { return this.items; }
	status(_sessionId: string, id: string) {
		if (this.lost) throw new Error(interrupted);
		const item = this.items.find(item => item.id === id);
		if (!item) throw new Error("Unknown terminal in this session");
		return item;
	}
	async preview(_sessionId: string, id: string) { return await this.request({ kind: "preview", id }) as string; }
	execute(_sessionId: string, id: string, command: string) { return this.request({ kind: "execute", id, command }); }
	write(_sessionId: string, id: string, data: string) { return this.request({ kind: "write", id, data }); }
	read(_sessionId: string, id: string, offset?: number, waitMs?: number, signal?: AbortSignal) {
		return this.request({ kind: "read", id, offset, waitMs }, signal);
	}
	close(_sessionId: string, id: string) {
		return this.request({ kind: "close", id }).then(value => {
			// 最后一个终端退出后，宿主可能还在跑上一版代码；此时重建不会伤到 PTY。
			if (!this.active) void this.replaceStaleHost().catch(() => {});
			return value;
		});
	}
	async closeAll() {
		for (const item of this.items) if (item.state !== "exited") await this.close(item.sessionId, item.id);
	}
	completions(_sessionId: string) { return this.results; }
	markReported(ids: string[]) {
		const delivered = this.results.filter(result => ids.includes(result.id)).map(result => result.id);
		if (!delivered.length) return;
		for (const id of delivered) this.reported.add(id);
		this.results = this.results.filter(result => !this.reported.has(result.id));
		void this.request({ kind: "reported", ids: delivered }).then(() => {
			// The ordered state frame removing these IDs precedes the acknowledgement.
			for (const id of delivered) this.reported.delete(id);
		}).catch(() => console.error("终端回执未确认，重连时核对历史"));
	}
	detach() {
		this.disposed = true;
		this.socket?.close();
	}
}
