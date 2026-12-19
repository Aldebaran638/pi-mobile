// Verify the experiment savepoint: scanWorkspace walks the tree (skipping node_modules/.git) and
// records each file's relative path, size and content hash; createSavepoint assembles the six parts and
// reports consistency only when nothing is writing, running or waiting; diffWorkspace shows exactly
// which files were added, removed or changed between two scenes.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { scanWorkspace, createSavepoint, diffWorkspace, captureSavepoint, type SavepointWorkspace, type SavepointSession } from "../server/experiment-savepoint.mts";
import type { ExperimentConfig } from "../server/experiment-config.mts";

const config: ExperimentConfig = {
	model: { provider: "stub", id: "probe", reasoning: false },
	thinkingLevel: "off",
	availableModels: [],
	tools: { registered: ["bash"], active: ["bash"], protected: [] },
};
const versions = { piCodingAgent: "1.7.0", piMobile: "0.1.0", unknown: [] };

function makeTree(root: string) {
	fs.mkdirSync(path.join(root, "src"), { recursive: true });
	fs.mkdirSync(path.join(root, "node_modules", "junk"), { recursive: true });
	fs.mkdirSync(path.join(root, ".git"), { recursive: true });
	fs.writeFileSync(path.join(root, "src", "cart.js"), "export const cart = {};\n");
	fs.writeFileSync(path.join(root, "readme.md"), "# demo\n");
	fs.writeFileSync(path.join(root, "node_modules", "junk", "skip.js"), "should not appear\n");
	fs.writeFileSync(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
}

// scanWorkspace records only the project files, sorted, each with a correct sha256.
{
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-scan-"));
	makeTree(root);
	const ws = scanWorkspace(root);
	assert.deepEqual(ws.files.map((f) => f.rel), ["readme.md", "src/cart.js"], "node_modules and .git are skipped, sorted by rel");
	const cart = ws.files.find((f) => f.rel === "src/cart.js")!;
	assert.equal(cart.sha256, createHash("sha256").update("export const cart = {};\n").digest("hex"), "the content hash matches the file");
	assert.ok(cart.size > 0);
	fs.rmSync(root, { recursive: true, force: true });
}

// createSavepoint assembles all six parts and is consistent when nothing is active.
{
	const ws: SavepointWorkspace = { cwd: "/tmp/x", files: [{ rel: "a.txt", size: 1, sha256: "aa" }] };
	const sp = createSavepoint({
		workspace: ws,
		session: { sessionId: "s1", sessionFile: "/tmp/x/s1.jsonl", messageCount: 3, leafId: "leaf-1" },
		taskBoard: { revision: "r1", mode: "off" },
		config,
		versions,
		nextBoundary: { boundary: undefined, scene: undefined },
		inProgressWrites: [],
		backgroundTerminals: [],
		queuedMessages: 0,
		createdAt: 1000,
	});
	assert.equal(sp.session.messageCount, 3, "the session branch is recorded");
	assert.equal(sp.taskBoard && (sp.taskBoard as { revision: string }).revision, "r1", "the task board is recorded");
	assert.equal(sp.config.model.id, "probe", "the config is recorded");
	assert.equal(sp.versions.piCodingAgent, "1.7.0", "the versions are recorded");
	assert.equal(sp.workspace.files.length, 1, "the workspace is recorded");
	assert.equal(sp.checks.consistent, true, "no write, terminal or waiting state, so consistent");
}

// A savepoint is inconsistent when a write is in progress, a terminal runs, or a pause/message waits.
{
	const base = {
		workspace: { cwd: "/tmp/x", files: [] } as SavepointWorkspace,
		session: { sessionId: "s", sessionFile: undefined, messageCount: 0, leafId: undefined },
		taskBoard: {},
		config,
		versions,
		inProgressWrites: [] as string[],
		backgroundTerminals: [] as string[],
		queuedMessages: 0,
		nextBoundary: { boundary: undefined as never, scene: undefined },
	};
	assert.equal(createSavepoint({ ...base }).checks.consistent, true, "baseline is consistent");
	assert.equal(createSavepoint({ ...base, inProgressWrites: ["src/cart.js"] }).checks.consistent, false, "a write in progress breaks consistency");
	assert.equal(createSavepoint({ ...base, backgroundTerminals: ["term-1"] }).checks.consistent, false, "a running terminal breaks consistency");
	assert.equal(createSavepoint({ ...base, nextBoundary: { boundary: "send", scene: {} } }).checks.consistent, false, "a pending pause breaks consistency");
	assert.equal(createSavepoint({ ...base, queuedMessages: 1 }).checks.consistent, false, "a queued message breaks consistency");
}

// diffWorkspace reports added, removed and changed files between two scenes.
{
	const a: SavepointWorkspace = { cwd: "/tmp/x", files: [
		{ rel: "same.txt", size: 1, sha256: "s1" },
		{ rel: "changed.txt", size: 1, sha256: "c1" },
		{ rel: "removed.txt", size: 1, sha256: "r1" },
	] };
	const b: SavepointWorkspace = { cwd: "/tmp/x", files: [
		{ rel: "same.txt", size: 1, sha256: "s1" },
		{ rel: "changed.txt", size: 2, sha256: "c2" },
		{ rel: "added.txt", size: 1, sha256: "a1" },
	] };
	assert.deepEqual(diffWorkspace(a, b), { added: ["added.txt"], removed: ["removed.txt"], changed: ["changed.txt"] });
}

// captureSavepoint gathers the six parts from a live session; an idle session with nothing waiting is consistent.
{
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "savepoint-capture-"));
	fs.writeFileSync(path.join(cwd, "main.js"), "console.log(1);\n");
	const base: SavepointSession = {
		sessionId: "sess-1",
		sessionFile: path.join(cwd, "sess-1.jsonl"),
		messages: [{ role: "user" }, { role: "assistant" }],
		isIdle: true,
		isStreaming: false,
		isCompacting: false,
		isRetrying: false,
		isBashRunning: false,
		hasPendingBashMessages: false,
		pendingMessageCount: 0,
		sessionManager: { getCwd: () => cwd, getLeafId: () => "leaf-9" },
	};
	const sp = captureSavepoint({
		session: base,
		pauseBoundary: undefined,
		pauseScene: undefined,
		taskBoard: { revision: "r9", mode: "off" },
		config,
		versions,
	});
	assert.equal(sp.checks.consistent, true, "an idle session with nothing waiting is a consistent savepoint");
	assert.equal(sp.workspace.files.find((f) => f.rel === "main.js")?.sha256, createHash("sha256").update("console.log(1);\n").digest("hex"), "the workspace was scanned from the session cwd");
	assert.equal(sp.session.messageCount, 2, "the session branch records the message count");
	assert.equal(sp.session.leafId, "leaf-9", "the session branch records the leaf id");
	assert.equal(sp.checks.waiting.queuedMessages, 0);

	// A streaming session is not a safe restore point: the capture reports the in-flight state.
	const busy = captureSavepoint({
		session: { ...base, isIdle: false, isStreaming: true },
		pauseBoundary: undefined,
		pauseScene: undefined,
		taskBoard: {},
		config,
		versions,
	});
	assert.equal(busy.checks.consistent, false, "a streaming session is not consistent");
	assert.ok(busy.checks.inProgressWrites.includes("模型生成中"), "the in-flight generation is reported");

	// A running background terminal and a pending pause each break consistency and are reported.
	const withTerm = captureSavepoint({
		session: { ...base, isBashRunning: true },
		pauseBoundary: undefined,
		pauseScene: undefined,
		taskBoard: {},
		config,
		versions,
	});
	assert.equal(withTerm.checks.consistent, false);
	assert.deepEqual(withTerm.checks.backgroundTerminals, ["bash"], "the running terminal is reported");
	const withPause = captureSavepoint({
		session: base,
		pauseBoundary: "send",
		pauseScene: { prompt: "held" },
		taskBoard: {},
		config,
		versions,
	});
	assert.equal(withPause.checks.consistent, false);
	assert.equal(withPause.nextBoundary.boundary, "send", "the holding pause boundary is recorded");
	assert.deepEqual(withPause.nextBoundary.scene, { prompt: "held" }, "the held scene is recorded");
	fs.rmSync(cwd, { recursive: true, force: true });
}

console.log("PASS experiment savepoint: workspace scan skips deps, six parts assembled, consistency checks, workspace diff, live capture");
