// The catalog endpoint answers only with a token, lists the same sources the module builds, and stays read-only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-prompts-api-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(cwd, "AGENTS.md"), "project rules here");
fs.writeFileSync(path.join(agent, "APPEND_SYSTEM.md"), "global appendix");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
fs.writeFileSync(path.join(home, "settings.json"), "{}");
// Seed the rules the phone will read and edit: one global deny plus one global allow.
const netDir = path.join(home, ".pi-mobile/network");
fs.mkdirSync(netDir, { recursive: true });
fs.writeFileSync(path.join(netDir, "rules.json"), JSON.stringify({
	global: [{ host: "127.0.0.1", port: 4781, allow: false }, { host: "registry.npmjs.org", allow: true }],
	containers: {},
}));

const releases = path.join(os.homedir(), ".pi-mobile/releases");
const store = fs.readdirSync(releases).map(name => path.join(releases, name)).find(p => fs.existsSync(path.join(p, "healthy.json")));
const healthy = JSON.parse(fs.readFileSync(path.join(store, "healthy.json"), "utf8"));
const webDir = path.join(store, healthy[0], "mobile/frontend/dist");

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: webDir, PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", chunk => { log += chunk; });
worker.stderr.on("data", chunk => { log += chunk; });

try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const base = `http://127.0.0.1:${port}/api/apps/prompts?cwd=${encodeURIComponent(cwd)}`;

	// 1. No token reads nothing.
	const anonymous = await fetch(base);
	assert.equal(anonymous.status, 401, "the catalog needs the same token as the rest of the app");

	// 2. With a token the catalog reflects this project and this agent dir.
	const response = await fetch(base, { headers: { authorization: `Bearer ${token}` } });
	if (response.status !== 200) console.error("[debug] body", (await response.text()).slice(0, 200));
	assert.equal(response.status, 200);
	const { sources, settings, history } = await response.json();
	assert.ok(Array.isArray(sources) && sources.length >= 16, `expected the full catalog, saw ${sources?.length}`);
	// The editable settings and the version history travel with the catalog.
	assert.ok(Array.isArray(settings) && settings.length >= 20, `expected the settings list, saw ${settings?.length}`);
	assert.ok(settings.every(item => typeof item.resolved?.summary === "string"), "every setting states where its text comes from");
	assert.ok(Array.isArray(history), "the version history is present even when nothing was edited yet");
	const byId = new Map(sources.map(item => [item.id, item]));
	assert.equal(byId.get("agents")?.present, true, "the project's AGENTS.md is found");
	assert.match(byId.get("agents")?.text ?? "", /project rules here/);
	assert.equal(byId.get("append-global")?.present, true, "the global appendix is found");
	assert.equal(byId.get("system-global")?.present, false, "a missing file is reported as absent");
	assert.equal(byId.get("system-global")?.text, undefined, "and carries no invented text");
	assert.ok(byId.get("mobile-plan-mode")?.dynamic, "mode text is marked as dynamic");
	assert.ok(sources.every(item => item.location && item.label), "every entry names itself and a location");

	// 2b. Writing goes through the same token, only to a layer, and records a version.
	const post = (payload, auth = token) => fetch(`${base}&x=1`, {
		method: "POST",
		headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
		body: JSON.stringify(payload),
	});
	assert.equal((await post({ layer: "global", id: "chat-guidance", mode: "replace", text: "接口写入" }, "")).status, 401,
		"an anonymous write is refused");

	const written = await post({ layer: "global", id: "chat-guidance", mode: "replace", text: "接口写入" });
	if (written.status !== 200) console.error("[debug] write", written.status, (await written.text()).slice(0, 200));
	assert.equal(written.status, 200);
	const afterWrite = await written.json();
	const guidance = afterWrite.settings.find(item => item.id === "chat-guidance");
	assert.equal(guidance.resolved.effective, "global", "the global layer now decides this setting");
	assert.equal(guidance.text, "接口写入");
	assert.ok(guidance.entries.global, "the layer reports a fingerprint for staleness checks");
	assert.equal(afterWrite.history[0]?.id, "chat-guidance");
	assert.equal(afterWrite.history[0]?.actor, "user");

	// A writer that saw an older value is refused instead of overwriting.
	const stale = await post({ layer: "global", id: "chat-guidance", mode: "replace", text: "旧页面", expect: "absent" });
	assert.equal(stale.status, 409, "a stale write is refused");
	assert.match((await stale.json()).error, /已被别处改过/);

	// Restoring the first version puts the default back.
	const firstEntry = afterWrite.history.find(entry => entry.id === "chat-guidance" && entry.before === null);
	assert.ok(firstEntry?.at, "the write that created the override is in the history");
	const restored = await post({ layer: "global", id: "chat-guidance", action: "restore", at: firstEntry.at });
	assert.equal(restored.status, 200);
	const afterRestore = await restored.json();
	const guidanceAgain = afterRestore.settings.find(item => item.id === "chat-guidance");
	assert.equal(guidanceAgain.resolved.effective, "default", "restoring the oldest version removes the override");
	assert.equal(afterRestore.history[0]?.actor, "restore", "the restore is itself recorded");

	// The source file of a file-backed source is edited directly, never routed into a layer.
	const edited = await post({ layer: "global", id: "agents", action: "edit-source", text: "# project rules here\n编辑后的项目规范\n" });
	assert.equal(edited.status, 200, `editing the source file works: ${edited.status}`);
	const afterEdit = await edited.json();
	const agentsRow = afterEdit.sources.find(item => item.id === "agents");
	assert.match(agentsRow.text, /编辑后的项目规范/, "the file itself now holds the new text");
	// The edit is versioned: the catalog carries the file history, and an old version can be put back.
	const historyAfterEdit = afterEdit.sourceHistory.find(entry => entry.id === "agents");
	assert.ok(historyAfterEdit, "the source edit is recorded in the file history");
	assert.match(historyAfterEdit.before, /project rules here/, "the previous content is kept");
	const restoredSource = await post({ layer: "global", id: "agents", action: "restore-source", at: historyAfterEdit.at });
	assert.equal(restoredSource.status, 200);
	const afterRestoreSource = await restoredSource.json();
	assert.equal(afterRestoreSource.sources.find(item => item.id === "agents").text, historyAfterEdit.before,
		"restoring puts the earlier content back into the file");
	assert.equal(afterRestoreSource.sourceHistory[0].actor, "restore", "the restore is itself recorded");

	// A code-held source has no file to edit, and the endpoint says so instead of writing anywhere.
	const refused = await post({ layer: "global", id: "mobile-plan-mode", action: "edit-source", text: "x" });
	assert.equal(refused.status, 400, "code-held text cannot be edited as a file");
	assert.match((await refused.json()).error, /文件类来源/);

	// Guards and runtime data cannot be written at all.
	for (const id of ["guard-permissions", "task-backlog"]) {
		const refused = await post({ layer: "global", id, mode: "replace", text: "随便写" });
		assert.equal(refused.status, 409, `${id} is refused`);
	}
	assert.equal((await post({ layer: "session", id: "chat-guidance", mode: "replace", text: "x" })).status, 400,
		"only the global and project layers are writable from the phone");

	// 2c. The tools view needs a live session and the token; without one it says so instead of inventing state.
	assert.equal((await fetch(`http://127.0.0.1:${port}/api/apps/tools?sessionFile=/tmp/nope.jsonl`)).status, 401,
		"the tools view needs the token");
	const noSession = await fetch(`http://127.0.0.1:${port}/api/apps/tools?sessionFile=/tmp/nope.jsonl`, { headers: { authorization: `Bearer ${token}` } });
	assert.equal(noSession.status, 409, "without an open session the view refuses instead of inventing state");
	assert.match((await noSession.json()).error, /会话未打开/);
	assert.equal(
		(await fetch(`http://127.0.0.1:${port}/api/apps/tools?sessionFile=/tmp/nope.jsonl`, {
			method: "POST",
			headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify({ sessionFile: "/tmp/nope.jsonl", disable: ["bash"] }),
		})).status,
		409,
		"a selection needs the same live session",
	);

	// 2d. With a real session open, the tools view reports what the session registered and applies a selection.
	const sessionOpen = await fetch(`http://127.0.0.1:${port}/api/open`, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({ cwd }),
	});
	assert.equal(sessionOpen.status, 200, `the session opens: ${sessionOpen.status}`);
	const openedState = await sessionOpen.json();
	const sessionFile = openedState.sessionFile;
	assert.ok(sessionFile, "the open session has a file");
	const toolsUrl = `http://127.0.0.1:${port}/api/apps/tools?sessionFile=${encodeURIComponent(sessionFile)}`;
	const view = await (await fetch(toolsUrl, { headers: { authorization: `Bearer ${token}` } })).json();
	assert.ok(view.tools.some(tool => tool.name === "read" && tool.active), "a registered built-in is listed and active");
	assert.ok(view.tools.some(tool => tool.name === "bash" && tool.active));
	assert.ok(view.tools.every(tool => typeof tool.builtin === "boolean" && tool.sourcePath), "each tool carries its origin");
	assert.ok(Array.isArray(view.handlers) && view.handlers.some(handler => handler.id === "approval"), "Mobile's own handling is listed");
	assert.ok(Array.isArray(view.events), "the session trace travels with the tool view");
	// The Skill catalog comes with it, metadata only.
	assert.ok(Array.isArray(view.skills?.skills), "the Skill catalog is present");
	assert.equal(view.skills.metadataOnly, true, "it lists entries, not bodies");
	assert.ok(view.skills.skills.every(entry => !("body" in entry) && !("content" in entry)));
	assert.ok(view.events.some(event => event.boundary === "session-start"), "opening the session is recorded on its trace");

	const select = payload => fetch(toolsUrl, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify(payload),
	});
	const off = await (await select({ disable: ["bash"] })).json();
	assert.equal(off.tools.find(tool => tool.name === "bash").active, false, "the tool is off");
	const refreshed = await (await fetch(toolsUrl, { headers: { authorization: `Bearer ${token}` } })).json();
	assert.equal(refreshed.tools.find(tool => tool.name === "bash").active, false, "the change survives a re-read");
	const on = await (await select({ enable: ["bash"] })).json();
	assert.equal(on.tools.find(tool => tool.name === "bash").active, true, "and it can be turned back on");
	const guarded = await (await select({ enable: ["mobile.restart"] })).json();
	assert.match(guarded.selection.rejected[0].reason, /程序保护/, "a host action is refused as a guard, not switched on");
	const unknownTool = await (await select({ enable: ["teleport"] })).json();
	assert.match(unknownTool.selection.rejected[0].reason, /未在此会话注册/);

	// 3. Reading it changes nothing: no session, no queue, no turn.
	const before = log.length;
	await fetch(base, { headers: { authorization: `Bearer ${token}` } });
	await fetch(base, { headers: { authorization: `Bearer ${token}` } });
	assert.equal(log.length, before, "opening the catalog does not start anything");

	// 4. Unsent ideas never appear in the catalog.
	const body = JSON.stringify(sources);
	assert.ok(!/ideas|灵感/.test(body.replace(/灵感[^\"]*来源/g, "")), "unrelated idea text is not part of the catalog");

	// The network rules endpoint: readable, container-only writes, a global deny cannot be opened from here.
	const auth = { headers: { authorization: `Bearer ${token}` } };
	const netBefore = await fetch(`http://127.0.0.1:${port}/api/apps/network`, auth);
	assert.equal(netBefore.status, 200);
	const netState = await netBefore.json();
	assert.ok(Array.isArray(netState.rules.global), "the global layer is readable");
	const allow = await fetch(`http://127.0.0.1:${port}/api/apps/network?action=allow&container=probe&target=extra.example:8443`, { ...auth, method: "POST" });
	assert.equal(allow.status, 200, "a container allow is accepted");
	const allowed = await allow.json();
	assert.ok(allowed.rules.containers.probe?.some(rule => rule.host === "extra.example"), "the rule is stored for that container");
	const open = await fetch(`http://127.0.0.1:${port}/api/apps/network?action=allow&container=probe&target=127.0.0.1:4781`, { ...auth, method: "POST" });
	assert.equal(open.status, 200);
	const opened = await open.json();
	assert.ok(opened.conflicts?.some(item => item.target === "127.0.0.1:4781"), "a global deny stays and the conflict is reported");
	const revoked = await fetch(`http://127.0.0.1:${port}/api/apps/network?action=revoke&container=probe&target=extra.example:8443`, { ...auth, method: "POST" });
	assert.equal(revoked.status, 200);
	assert.ok(!((await revoked.json()).rules.containers.probe ?? []).some(rule => rule.host === "extra.example"), "revoking removes that target only");
	const bad = await fetch(`http://127.0.0.1:${port}/api/apps/network?action=nope&container=probe`, { ...auth, method: "POST" });
	assert.equal(bad.status, 400, "an unknown action is refused");

	console.log(`PASS prompt catalog API: ${sources.length} sources, token required, read-only; network rules writable per container`);
} finally {
	worker.kill("SIGKILL");
	fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);