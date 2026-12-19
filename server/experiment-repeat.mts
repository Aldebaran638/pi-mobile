// The experiment repeat queue: run the same saved scene several times, serially, so each run starts
// from a verified, isolated copy of the savepoint and nothing leaks between runs. Before a run starts,
// its working directory is restored from the savepoint and verified (every file present and its hash
// matching); a run that cannot be verified does not start. Each run is isolated: it has its own working
// directory and its own terminal, so one run's files and terminal never affect the next. Every run is
// recorded with its id, the version it started under, how many model requests it made, and why it
// stopped. The queue is server-side and serial, so a client reconnecting re-attaches to the current
// state without starting a new run.
import fs from "node:fs";
import path from "node:path";
import type { SavepointWorkspace } from "./experiment-savepoint.mts";
import { SavepointStore, restoreSavepoint, verifySavepoint } from "./experiment-restore.mts";
import type { RestoreGap } from "./experiment-restore.mts";

/** The lifecycle of one run in the queue. */
export type RunStatus = "pending" | "running" | "stopped" | "failed";

/** One run's record, kept so a later analysis can replay it. */
export interface RunRecord {
	id: string;
	/** The savepoint this run started from. */
	savepointId: string;
	/** The version manifest string the run started under. */
	version: string;
	status: RunStatus;
	/** Why the run stopped, set when it is stopped or failed. */
	stopReason?: string;
	/** The model requests this run made. */
	requestCount: number;
	/** The isolated working directory this run used. */
	workingDir: string | undefined;
	/** The terminal attached to this run, so it is isolated from other runs. */
	terminalId: string | undefined;
	startedAt?: number;
	stoppedAt?: number;
}

/** The whole queue's state, what a reconnecting client re-attaches to. */
export interface RepeatQueueState {
	savepointId: string;
	runs: RunRecord[];
	activeRunId: string | undefined;
	pendingCount: number;
}

export interface RepeatQueueOptions {
	savepoint: SavepointWorkspace;
	store: SavepointStore;
	/** Where to create each run's isolated working directory. */
	root: string;
	/** The savepoint's id, recorded on each run. */
	savepointId: string;
	/** The version manifest string to record on each run. */
	version: string;
	now?: () => number;
}

/**
 * A serial queue of runs, each restored from the same savepoint into its own verified, isolated
 * working directory. Only one run is active at a time; the next starts only after the active one stops.
 * A reconnect re-reads the state, it never enqueues or starts a run on its own.
 */
export class RepeatQueue {
	private readonly savepoint: SavepointWorkspace;
	private readonly store: SavepointStore;
	private readonly root: string;
	private readonly savepointId: string;
	private readonly version: string;
	private readonly now: () => number;
	private runs: RunRecord[] = [];
	private counter = 0;

	constructor(options: RepeatQueueOptions) {
		this.savepoint = options.savepoint;
		this.store = options.store;
		this.root = options.root;
		this.savepointId = options.savepointId;
		this.version = options.version;
		this.now = options.now ?? Date.now;
	}

	/** Enqueue runs to be started serially. They stay pending until startNext is called. */
	enqueue(count: number): string[] {
		const ids: string[] = [];
		for (let i = 0; i < count; i++) {
			this.counter += 1;
			this.runs.push({
				id: `run-${this.counter}`,
				savepointId: this.savepointId,
				version: this.version,
				status: "pending",
				requestCount: 0,
				workingDir: undefined,
				terminalId: undefined,
			});
			ids.push(this.runs.at(-1)!.id);
		}
		return ids;
	}

	get activeRun(): RunRecord | undefined {
		return this.runs.find((r) => r.status === "running");
	}

	/**
	 * Start the next pending run, if none is active. The run's working directory is restored from the
	 * savepoint and verified before the run is marked running; if the restore has any gap, the run is
	 * marked failed with the gap and not started, so a wrong starting point is never run.
	 */
	startNext(): RunRecord | undefined {
		if (this.activeRun) return undefined; // serial: one run at a time
		const run = this.runs.find((r) => r.status === "pending");
		if (!run) return undefined;
		const workingDir = path.join(this.root, run.id);
		const result = restoreSavepoint(this.savepoint, this.store, workingDir);
		if (result.gaps.length > 0) {
			run.status = "failed";
			run.stopReason = `起点核对失败：${result.gaps.map((g: RestoreGap) => `${g.rel} ${g.reason}`).join(", ")}`;
			run.stoppedAt = this.now();
			return run;
		}
		run.status = "running";
		run.workingDir = workingDir;
		run.terminalId = `terminal-${run.id}`;
		run.startedAt = this.now();
		return run;
	}

	/** Record a model request made by the active run. */
	markRequest(): void {
		const run = this.activeRun;
		if (run) run.requestCount += 1;
	}

	/** Stop the active run with a reason; the next run may then start. */
	stop(reason: string): RunRecord | undefined {
		const run = this.activeRun;
		if (!run) return undefined;
		run.status = "stopped";
		run.stopReason = reason;
		run.stoppedAt = this.now();
		return run;
	}

	/** The current queue state, what a reconnecting client re-attaches to. */
	status(): RepeatQueueState {
		return {
			savepointId: this.savepointId,
			runs: this.runs.map((r) => ({ ...r })),
			activeRunId: this.activeRun?.id,
			pendingCount: this.runs.filter((r) => r.status === "pending").length,
		};
	}

	/**
	 * A client reconnecting re-reads the state; it does not enqueue or start a run, so the same run is
	 * never launched twice by a reconnect.
	 */
	reconnect(): RepeatQueueState {
		return this.status();
	}
}
