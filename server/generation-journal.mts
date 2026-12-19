// One private, append-only record per live model request. Never persist thinking or tool inputs here.
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { AgentSession, AgentSessionEvent } from "@earendil-works/pi-coding-agent";

const Header = Type.Object({
	version: Type.Literal(1), phase: Type.Literal("generation"), ticket: Type.String(),
	file: Type.String(), sessionId: Type.String(), cwd: Type.String(), leaf: Type.String(),
	provider: Type.String(), model: Type.String(), thinkingLevel: Type.String(),
	size: Type.Integer(), modified: Type.Number(),
}, { additionalProperties: false });
const Fragment = Type.Tuple([Type.Integer({ minimum: 0 }), Type.Union([Type.Literal("append"), Type.Literal("replace")]), Type.String()]);
export type Generation = Static<typeof Header>;

interface Writer {
	file: string;
	fd: number;
	signal: AbortSignal;
	stop: () => void;
}

function name(file: string) {
	return `${createHash("sha256").update(file).digest("hex")}.jsonl`;
}

export class GenerationJournal {
	private readonly directory: string;
	private readonly sessions: string;
	private readonly writers = new WeakMap<AgentSession, Writer>();
	private readonly warn: (session: AgentSession) => void;

	constructor(root: string, workspace: string, port: number, agentDir: string, warn: (session: AgentSession) => void) {
		const scope = createHash("sha256").update(workspace).update("\0").update(String(port)).update("\0").update(agentDir).digest("hex");
		this.directory = path.join(root, "generations", scope);
		this.sessions = path.resolve(agentDir, "sessions") + path.sep;
		this.warn = warn;
	}

	begin(session: AgentSession, signal: AbortSignal) {
		const file = session.sessionFile;
		const leaf = session.sessionManager.getLeafId();
		if (!file || !file.startsWith(this.sessions) || !leaf || !session.model || signal.aborted) return;
		this.end(session);
		const target = path.join(this.directory, name(file));
		const ticket = randomUUID();
		const tmp = `${target}.${ticket}.tmp`;
		let fd: number | undefined;
		try {
			const stat = fs.statSync(file);
			const header: Generation = {
				version: 1, phase: "generation", ticket, file, sessionId: session.sessionId,
				cwd: session.sessionManager.getCwd(), leaf, provider: session.model.provider,
				model: session.model.id, thinkingLevel: session.thinkingLevel, size: stat.size, modified: stat.mtimeMs,
			};
			fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
			fd = fs.openSync(tmp, "wx", 0o600);
			fs.writeFileSync(fd, `${JSON.stringify(header)}\n`);
			fs.renameSync(tmp, target);
			const stop = () => this.end(session);
			this.writers.set(session, { file: target, fd, signal, stop });
			signal.addEventListener("abort", stop, { once: true });
		} catch {
			if (fd !== undefined) try { fs.closeSync(fd); } catch {}
			try { fs.rmSync(tmp, { force: true }); } catch {}
			this.warn(session);
		}
	}

	observe(session: AgentSession, event: AgentSessionEvent) {
		const writer = this.writers.get(session);
		if (!writer) return;
		if (event.type === "message_end" || event.type === "agent_settled" || event.type === "tool_execution_start" ||
			event.type === "queue_update" || event.type === "compaction_start") return this.end(session);
		if (event.type !== "message_update") return;
		const update = event.assistantMessageEvent;
		if (update.type === "toolcall_start" || update.type === "toolcall_delta" || update.type === "toolcall_end")
			return this.end(session);
		if (update.type !== "text_delta" && update.type !== "text_end") return;
		// Append before broadcasting the delta. A text_end can correct previously streamed content.
		const fragment = update.type === "text_delta" ? [update.contentIndex, "append", update.delta]
			: [update.contentIndex, "replace", update.content];
		try {
			fs.writeFileSync(writer.fd, `${JSON.stringify(fragment)}\n`);
		} catch {
			this.end(session);
			this.warn(session);
		}
	}

	end(session: AgentSession) {
		const writer = this.writers.get(session);
		if (!writer) return;
		this.writers.delete(session);
		writer.signal.removeEventListener("abort", writer.stop);
		try {
			fs.unlinkSync(writer.file);
		} catch {
			// Invalidate the contents even when the containing directory became read-only.
			try { fs.ftruncateSync(writer.fd); } catch {}
			this.warn(session);
		} finally {
			try { fs.closeSync(writer.fd); } catch { this.warn(session); }
		}
	}

	pending() {
		try {
			return fs.readdirSync(this.directory).filter(file => /^[a-f0-9]{64}\.jsonl$/.test(file));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("无法读取生成恢复目录");
			return [];
		}
	}

	// Only the active worker may scan. Never infer authority to run from an unfinished conversation alone.
	async recover(files: string[], prepare: (point: Generation) => Promise<AgentSession>, resume: (session: AgentSession, point: Generation, text: string) => void) {
		for (const file of files) {
			const target = path.join(this.directory, file);
			const held = `${target}.${randomUUID()}.held`;
			let claimed = false;
			try {
				const { point, text } = this.read(target, file);
				// Loading the runtime and extensions may take time. Keep the record eligible if we
				// crash during that work, then disarm it before starting a turn. A fresh request
				// registers its own position, so never unlink the original path after dispatch.
				const session = await prepare(point);
				fs.renameSync(target, held);
				claimed = true;
				resume(session, point, text);
			} catch {
				if (!claimed) try { fs.renameSync(target, held); } catch {}
				console.error("生成恢复记录无法核实，未自动接续该会话");
				continue;
			}
			try { fs.unlinkSync(held); } catch { console.error("无法清理已接续的生成记录"); }
		}
	}

	private read(target: string, file: string) {
		if (!fs.lstatSync(target).isFile()) throw new Error("Not a generation record");
		const lines = fs.readFileSync(target, "utf8").split("\n");
		if (lines.pop() !== "") throw new Error("Incomplete record");
		const point: unknown = JSON.parse(lines.shift()!);
		if (!Value.Check(Header, point) || name(point.file) !== file || !path.resolve(point.file).startsWith(this.sessions) ||
			!point.file.endsWith(".jsonl") || fs.realpathSync(point.file) !== point.file) throw new Error("Invalid record");
		const parts = new Map<number, string>();
		for (const line of lines) {
			const part: unknown = JSON.parse(line);
			if (!Value.Check(Fragment, part)) throw new Error("Invalid text fragment");
			const [index, op, text] = part;
			parts.set(index, op === "append" ? (parts.get(index) ?? "") + text : text);
		}
		const text = [...parts.keys()].sort((a, b) => a - b).map(index => parts.get(index)).join("\n");
		return { point, text };
	}
}
