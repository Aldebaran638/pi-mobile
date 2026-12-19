// Verify the repeat queue: runs start serially (one active at a time, the next only after the active
// stops); each run's working directory is restored from the savepoint and verified before it runs (a
// gap fails the run, it is not started); runs are isolated (each has its own working directory and
// terminal); each run records its id, version, request count and stop reason; a reconnect re-reads the
// state without starting a new run.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { RepeatQueue } from "../server/experiment-repeat.mts";
import { SavepointStore } from "../server/experiment-restore.mts";
import type { SavepointWorkspace } from "../server/experiment-savepoint.mts";

function hash(data: Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

function makeStoreAndWorkspace(root: string): { store: SavepointStore; ws: SavepointWorkspace } {
	const store = new SavepointStore(root);
	const src = fs.mkdtempSync(path.join(os.tmpdir(), "repeat-src-"));
	fs.mkdirSync(path.join(src, "src"), { recursive: true });
	fs.writeFileSync(path.join(src, "main.js"), "console.log('run');\n");
	fs.writeFileSync(path.join(src, "src", "lib.js"), "export const lib = 1;\n");
	const mainHash = hash(fs.readFileSync(path.join(src, "main.js")));
	const libHash = hash(fs.readFileSync(path.join(src, "src", "lib.js")));
	store.save("main.js", fs.readFileSync(path.join(src, "main.js")));
	store.save("src/lib.js", fs.readFileSync(path.join(src, "src", "lib.js")));
	const ws: SavepointWorkspace = {
		cwd: src,
		files: [
			{ rel: "main.js", size: 21, sha256: mainHash },
			{ rel: "src/lib.js", size: 22, sha256: libHash },
		],
	};
	fs.rmSync(src, { recursive: true, force: true });
	return { store, ws };
}

// Runs start serially and each gets its own verified, isolated working directory and terminal.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "repeat-serial-"));
	const { store, ws } = makeStoreAndWorkspace(root);
	const queue = new RepeatQueue({ savepoint: ws, store, root: path.join(root, "runs"), savepointId: "sp-1", version: "v1" });
	const [firstId, secondId] = queue.enqueue(2);

	const first = queue.startNext();
	assert.equal(first?.id, firstId, "the first enqueued run starts");
	assert.equal(first?.status, "running");
	assert.ok(first?.workingDir, "the run has an isolated working directory");
	assert.equal(first?.terminalId, `terminal-${firstId}`, "the run has its own terminal");
	assert.equal(fs.readFileSync(path.join(first!.workingDir!, "main.js"), "utf8"), "console.log('run');\n", "the working directory holds the verified savepoint content");
	assert.equal(queue.startNext(), undefined, "a second run does not start while the first is active");
	assert.equal(queue.reconnect().activeRunId, firstId, "a reconnect re-attaches to the active run, it does not start a new one");

	queue.markRequest();
	queue.markRequest();
	const stopped = queue.stop("loop detected");
	assert.equal(stopped?.id, firstId);
	assert.equal(stopped?.stopReason, "loop detected", "the stop reason is recorded");
	assert.equal(stopped?.requestCount, 2, "the run's request count is recorded");

	const second = queue.startNext();
	assert.equal(second?.id, secondId, "the next run starts only after the active one stopped");
	assert.notEqual(second?.workingDir, first?.workingDir, "each run has its own working directory");
	assert.equal(fs.readFileSync(path.join(second!.workingDir!, "src", "lib.js"), "utf8"), "export const lib = 1;\n", "the second run's copy is verified too");
	fs.rmSync(root, { recursive: true, force: true });
}

// A run whose savepoint has a gap is failed, not started, so a wrong starting point is never run.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "repeat-gap-"));
	const store = new SavepointStore(root);
	// Record a file whose blob is never stored, so the restore has a gap.
	const ws: SavepointWorkspace = { cwd: "/tmp/x", files: [
		{ rel: "ghost.js", size: 1, sha256: hash(Buffer.from("never stored")) },
	] };
	const queue = new RepeatQueue({ savepoint: ws, store, root: path.join(root, "runs"), savepointId: "sp-2", version: "v2" });
	queue.enqueue(1);
	const run = queue.startNext();
	assert.equal(run?.status, "failed", "a run with a gap is failed");
	assert.ok(run?.stopReason?.includes("起点核对失败"), "the failure names the starting-point check");
	assert.equal(queue.status().activeRunId, undefined, "a failed run is not active");
	fs.rmSync(root, { recursive: true, force: true });
}

// Enqueueing and reconnecting never start a run on their own; only an explicit startNext does.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "repeat-reconnect-"));
	const { store, ws } = makeStoreAndWorkspace(root);
	const queue = new RepeatQueue({ savepoint: ws, store, root: path.join(root, "runs"), savepointId: "sp-3", version: "v3" });
	queue.enqueue(3);
	assert.equal(queue.reconnect().activeRunId, undefined, "reconnecting does not start a run");
	assert.equal(queue.status().pendingCount, 3, "all runs are still pending before an explicit start");
	queue.startNext();
	assert.equal(queue.reconnect().activeRunId, "run-1", "after an explicit start, reconnect re-attaches to it");
	fs.rmSync(root, { recursive: true, force: true });
}

console.log("PASS experiment repeat: serial runs, verified isolated starting point, run record, reconnect is idempotent");
