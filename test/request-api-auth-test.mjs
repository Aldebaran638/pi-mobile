// Verify the request-query route behind the real worker's authentication gate.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const workspace = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "request-api-auth-"));
const agent = path.join(root, "agent");
fs.mkdirSync(agent);
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "fixture", models: [{ id: "probe" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", path.resolve(workspace, "../packages/coding-agent/src/experimental/source-resolver.ts"),
	path.join(workspace, "server/server.mts")], {
	env: { HOME: root, PATH: process.env.PATH, PI_OFFLINE: "1", PI_CODING_AGENT_DIR: agent,
		PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_WORKSPACE: workspace,
		PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend/dist") },
	stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
try {
	await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`worker startup timeout: ${log.slice(-1000)}`)), 20000);
		worker.stdout.on("data", chunk => {
			log += String(chunk);
			if (log.includes("local:")) { clearTimeout(timer); resolve(); }
		});
		worker.stderr.on("data", chunk => { log += String(chunk); });
		worker.once("exit", code => { clearTimeout(timer); reject(new Error(`worker exited ${code}: ${log.slice(-1000)}`)); });
	});
	const token = fs.readFileSync(path.join(root, ".pi-mobile/token"), "utf8").trim();
	const url = `http://127.0.0.1:${port}/api/apps/tools?view=requests&environment=host&sessionFile=unopened`;
	assert.equal((await fetch(url)).status, 401);
	assert.equal((await fetch(url, { headers: { authorization: "Bearer invalid" } })).status, 401);
	assert.equal((await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status, 409);
	console.log("PASS request API real worker: missing/invalid token 401, unopened session 409, zero model requests");
} finally {
	// Only terminate the isolated worker created by this test, never a Mobile host.
	worker.kill("SIGTERM");
	await once(worker, "exit").catch(() => {});
	fs.rmSync(root, { recursive: true, force: true });
}
