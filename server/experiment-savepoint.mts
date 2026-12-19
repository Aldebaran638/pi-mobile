// The experiment savepoint: a consistent snapshot of the working scene, taken at a moment when
// nothing is changing, so it can later be copied into a fresh experiment and restored. It records the
// workspace (the experiment's working directory as a file tree with content hashes), the recoverable
// session branch (the session id, file, message count and leaf so it can be re-opened), the task
// board, the experiment config, the version manifest, and the next boundary (the pause that is holding
// the scene, with its captured input). It also checks the three things that would make the snapshot
// inconsistent: a write in progress, a background terminal still running, and a waiting state
// (a pending pause or message). A savepoint is only consistent when none of those is active.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ExperimentConfig } from "./experiment-config.mts";
import type { PauseBoundary } from "./experiment-pause.mts";

/** A file in the experiment workspace, addressed relative to the working directory. */
export interface SavepointFile {
	/** Path relative to the workspace root, forward-slashed. */
	rel: string;
	size: number;
	/** Hex sha256 of the file content, so a restore can verify it byte-for-byte. */
	sha256: string;
}

/** The workspace part of a savepoint. */
export interface SavepointWorkspace {
	/** The absolute working directory the files are relative to. */
	cwd: string;
	files: SavepointFile[];
}

/** The recoverable session branch: enough to re-open the same conversation. */
export interface SavepointSessionBranch {
	sessionId: string;
	sessionFile: string | undefined;
	messageCount: number;
	/** The session's current leaf id, so a restore can verify it re-opened the same branch. */
	leafId: string | undefined;
}

/** The checks that decide whether a savepoint is consistent. */
export interface SavepointChecks {
	/** True only when nothing is writing, no background terminal is running, and no state is waiting. */
	consistent: boolean;
	/** Files modified within the in-progress window; non-empty means a write may still be landing. */
	inProgressWrites: string[];
	/** Background terminals still attached to the session. */
	backgroundTerminals: string[];
	/** Waiting states: a pending pause boundary and any queued message. */
	waiting: { pauseBoundary: PauseBoundary | undefined; queuedMessages: number };
}

/** A complete, consistent savepoint of the experiment scene. */
export interface Savepoint {
	id: string;
	createdAt: number;
	workspace: SavepointWorkspace;
	session: SavepointSessionBranch;
	taskBoard: unknown;
	config: ExperimentConfig;
	versions: Record<string, string | undefined> & { unknown: string[] };
	nextBoundary: { boundary: PauseBoundary | undefined; scene: unknown | undefined };
	checks: SavepointChecks;
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", ".turbo", ".cache"]);

/** Walk a directory and return its files as relative paths with size and content hash. */
export function scanWorkspace(cwd: string): SavepointWorkspace {
	const files: SavepointFile[] = [];
	const walk = (dir: string) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			if (entry.isDirectory()) {
				if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
			} else if (entry.isFile()) {
				const full = path.join(dir, entry.name);
				const rel = path.relative(cwd, full).split(path.sep).join("/");
				files.push({ rel, size: fs.statSync(full).size, sha256: createHash("sha256").update(fs.readFileSync(full)).digest("hex") });
			}
		}
	};
	walk(cwd);
	files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
	return { cwd, files };
}

export interface SavepointInputs {
	workspace: SavepointWorkspace;
	session: SavepointSessionBranch;
	taskBoard: unknown;
	config: ExperimentConfig;
	versions: Savepoint["versions"];
	nextBoundary: { boundary: PauseBoundary | undefined; scene: unknown | undefined };
	/** Files currently being written (relative paths). */
	inProgressWrites: string[];
	/** Background terminals attached to the session. */
	backgroundTerminals: string[];
	queuedMessages: number;
	createdAt?: number;
	id?: string;
}

/**
 * Assemble a savepoint from its parts and compute the consistency checks. The savepoint is consistent
 * only when there is no write in progress, no background terminal running, and no waiting state.
 */
