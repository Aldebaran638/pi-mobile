// The three ways to switch a Skill off must not reach into each other: the session record stays local,
// moving a project's Skill affects every session in that project, and restoring puts both back.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DefaultResourceLoader, SessionManager } from "../server/agent/pi.mts";
import { setSkillEnabled, skillRoots } from "../server/skills/skill-store.mts";
import { bindSkillFilter, disabledSkills, setDisabledSkills } from "../server/skills/skill-session.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-disable-kinds-"));
const agent = path.join(root, "agent");
const cwdA = path.join(root, "project-a");
const cwdB = path.join(root, "project-b");
for (const dir of [agent, cwdA, cwdB]) fs.mkdirSync(dir, { recursive: true });

const writeSkill = (dir: string, name: string) => {
	fs.mkdirSync(path.join(dir, name), { recursive: true });
	fs.writeFileSync(path.join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} 的说明\n---\n\n正文\n`);
};
writeSkill(path.join(agent, "skills"), "global-skill");
writeSkill(path.join(cwdA, ".pi", "skills"), "project-skill");

/** A fresh loader for one directory: what a newly opened session would actually see. */
async function names(cwd: string): Promise<string[]> {
	const loader = new DefaultResourceLoader({ cwd, agentDir: agent });
	await loader.reload();
	return loader.getSkills().skills.map(skill => skill.name).sort();
}

/** Open a session in `cwd`, optionally disabling names in its own record. */
async function open(cwd: string, disabled: string[] = []) {
	const manager = SessionManager.create(cwd, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
	const loader = new DefaultResourceLoader({ cwd, agentDir: agent });
	await loader.reload();
	const session = { resourceLoader: loader, sessionManager: manager,
		setActiveToolsByName() {}, getActiveToolNames() { return []; } };
	if (disabled.length > 0) setDisabledSkills(session, disabled);
	return { loader, manager, session };
}

assert.deepEqual(await names(cwdA), ["global-skill", "project-skill"], "起点：两个都声明");

// 1. Session-level disabling lives in that session's record only.
const a = await open(cwdA, ["global-skill"]);
assert.deepEqual(a.loader.getSkills().skills.map(skill => skill.name).sort(), ["project-skill"], "会话 A 不再声明 global-skill");
assert.deepEqual(disabledSkills(a.manager), ["global-skill"]);
const b = await open(cwdA);
assert.deepEqual(b.loader.getSkills().skills.map(skill => skill.name).sort(), ["global-skill", "project-skill"], "同目录的另一会话照旧");

// 2. Project-level disabling moves the file, so every session in that project loses it.
setSkillEnabled(skillRoots(cwdA, agent), "project", "project-skill", false);
assert.deepEqual(await names(cwdA), ["global-skill"], "该项目的新会话不再有项目 Skill");
assert.deepEqual(a.loader.getSkills().skills.map(skill => skill.name).sort(), ["project-skill"], "已打开但未重载的会话不受影响（如实）");
// Another project never had it, and its own session stays as it was.
assert.deepEqual(await names(cwdB), ["global-skill"], "另一个项目只有个人 Skill，与项目停用无关");

// 3. Restoring each switch returns exactly to the start.
setSkillEnabled(skillRoots(cwdA, agent), "project", "project-skill", true);
assert.deepEqual(await names(cwdA), ["global-skill", "project-skill"], "恢复项目 Skill 后新会话又能看到");
const reopened = await open(cwdA, []);
assert.deepEqual(reopened.loader.getSkills().skills.map(skill => skill.name).sort(), ["global-skill", "project-skill"], "新会话不再带着旧停用名单");
const stillDisabled = await open(cwdA, ["global-skill"]);
setDisabledSkills(stillDisabled.session, []);
assert.deepEqual(stillDisabled.loader.getSkills().skills.map(skill => skill.name).sort(), ["global-skill", "project-skill"], "取消会话停用后恢复声明");
assert.deepEqual(disabledSkills(stillDisabled.manager), [], "名单已清空");

console.log("disable-kinds: 会话、项目、全局三种停用互不越界，恢复后回原样");