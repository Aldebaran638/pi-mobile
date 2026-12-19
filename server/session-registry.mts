// Remembers which sessions were open and what stage they were in, so a restart can rebuild them.
import fs from "node:fs";
import path from "node:path";
import type { AgentSession } from "@earendil-works/pi-coding-agent";

export type Phase = "idle" | "generating" | "compacting";

export type SessionRecord = {
	file: string;
	cwd: string;
	leaf: string | null;
	sessionId: string;
	phase: Phase;
	updatedAt: number;
};

type RegistryFile = { version: 1; sessions: SessionRecord[] };

/** One small JSON file per workspace and port; only the owning user can read it. */
export class SessionRegistry {
	private readonly file: string;
	private readonly saved = new Map<string, SessionRecord>();
	/** Monotonic so two sessions opened in the same millisecond still keep a stable order. */
	private last = 0;

	constructor(directory: string, workspace: string, port: number | string) {
		const scope = path.join(directory, "sessions", `${workspace.replace(/[^a-zA-Z0-9]+/g, "-")}-${port}.json`);
		this.file = scope;
		this.load();
	}

	private load() {
		try {
			const raw: unknown = JSON.parse(fs.readFileSync(this.file, "utf8"));
			if (!raw || typeof raw !== "object" || (raw as RegistryFile).version !== 1) return;
			for (const record of (raw as RegistryFile).sessions) {
				// A damaged entry must not resurrect a wrong session.
				if (typeof record?.file === "string" && typeof record.cwd === "string") this.saved.set(record.file, record);
			}
		} catch {
			// Missing or unreadable registry simply starts empty.
		}
	}

	/** Current records, most recently updated first. */
	list(): SessionRecord[] {
		return [...this.saved.values()].sort((a, b) => b.updatedAt - a.updatedAt);
	}

	record(session: AgentSession, phase: Phase): void {
		const file = session.sessionFile;
		if (!file) return;
		this.last = Math.max(Date.now(), this.last + 1);
		this.saved.set(file, {
			file,
			cwd: session.sessionManager.getCwd(),
			leaf: session.sessionManager.getLeafId() ?? null,
			sessionId: session.sessionId,
			phase,
			updatedAt: this.last,
		});
		this.save();
	}

	remove(file: string): void {
		if (!this.saved.delete(file)) return;
		this.save();
	}

	private save() {
		const data: RegistryFile = { version: 1, sessions: this.list() };
		const temporary = `${this.file}.${process.pid}.tmp`;
		try {
			fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
			fs.writeFileSync(temporary, JSON.stringify(data), { mode: 0o600 });
			fs.renameSync(temporary, this.file);
		} catch {
			// Losing one update only costs the next restart some context, never correctness.
			try {
				fs.rmSync(temporary, { force: true });
			} catch {}
		}
	}
}
