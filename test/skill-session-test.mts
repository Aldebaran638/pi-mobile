// Per-session Skill disabling: the names travel with the session record and only the model's catalog
// changes. Files stay on disk, so other sessions and the manager view keep the full catalog.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { createAgentSession, DefaultResourceLoader, SessionManager } from "../server/agent/pi.mts";
import { bindSkillFilter, disabledSkills, setDisabledSkills, skillCatalog } from "../server/skills/skill-session.mts";
import { listSessionSkills } from "../server/skills/session-skills.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-session-"));

function entry(name: string) {
	return {
		name,
		description: `${name} 的说明`,
		filePath: `/skills/${name}/SKILL.md`,
		sourceInfo: { path: `/skills/${name}`, source: "local", scope: "user", origin: "top-level" },
		disableModelInvocation: false,
	};
}

/** A session whose loader returns a fixed two-Skill catalog; each call gets its own object. */
function session(manager: SessionManager) {
	return {
		resourceLoader: { getSkills: () => ({ skills: [entry("alpha"), entry("beta")], diagnostics: [] }) },
		sessionManager: manager,
	};
}
const names = (listed: { skills: { name: string }[] }) => listed.skills.map(row => row.name);

const manager = SessionManager.create(root, path.join(root, "sessions"));
// Pi 不把空会话写盘（没有对话就没有文件），所以先给一条消息；真实会话总是已经有一条。
manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
const first = session(manager);
assert.deepEqual(disabledSkills(manager), [], "没有记录时不停用任何 Skill");
assert.deepEqual(names(first.resourceLoader.getSkills()), ["alpha", "beta"]);

// Disabling survives as a session record, de-duplicated, and hides only the model's copy.
setDisabledSkills(first, ["beta", "beta"]);
assert.deepEqual(disabledSkills(manager), ["beta"], "重复的名字只存一份");
assert.deepEqual(names(first.resourceLoader.getSkills()), ["alpha"], "停用后模型侧看不到 beta");
assert.deepEqual(names(skillCatalog(first)), ["alpha", "beta"], "目录视图仍列出 beta，否则用户没法再打开");

// The catalog the panel reads marks it instead of dropping it.
const listed = listSessionSkills(first, disabledSkills(manager));
assert.deepEqual(listed.disabled, ["beta"]);
assert.equal(listed.skills.find(row => row.name === "beta")?.disabled, true);
assert.equal(listed.skills.find(row => row.name === "alpha")?.disabled, undefined);

// Reopening the session file restores the list; a different session is untouched.
const file = manager.getSessionFile();
assert.ok(file, "会话记录应当有文件");
const reopened = SessionManager.open(file);
assert.deepEqual(disabledSkills(reopened), ["beta"], "重开会话仍停用");
const other = session(SessionManager.create(root, path.join(root, "sessions")));
bindSkillFilter(other, disabledSkills(other.sessionManager));
assert.deepEqual(names(other.resourceLoader.getSkills()), ["alpha", "beta"], "另一个会话照旧能用");

// Rebinding an already-wrapped session only swaps the set; the unfiltered reader stays the same.
bindSkillFilter(first, ["alpha"]);
assert.deepEqual(names(first.resourceLoader.getSkills()), ["beta"]);
assert.deepEqual(names(skillCatalog(first)), ["alpha", "beta"]);

// A damaged record is ignored instead of breaking the session.
manager.appendCustomEntry("mobile-skills-disabled", { names: "beta" });
assert.deepEqual(disabledSkills(manager), [], "名字不是数组时当作没有记录");
manager.appendCustomEntry("mobile-skills-disabled", { names: ["gamma", 3] });
assert.deepEqual(disabledSkills(manager), ["gamma"], "只保留字符串名字");

console.log("skill-session: 会话记录保存停用名单，只影响本会话声明");

// A real session: the Skill catalog is built into the system prompt, so disabling must remove the name
// and the description from the next request, not just from our own view.
process.env.PI_OFFLINE = "1";
const liveRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skill-live-"));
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
const liveAddress = fixture.address();
assert.ok(liveAddress && typeof liveAddress !== "string");
fs.mkdirSync(path.join(liveRoot, "skills", "probe-skill"), { recursive: true });
fs.writeFileSync(path.join(liveRoot, "skills", "probe-skill", "SKILL.md"),
	"---\nname: probe-skill\ndescription: MARKER-7f3a 用于停用对照\n---\n\n正文\n");
fs.writeFileSync(path.join(liveRoot, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: `http://127.0.0.1:${liveAddress.port}/v1`, api: "openai-completions", apiKey: "fixture",
	models: [{ id: "probe", reasoning: false }],
} } }));
fs.writeFileSync(path.join(liveRoot, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "probe" }));
const liveLoader = new DefaultResourceLoader({ cwd: liveRoot, agentDir: liveRoot });
await liveLoader.reload();
const { session: live } = await createAgentSession({
	cwd: liveRoot, agentDir: liveRoot, resourceLoader: liveLoader,
	sessionManager: SessionManager.create(liveRoot, path.join(liveRoot, "sessions")),
});
bindSkillFilter(live, disabledSkills(live.sessionManager));
const mentions = (body: string | undefined) => Boolean(body && body.includes("probe-skill"));
await live.prompt("first", { expandPromptTemplates: false });
assert.ok(mentions(bodies.at(-1)), "停用前，请求里应当声明这个 Skill 的名称与描述");
setDisabledSkills(live, ["probe-skill"]);
await live.prompt("second", { expandPromptTemplates: false });
assert.ok(!mentions(bodies.at(-1)), "停用后，下一轮请求不应再出现它的名称与描述");
assert.ok(skillCatalog(live).skills.some(row => row.name === "probe-skill"), "文件仍在，目录视图还能看到它");
fixture.close();
console.log("skill-session: 停用后真实请求里不再声明该 Skill");
process.exit(0);