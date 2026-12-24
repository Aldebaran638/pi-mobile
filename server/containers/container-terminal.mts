// 容器会话的持久终端：在容器内起一个 shell，由 Mobile 服务端保持进程，手机可执行、
// 查看输出、中断、关闭，离开聊天后重进仍能接回。接口对齐协作层终端
// （startTask/previewTerminal/writeTerminal/interruptTerminal/closeTerminal），
// 手机终端面板不改。容器 Pi RPC 没有终端命令，这里直接用 docker exec 起容器内 shell。
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";

export interface ContainerTerminalInfo {
	id: string;
	name: string;
	description: string;
	state: "open" | "exited";
	exitCode?: number;
	command?: { state: "running" | "finished"; command: string; exitCode?: number };
}

export interface ContainerTerminalPreview {
	ok: boolean;
	error?: string;
	text?: string;
	state?: string;
	commandState?: string;
	exitCode?: number;
	command?: string;
}

interface Entry {
	proc: ChildProcess;
	id: string;
	name: string;
	description: string;
	output: string;
	state: "open" | "exited";
	exitCode?: number;
	command?: { state: "running" | "finished"; command: string; exitCode?: number };
}

export class ContainerTerminal {
	private readonly container: string;
	private readonly entries = new Map<string, Entry>();
	private readonly maxOutput = 512 * 1024; // 保留最后 512KB，防止长输出撑爆内存

	constructor(container = "pi-mobile-dev") {
		this.container = container;
	}

	list(): ContainerTerminalInfo[] {
		const result: ContainerTerminalInfo[] = [];
		for (const entry of this.entries.values()) {
			result.push({
				id: entry.id, name: entry.name, description: entry.description, state: entry.state,
				exitCode: entry.exitCode, command: entry.command,
			});
		}
		return result;
	}

	async startTask(name: string, description: string, command: string): Promise<{
		ok: boolean; error?: string; id?: string; state?: string;
	}> {
		if (!name?.trim()) return { ok: false, error: "终端名必填" };
		if (!description?.trim()) return { ok: false, error: "终端描述必填" };
		if (!command?.trim()) return { ok: false, error: "命令必填" };
		const id = crypto.randomUUID();
		// -i 保持 stdin 打开；不加 -t（管道下 -t 会报 not a TTY）。Ctrl+C 用 \x03 送达。
		const proc = spawn("docker", ["exec", "-i", this.container, "bash", "--norc", "--noprofile"], {
			stdio: ["pipe", "pipe", "pipe"],
		});
		const entry: Entry = {
			proc, id, name: name.trim(), description: description.trim(),
			output: "", state: "open", command: { state: "running", command: command.trim() },
		};
		this.entries.set(id, entry);
		const onData = (chunk: Buffer) => {
			entry.output += chunk.toString();
			if (entry.output.length > this.maxOutput) entry.output = entry.output.slice(-this.maxOutput);
		};
		proc.stdout?.on("data", onData);
		proc.stderr?.on("data", onData);
		proc.on("error", error => {
			entry.output += `\n[终端启动失败] ${error.message}\n`;
			entry.state = "exited";
			entry.exitCode = 1;
			if (entry.command) { entry.command.state = "finished"; entry.command.exitCode = 1; }
			// 退出即移除：跟关闭一样，列表里不再留已退出的壳。
			this.entries.delete(id);
		});
		proc.on("exit", code => {
			entry.state = "exited";
			entry.exitCode = code ?? 0;
			if (entry.command && entry.command.state === "running") {
				entry.command.state = "finished";
				entry.command.exitCode = code ?? 0;
			}
			// 退出即移除：跟关闭一样，列表里不再留已退出的壳。
			this.entries.delete(id);
		});
		proc.stdin?.write(`${command.trim()}\n`);
		return { ok: true, id, state: "open" };
	}

	async previewTerminal(id: string): Promise<ContainerTerminalPreview> {
		const entry = this.entries.get(id);
		if (!entry) return { ok: false, error: "Unknown terminal in this session" };
		return {
			ok: true,
			text: entry.output,
			state: entry.state,
			commandState: entry.command?.state,
			exitCode: entry.command?.state === "finished" ? entry.command.exitCode : entry.state === "exited" ? entry.exitCode : undefined,
			command: entry.command?.command,
		};
	}

	async writeTerminal(id: string, data: string): Promise<{ ok: boolean; error?: string }> {
		const entry = this.entries.get(id);
		if (!entry) return { ok: false, error: "Unknown terminal in this session" };
		if (entry.state !== "open") return { ok: false, error: `终端已${entry.state === "exited" ? "退出" : entry.state}` };
		try { entry.proc.stdin?.write(data); return { ok: true }; }
		catch (error) { return { ok: false, error: String(error) }; }
	}

	async interruptTerminal(id: string): Promise<{ ok: boolean; error?: string }> {
		const entry = this.entries.get(id);
		if (!entry) return { ok: false, error: "Unknown terminal in this session" };
		if (entry.state !== "open") return { ok: false, error: `终端已${entry.state === "exited" ? "退出" : entry.state}` };
		try { entry.proc.stdin?.write("\x03"); return { ok: true }; }
		catch (error) { return { ok: false, error: String(error) }; }
	}

	async closeTerminal(id: string): Promise<{ ok: boolean; error?: string }> {
		const entry = this.entries.get(id);
		if (!entry) return { ok: false, error: "Unknown terminal in this session" };
		try { entry.proc.kill("SIGTERM"); } catch { /* 已退出 */ }
		this.entries.delete(id);
		return { ok: true };
	}

	closeAll(): void {
		for (const entry of this.entries.values()) {
			try { entry.proc.kill("SIGTERM"); } catch { /* 已退出 */ }
		}
		this.entries.clear();
	}
}
