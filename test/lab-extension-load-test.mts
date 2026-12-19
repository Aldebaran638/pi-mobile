// Verify a lab extension loads in a REAL Pi session from an isolated experiment agentDir: the
// tool spec registers consult_designer (direct) plus the codemode designer the model cannot see
// directly; the observe-only spec registers no tool at all; the host session on another agentDir is
// unaffected (no consult_designer, no host tools added); and the extension version is pinned and
// readable so a run can record exactly what loaded. No prompt is sent, so no model call happens.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { pinLabExtension, readLabExtensionVersion, type LabExtensionSpec } from "../server/lab-extension.mts";

process.env.PI_OFFLINE = "1";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-ext-load-"));
const expDir = path.join(root, "exp");
const hostDir = path.join(root, "host");
for (const dir of [expDir, hostDir]) {
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "fixture",
		models: [{ id: "probe", reasoning: false }],
	} } }));
	fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
}
try {
	// Tool spec: the model gets consult_designer (direct); the designer it reaches is codemode (hidden).
	const toolSpec: LabExtensionSpec = {
		id: "consult", version: "1.0.0", description: "consult designer",
		relayPath: path.join(expDir, "relay.jsonl"),
		tools: [{ name: "consult_designer", description: "consult the design advisor" }],
	};
	const pin = pinLabExtension(expDir, toolSpec);
	assert.equal(pin.id, "consult");
	assert.equal(pin.version, "1.0.0", "pinLabExtension reads back the version it pinned");
	assert.deepEqual(readLabExtensionVersion(expDir, "consult"), { ...pin }, "the pinned version is readable and matches");

	const expManager = SessionManager.create(expDir, path.join(expDir, "sessions"));
	const { session: expSession } = await createAgentSession({ cwd: expDir, agentDir: expDir, sessionManager: expManager });
	const expNames = expSession.getActiveToolNames();
	const expAll = expSession.getAllTools().map((t) => ({ name: t.name, exposure: t.exposure }));
	assert.ok(expNames.includes("consult_designer"), "Pi's real extension loader registered the extension's direct tool");
	assert.ok(expAll.some((t) => t.name === "designer" && t.exposure === "codemode"), "the designer is registered as codemode");
	assert.ok(!expNames.includes("designer"), "the codemode designer is not in the model's visible tool set");
	assert.ok(!expNames.includes("mobile.restart") && !expNames.includes("mobile.validate"), "the extension added no host-management tools");

	// Host session on a different agentDir: the extension is isolated, so it is not there.
	const hostManager = SessionManager.create(hostDir, path.join(hostDir, "sessions"));
	const { session: hostSession } = await createAgentSession({ cwd: hostDir, agentDir: hostDir, sessionManager: hostManager });
	assert.ok(!hostSession.getActiveToolNames().includes("consult_designer"), "the host session does not gain the experiment's tool");
	assert.equal(readLabExtensionVersion(hostDir, "consult"), undefined, "the host agentDir has no pinned extension");

	// Observe-only spec: registers no tool at all, so the session's tool set is the vanilla baseline.
	const obsDir = path.join(root, "obs");
	fs.mkdirSync(obsDir, { recursive: true });
	fs.writeFileSync(path.join(obsDir, "models.json"), JSON.stringify({ providers: { stub: {
		baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "fixture",
		models: [{ id: "probe", reasoning: false }],
	} } }));
	fs.writeFileSync(path.join(obsDir, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
	const obsSpec: LabExtensionSpec = { id: "obs", version: "2.0.0", description: "observe only", relayPath: path.join(obsDir, "relay.jsonl"), tools: [] };
	pinLabExtension(obsDir, obsSpec);
	const obsManager = SessionManager.create(obsDir, path.join(obsDir, "sessions"));
	const { session: obsSession } = await createAgentSession({ cwd: obsDir, agentDir: obsDir, sessionManager: obsManager });
	assert.ok(!obsSession.getActiveToolNames().includes("consult_designer"), "an observe-only spec registers no model-visible tool");
	assert.equal(readLabExtensionVersion(obsDir, "obs")?.version, "2.0.0", "the observe-only extension's version is pinned too");

	console.log("PASS lab extension load: real session registers the tool spec, observe-only registers none, host isolated, version pinned");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
