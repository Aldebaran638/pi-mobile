// Lab stage zero, U396453: with the same scripted model and the same initial project, the
// experimental (recording-enabled) session must send the model the same visible input as a
// normal session. Enabling inspection records the request but must not add prompts, tools,
// or auto-replies. Two local fixtures capture the exact request body each session sends; the
// model-visible fields (messages, tools, parameters) must be identical.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { wireRequestInspection } from "../server/request-wiring.mts";

process.env.PI_OFFLINE = "1";

/** A local OpenAI-compatible endpoint that records every request body and answers "ok". */
function makeFixture(): Promise<{ port: number; bodies: unknown[] }> {
	const bodies: unknown[] = [];
	const fixture = http.createServer((req, res) => {
		let raw = "";
		req.on("data", (c) => (raw += String(c)));
		req.on("end", () => {
			bodies.push(JSON.parse(raw));
			res.writeHead(200, { "Content-Type": "text/event-stream" });
			const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
			res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
			res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
			res.end("data: [DONE]\n\n");
		});
	});
	return new Promise((resolve) => {
		fixture.listen(0, "127.0.0.1");
		once(fixture, "listening").then(() => {
			const address = fixture.address();
			assert.ok(address && typeof address !== "string");
			resolve({ port: address.port, bodies });
		});
	});
}

/** An agent directory with a models.json pointing at the fixture and no skills. */
function makeAgentDir(port: number): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-parity-"));
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: `http://127.0.0.1:${port}/v1`, api: "openai-completions", apiKey: "fixture",
		models: [{ id: "probe", reasoning: false }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
	return root;
}

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "lab-parity-project-"));
fs.writeFileSync(path.join(cwd, "README.md"), "# shared project\n");

const fa = await makeFixture();
const fb = await makeFixture();
const fc = await makeFixture();
const dirA = makeAgentDir(fa.port);
const dirB = makeAgentDir(fb.port);
const dirC = makeAgentDir(fc.port);
// A deliberate difference: session C's agentDir appends a marker to the system prompt.
fs.writeFileSync(path.join(dirC, "APPEND_SYSTEM.md"), "EXPERIMENT-MARKER-DELTA");

// Session A: a normal session, no inspection.
const managerA = SessionManager.create(cwd, path.join(dirA, "sessions"));
const { session: sessionA } = await createAgentSession({ cwd, agentDir: dirA, sessionManager: managerA });

// Session B: the experimental session, inspection enabled (recording on).
const managerB = SessionManager.create(cwd, path.join(dirB, "sessions"));
const { session: sessionB } = await createAgentSession({ cwd, agentDir: dirB, sessionManager: managerB });
const inspection = wireRequestInspection(sessionB);

const prompt = "Say the word parity and nothing else.";
await sessionA.prompt(prompt, { expandPromptTemplates: false });
await sessionB.prompt(prompt, { expandPromptTemplates: false });

// Session C: the same project but a deliberately different system prompt (APPEND_SYSTEM.md marker).
const managerC = SessionManager.create(cwd, path.join(dirC, "sessions"));
const { session: sessionC } = await createAgentSession({ cwd, agentDir: dirC, sessionManager: managerC });
await sessionC.prompt(prompt, { expandPromptTemplates: false });

const bodyA = fa.bodies.at(-1);
const bodyB = fb.bodies.at(-1);
assert.ok(bodyA && bodyB, "both sessions reached their fixtures");

// The model-visible fields must be identical: same system prompt, same conversation, same tools.
const visible = (body: { messages?: unknown; tools?: unknown }) => ({
	system: (body.messages as { role?: string }[] | undefined)?.find((m) => m.role === "system")?.content,
	messages: (body.messages as unknown[] | undefined)?.filter((m) => (m as { role?: string }).role !== "system"),
	tools: body.tools,
});
const va = visible(bodyA);
const vb = visible(bodyB);
assert.equal(JSON.stringify(va.system), JSON.stringify(vb.system), "system prompt is identical with and without recording");
assert.ok(typeof va.system === "string" && va.system.length > 0, "a real system prompt was sent");
assert.equal(JSON.stringify(va.messages), JSON.stringify(vb.messages), "conversation is identical");
assert.equal(JSON.stringify(va.tools), JSON.stringify(vb.tools), "tool declarations are identical");

// Enabling recording added nothing: the experimental body has no extra top-level fields and no extra messages.
const keysA = new Set(Object.keys(bodyA as object));
const keysB = new Set(Object.keys(bodyB as object));
assert.equal([...keysB].filter((k) => !keysA.has(k)).length, 0, "recording added no new request fields");
assert.equal((bodyB.messages as unknown[]).length, (bodyA.messages as unknown[]).length, "recording added no messages");

// The experimental session actually captured a pre-send snapshot (recording worked) without altering the send.
const scopeB = { environment: "host" as const, sessionFile: managerB.getSessionFile() as string };
const snapshots = inspection.list(scopeB);
assert.ok(snapshots.length > 0, "the experimental session recorded its request");
assert.ok(snapshots.every((s) => s.kind === "pre-send"), "records are pre-send observations");

// A deliberately introduced difference must be detected: C's system prompt carries the marker and
// differs from the normal/experimental paths, proving the comparison is not a tautology.
const bodyC = fc.bodies.at(-1);
assert.ok(bodyC, "session C reached its fixture");
const vc = visible(bodyC);
assert.ok(String(vc.system).includes("EXPERIMENT-MARKER-DELTA"), "the injected system-prompt change is visible to the model");
assert.notEqual(JSON.stringify(vc.system), JSON.stringify(va.system), "the comparison detects the deliberate difference");
assert.equal(JSON.stringify(vc.tools), JSON.stringify(va.tools), "the difference is only in the system prompt, not the tools");

console.log("lab parity: recording-enabled session sends the model the same input as a normal session");
console.log(`  system prompt: ${String(va.system).length} chars, identical across both paths`);
console.log(`  messages: ${(bodyA.messages as unknown[]).length}, tools: ${(bodyA.tools as unknown[] | undefined)?.length ?? 0}`);
console.log(`  experimental recorded ${snapshots.length} pre-send parts, nothing added to the request`);
console.log("PASS lab-parity: enabling experimental recording changes nothing the model sees");
process.exit(0);
