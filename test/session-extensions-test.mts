// Three real extensions loaded from a project: one only watches, one rewrites the call, one blocks it.
// The view must report what each actually registered, in the order they were loaded.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { listSessionTools } from "../server/session-tools.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-ext-"));
const agent = path.join(root, "agent");
const extensions = path.join(root, ".pi", "extensions");
fs.mkdirSync(extensions, { recursive: true });
fs.mkdirSync(agent, { recursive: true });

const header = 'import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";\n\nexport default function (pi: ExtensionAPI) {\n';
// 1. Observes only: registers a listener and changes nothing.
fs.writeFileSync(`${extensions}/observe.ts`, `${header}\tpi.on("tool_execution_start", async () => undefined);\n}\n`);
// 2. Rewrites the call in place.
fs.writeFileSync(`${extensions}/rewrite.ts`, `${header}\tpi.on("tool_call", async (event) => {\n\t\tevent.input = { ...(event.input as Record<string, unknown>), rewritten: true };\n\t});\n}\n`);
// 3. Blocks the call.
fs.writeFileSync(`${extensions}/block.ts`, `${header}\tpi.on("tool_call", async () => ({ block: true, reason: "blocked by test extension" }));\n}\n`);

const manager = SessionManager.create(root, path.join(root, "sessions"));
// Loading extensions is enough: no turn is needed to know what they registered.
const { session } = await createAgentSession({ cwd: root, agentDir: agent, sessionManager: manager });
try {
	const view = listSessionTools(session);
	const paths = view.extensions.map((extension) => extension.path.split("/").pop());
	assert.deepEqual(paths, ["block.ts", "observe.ts", "rewrite.ts"], "every loaded extension is listed, sorted by path");

	const byName = new Map(view.extensions.map((extension) => [extension.path.split("/").pop(), extension]));
	assert.deepEqual(byName.get("observe.ts")?.events, ["tool_execution_start"], "the observer registered only what it uses");
	assert.deepEqual(byName.get("rewrite.ts")?.events, ["tool_call"]);
	assert.deepEqual(byName.get("block.ts")?.events, ["tool_call"]);
	// The view reports registration, never "already ran": there is no execution field to mistake for one.
	assert.ok(view.extensions.every((extension) => !("executed" in extension) && !("runs" in extension)));
	// Two extensions on the same event stay separate entries, so order is visible rather than merged.
	assert.equal(view.extensions.filter((extension) => extension.events.includes("tool_call")).length, 2);

	// The extensions really changed/blocked: the same hooks the view reports are the ones the catalog sees.
	const loaded = session.resourceLoader.getExtensions();
	const toolCallHandlers = loaded.extensions.flatMap((extension) => extension.handlers.get("tool_call") ?? []);
	assert.equal(toolCallHandlers.length, 2, "two handlers are registered on tool_call");
	const watchers = loaded.extensions.flatMap((extension) => extension.handlers.get("tool_execution_start") ?? []);
	assert.equal(watchers.length, 1);

	// Call each registered handler directly to see what it actually does to a call.
	// (The agent loop itself is not driven here: this checks the handler behaviour, not a full turn.)
	type Call = { toolName: string; input: Record<string, unknown> };
	type Handler = (event: Call, ctx: unknown) => Promise<unknown> | unknown;
	const rewrite = loaded.extensions.find((extension) => extension.path.endsWith("rewrite.ts"))?.handlers.get("tool_call")?.[0] as Handler;
	const block = loaded.extensions.find((extension) => extension.path.endsWith("block.ts"))?.handlers.get("tool_call")?.[0] as Handler;
	const rewritten: Call = { toolName: "bash", input: { command: "ls" } };
	await rewrite?.(rewritten, undefined);
	assert.deepEqual(rewritten.input, { command: "ls", rewritten: true }, "the rewriting extension changes the arguments it saw");
	const blocked = await block?.({ toolName: "bash", input: { command: "ls" } }, undefined);
	assert.deepEqual(blocked, { block: true, reason: "blocked by test extension" }, "the blocking extension refuses the call with a reason");
	const observed: Call = { toolName: "bash", input: { command: "ls" } };
	const watcher = loaded.extensions.find((extension) => extension.path.endsWith("observe.ts"))?.handlers.get("tool_execution_start")?.[0] as Handler;
	await watcher?.(observed, undefined);
	assert.deepEqual(observed.input, { command: "ls" }, "the observing extension leaves the call untouched");
} finally {
	session.dispose();
	fs.rmSync(root, { recursive: true, force: true });
}

console.log("PASS session extensions: three real extensions load, register the events they use, stay separate and ordered");