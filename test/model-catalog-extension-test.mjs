// Extension-registered providers must appear in /api/models before any session is opened,
// and a settings.json change that adds an extension must refresh the catalog without restarting.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-model-ext-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });

fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
const extensionSource = (provider, model) => `export default function(pi){pi.registerProvider(${JSON.stringify(provider)},{name:${JSON.stringify(provider)},baseUrl:"http://127.0.0.1:1/v1",api:"openai-completions",apiKey:"fixture-key",models:[{id:${JSON.stringify(model)},name:${JSON.stringify(model)},reasoning:true,input:["text"],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:4096,maxTokens:512}]});}\n`;
const first = path.join(scratch, "ext-one.mjs");
const second = path.join(scratch, "ext-two.mjs");
fs.writeFileSync(first, extensionSource("ext-one", "one-model"));
fs.writeFileSync(second, extensionSource("ext-two", "two-model"));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({
	defaultProvider: "stub", defaultModel: "local", extensions: [first],
}));

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend/dist"), PI_MOBILE_WORKSPACE: workspace, PI_OFFLINE: "1" },
});
let log = "";
worker.stdout.on("data", (chunk) => { log += chunk; });
worker.stderr.on("data", (chunk) => { log += chunk; });

const providers = async (token) => {
	const response = await fetch(`http://127.0.0.1:${port}/api/models`, { headers: { authorization: `Bearer ${token}` } });
	assert.equal(response.status, 200, "/api/models must answer with the token");
	const body = await response.json();
	return new Set(body.models.map((model) => `${model.provider}/${model.id}`));
};

try {
	for (let i = 0; i < 150 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();

	const before = await providers(token);
	assert.ok(before.has("stub/local"), `configured provider missing: ${[...before]}`);
	assert.ok(before.has("ext-one/one-model"), `extension provider missing before any session opens: ${[...before]}`);

	// Editing settings.json while the server is running adds a second extension provider on the next catalog read.
	fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({
		defaultProvider: "stub", defaultModel: "local", extensions: [first, second],
	}));
	const after = await providers(token);
	assert.ok(after.has("ext-one/one-model"), `existing extension provider disappeared: ${[...after]}`);
	assert.ok(after.has("ext-two/two-model"), `new extension provider not picked up: ${[...after]}`);
	console.log("PASS model catalog loads extension providers before any session and refreshes on settings change");
} finally {
	worker.kill("SIGKILL");
	fs.rmSync(scratch, { recursive: true, force: true });
}