export function createSavepoint(inputs: SavepointInputs): Savepoint {
	const consistent =
		inputs.inProgressWrites.length === 0 &&
		inputs.backgroundTerminals.length === 0 &&
		inputs.nextBoundary.boundary === undefined &&
		inputs.queuedMessages === 0;
	return {
		id: inputs.id ?? `savepoint-${inputs.createdAt ?? Date.now()}`,
		createdAt: inputs.createdAt ?? Date.now(),
		workspace: inputs.workspace,
		session: inputs.session,
		taskBoard: inputs.taskBoard,
		config: inputs.config,
		versions: inputs.versions,
		nextBoundary: inputs.nextBoundary,
		checks: {
			consistent,
			inProgressWrites: [...inputs.inProgressWrites],
			backgroundTerminals: [...inputs.backgroundTerminals],
			waiting: { pauseBoundary: inputs.nextBoundary.boundary, queuedMessages: inputs.queuedMessages },
		},
	};
}

/**
 * The files in a workspace whose content hash differs from a previous savepoint's, so a restore can
 * show exactly what changed between two scenes. A file present in only one of the two is reported too.
 */
export function diffWorkspace(a: SavepointWorkspace, b: SavepointWorkspace): { added: string[]; removed: string[]; changed: string[] } {
	const amap = new Map(a.files.map((f) => [f.rel, f.sha256]));
	const bmap = new Map(b.files.map((f) => [f.rel, f.sha256]));
	const added: string[] = [];
	const removed: string[] = [];
	const changed: string[] = [];
	for (const [rel, hash] of bmap) if (!amap.has(rel)) added.push(rel);
	for (const [rel, hash] of amap) if (!bmap.has(rel)) removed.push(rel);
	for (const [rel, hash] of bmap) {
		const prev = amap.get(rel);
		if (prev && prev !== hash) changed.push(rel);
	}
	added.sort();
	removed.sort();
	changed.sort();
	return { added, removed, changed };
}

/**
 * The minimum of a live session needed to capture a savepoint: its working directory, its identity,
 * and the in-flight signals that decide whether the scene is currently changing.
 */
export interface SavepointSession {
	sessionId: string;
	sessionFile: string | undefined;
	messages: unknown[];
	isIdle: boolean;
	isStreaming: boolean;
	isCompacting: boolean;
	isRetrying: boolean;
	isBashRunning: boolean;
	hasPendingBashMessages: boolean;
	pendingMessageCount: number;
	sessionManager: { getCwd(): string; getLeafId(): string | undefined };
}

export interface CaptureInputs {
	session: SavepointSession;
	/** The pause boundary holding the scene, if any. */
	pauseBoundary: PauseBoundary | undefined;
	/** The input the pause is holding, if any. */
	pauseScene: unknown;
	taskBoard: unknown;
	config: ExperimentConfig;
	versions: Savepoint["versions"];
}

/**
 * Capture a savepoint from a live session. The scene is only consistent when the session is idle (no
 * generation, compaction, retry or background terminal in flight) and no pause or message is waiting;
 * anything in flight is reported so the caller knows the snapshot is not a safe restore point yet.
 */
export function captureSavepoint(inputs: CaptureInputs): Savepoint {
	const { session } = inputs;
	const cwd = session.sessionManager.getCwd();
	const inProgressWrites: string[] = [];
	if (session.isStreaming) inProgressWrites.push("模型生成中");
	if (session.isCompacting) inProgressWrites.push("上下文压缩中");
	if (session.isRetrying) inProgressWrites.push("重试中");
	const backgroundTerminals: string[] = [];
	if (session.isBashRunning) backgroundTerminals.push("bash");
	if (session.hasPendingBashMessages) backgroundTerminals.push("bash-queued");
	return createSavepoint({
		workspace: scanWorkspace(cwd),
		session: {
			sessionId: session.sessionId,
			sessionFile: session.sessionFile,
			messageCount: session.messages.length,
			leafId: session.sessionManager.getLeafId(),
		},
		taskBoard: inputs.taskBoard,
		config: inputs.config,
		versions: inputs.versions,
		nextBoundary: { boundary: inputs.pauseBoundary, scene: inputs.pauseScene },
		inProgressWrites,
		backgroundTerminals,
		queuedMessages: session.pendingMessageCount,
	});
}
