// Private PTY protocol. Each socket belongs to one session and one supervisor lifetime.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { TerminalInfo, TerminalCommandResult } from "@earendil-works/pi-coding-agent/core/persistent-terminal";

export const Owner = Type.Object({
	file: Type.String(), sessionId: Type.String(), cwd: Type.String(), anchor: Type.Union([Type.String(), Type.Null()]),
	// 宿主协议版本：旧宿主不写这个字段，也不会认识 retire；新工作进程据此避开它。
	protocol: Type.Optional(Type.Number()),
});
export type Owner = Static<typeof Owner>;

/** Hosts at this protocol accept the retire operation; older ones close the socket instead. */
export const PROTOCOL = 2;

// Use the supervisor's 0700 temporary directory, not an externally reachable port or a project file.
export function endpoint(directory: string, file: string) {
	return path.join(directory, createHash("sha256").update(file).digest("hex").slice(0, 32) + ".pty");
}

// A zero-byte marker survives a guardian exit. No shell input, output or working paths on disk.
export function activeMarker(file: string, sessionId: string) {
	const key = createHash("sha256");
	for (const part of [process.env.PI_MOBILE_WORKSPACE, process.env.PI_MOBILE_PORT, file, sessionId]) {
		key.update(part ?? "").update("\0");
	}
	return path.join(os.homedir(), ".pi-mobile", "terminals", key.digest("hex"));
}

export function owners(directory: string): Owner[] {
	const result: Owner[] = [];
	for (const name of fs.readdirSync(directory)) {
		if (!/^[a-f0-9]{32}\.pty\.json$/.test(name)) continue;
		const manifest = path.join(directory, name);
		try {
			const owner: unknown = JSON.parse(fs.readFileSync(manifest, "utf8"));
			if (!Value.Check(Owner, owner) || `${endpoint(directory, owner.file)}.json` !== manifest)
				throw new Error("终端会话登记损坏");
			result.push(owner);
		} catch {
			// A host may also retire between readdir and read. Never break all cold starts for one session.
			if (fs.existsSync(manifest)) console.error("跳过损坏的终端会话登记");
		}
	}
	return result;
}

const id = Type.String();
export const Operation = Type.Union([
	Type.Object({ kind: Type.Literal("open"), name: Type.String(), description: Type.String(), cwd: Type.String(), shell: Type.Optional(Type.String()) }),
	Type.Object({ kind: Type.Literal("execute"), id, command: Type.String() }),
	Type.Object({ kind: Type.Literal("write"), id, data: Type.String() }),
	Type.Object({ kind: Type.Literal("read"), id, offset: Type.Optional(Type.Integer({ minimum: 0 })), waitMs: Type.Optional(Type.Integer({ minimum: 0, maximum: 10000 })) }),
	Type.Object({ kind: Type.Literal("cancel"), request: Type.Integer() }),
	Type.Object({ kind: Type.Literal("preview"), id }),
	Type.Object({ kind: Type.Literal("close"), id }),
	Type.Object({ kind: Type.Literal("reported"), ids: Type.Array(id) }),
	// 宿主进程长期存活以保留 PTY；代码更新后由工作进程要求它退场重起，仅在无存活终端时使用。
	Type.Object({ kind: Type.Literal("retire") }),
]);
export type Operation = Static<typeof Operation>;
export const Request = Type.Object({ seq: Type.Integer(), op: Operation });
export type Update = { kind: "state"; owner: Owner; list: TerminalInfo[]; results: TerminalCommandResult[] };
export type Frame = Update | { kind: "reply"; seq: number; value?: unknown; error?: string };
