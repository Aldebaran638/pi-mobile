// Removing a Skill is not the same as erasing it: the catalog drops it, the history keeps the old text,
// and a conversation that already read it still holds that text. This test states all three.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listSkillHistory, readSkill, skillRoots, trashSkill, writeSkill } from "../server/skills/skill-store.mts";
import { listSessionSkills } from "../server/skills/session-skills.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skill-residue-"));
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(agent, { recursive: true });
const roots = skillRoots(cwd, agent);

const SECRET = "内部流程：先跑巡检脚本再发版";
writeSkill(roots.project, "release", { description: "发版流程", body: `# 发版\n\n${SECRET}` }, { agentDir: agent, scope: "project", actor: "user" });

// The catalog lists the entry but never its body: having a Skill is not the same as having read it.
const catalog = listSessionSkills({
	resourceLoader: {
		getSkills: () => ({
			skills: [
				{
					name: "release",
					description: "发版流程",
					filePath: path.join(roots.project, "release", "SKILL.md"),
					sourceInfo: { path: path.join(roots.project, "release", "SKILL.md"), source: "project", scope: "project", origin: "top-level" },
					disableModelInvocation: false,
				},
			],
			diagnostics: [],
		}),
	},
});
assert.equal(catalog.metadataOnly, true);
assert.ok(!JSON.stringify(catalog).includes(SECRET), "the catalog never carries the body");

// Reading the body is a separate, explicit act.
assert.match(readSkill(roots.project, "release").body, new RegExp(SECRET));

// Removing it takes it out of the directory and out of the catalog.
const trashed = trashSkill(roots, "project", "release");
assert.equal(fs.existsSync(path.join(roots.project, "release")), false, "the Skill is gone from its root");
const after = listSessionSkills({ resourceLoader: { getSkills: () => ({ skills: [], diagnostics: [] }) } });
assert.deepEqual(after.skills, [], "and from what the session discovers");

// But the history still holds the full text — removal is not erasure.
const history = listSkillHistory(agent, "release");
assert.equal(history.length, 1);
assert.match(history[0]?.after ?? "", new RegExp(SECRET), "the version history keeps the old body");
assert.ok(fs.existsSync(path.join(roots.trash, trashed.key, "SKILL.md")), "and the trash keeps the directory");

// A conversation that read the Skill before the removal keeps that text in its own messages: neither the
// catalog nor the history can reach into it, and nothing here claims otherwise.
const oldMessages = [{ role: "assistant", content: `按 ${SECRET} 执行` }];
assert.match(JSON.stringify(oldMessages), new RegExp(SECRET), "an earlier message still contains what it read");

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS skill residue: catalog without body, removal leaves history and trash, old messages keep what they read");