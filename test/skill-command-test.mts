// The @ panel inserts a skill command; this proves the phone path really expands it, and that a disabled
// Skill stops expanding instead of being injected anyway.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { createAgentSession, DefaultResourceLoader, SessionManager } from "@earendil-works/pi-coding-agent";
import { bindSkillFilter, disabledSkills, setDisabledSkills } from "../server/skill-session.mts";

process.env.PI_OFFLINE = "1";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-cmd-"));
const bodies: string[] = [];
const fixture = http.createServer(async (request, response) => {
	let raw = "";
	for await (const chunk of request) raw += String(chunk);
	bodies.push(raw);
	response.writeHead(200, { "Content-Type": "text/event-stream" });
	const base = { id: "c", object: "chat.completion.chunk", created: 1, model: "probe" };
	response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
	response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
	response.end("data: [DONE]\n\n");
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const address = fixture.address();
assert.ok(address && typeof address !== "string");

fs.mkdirSync(path.join(root, "skills", "probe-skill"), { recursive: true });
fs.writeFileSync(path.join(root, "skills", "probe-skill", "SKILL.md"),
	"---\nname: probe-skill\ndescription: MARKER-7f3a 用于命令展开\n---\n\n正文内容\n");
fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: `http://127.0.0.1:${address.port}/v1`, api: "openai-completions", apiKey: "fixture",
	models: [{ id: "probe", reasoning: false }],
} } }));
fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));

const loader = new DefaultResourceLoader({ cwd: root, agentDir: root });
await loader.reload();
const { session } = await createAgentSession({
	cwd: root, agentDir: root, resourceLoader: loader,
	sessionManager: SessionManager.create(root, path.join(root, "sessions")),
});
bindSkillFilter(session, disabledSkills(session.sessionManager));

/** The text of the newest user message: earlier turns keep their own expansion and must not be counted twice. */
function lastUser(body:string):string{
	const parsed=JSON.parse(body) as {messages?:{role?:string;content?:unknown}[]};
	const user=(parsed.messages??[]).filter(message=>message.role==="user").at(-1);
	return JSON.stringify(user?.content??"");
}

// Enabled: the command becomes the Skill block, body included, exactly as typing it by hand would.
await session.prompt("/skill:probe-skill 看正文", { expandPromptTemplates: true });
const expanded = lastUser(bodies.at(-1) ?? "");
assert.ok(expanded.includes("<skill name=\\\"probe-skill\\\""), "命令展开成 Skill 块");
assert.ok(expanded.includes("正文内容"), "展开的内容带上 Skill 正文（frontmatter 之外的正文）");
assert.ok(!expanded.includes("/skill:probe-skill"), "命令本身不再作为文本发出");

// Disabled: the Skill is not in the catalog, so the command passes through as plain text instead of pretending.
setDisabledSkills(session, ["probe-skill"]);
await session.prompt("/skill:probe-skill 看正文", { expandPromptTemplates: true });
const passed = lastUser(bodies.at(-1) ?? "");
assert.ok(!passed.includes("<skill name=\\\"probe-skill\\\""), "停用后命令不再展开");

fixture.close();
console.log("skill-command: 命令展开成 Skill 正文，停用后不再展开");
process.exit(0);