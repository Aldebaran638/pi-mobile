// Skill import, copy, cross-scope move, and enable/disable, all preserving a Skill's assets and their relative paths.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	copySkill,
	importSkill,
	listDisabled,
	moveSkill,
	setSkillEnabled,
	skillRoots,
	writeSkill,
} from "../server/skills/skill-store.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skill-move-"));
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(agent, { recursive: true });
const roots = skillRoots(cwd, agent);

// A Skill with assets: a checklist beside SKILL.md and a nested resource that must keep its relative path.
const sourceDir = path.join(scratch, "external", "review");
fs.mkdirSync(path.join(sourceDir, "assets", "nested"), { recursive: true });
fs.writeFileSync(path.join(sourceDir, "SKILL.md"), "---\nname: review\ndescription: 审阅改动\n---\n\n正文。");
fs.writeFileSync(path.join(sourceDir, "checklist.md"), "检查单");
fs.writeFileSync(path.join(sourceDir, "assets", "nested", "note.md"), "嵌套资源");

// Import copies the whole directory into the scope, preserving every file and its relative path.
importSkill(roots, "user", "review", sourceDir);
assert.equal(fs.readFileSync(path.join(roots.user, "review", "checklist.md"), "utf8"), "检查单");
assert.equal(fs.readFileSync(path.join(roots.user, "review", "assets", "nested", "note.md"), "utf8"), "嵌套资源");
// Importing onto an existing name is refused rather than merged.
assert.throws(() => importSkill(roots, "user", "review", sourceDir), /已经有同名 Skill/);
// A directory without SKILL.md is not a Skill.
const notASkill = path.join(scratch, "empty");
fs.mkdirSync(notASkill, { recursive: true });
assert.throws(() => importSkill(roots, "user", "ghost", notASkill), /没有 SKILL.md/);

// Copying to another scope leaves the source intact and brings the assets along.
copySkill(roots, "user", "review", "project", "review-copy");
assert.ok(fs.existsSync(path.join(roots.user, "review", "SKILL.md")), "the source Skill survives a copy");
assert.equal(fs.readFileSync(path.join(roots.project, "review-copy", "assets", "nested", "note.md"), "utf8"), "嵌套资源");
assert.throws(() => copySkill(roots, "user", "review", "project", "review-copy"), /已经有同名 Skill/);

// Moving across scopes renames the directory: the source is gone, the target is whole.
moveSkill(roots, "project", "review-copy", "user", "review-moved");
assert.equal(fs.existsSync(path.join(roots.project, "review-copy")), false, "the source left its scope");
assert.equal(fs.readFileSync(path.join(roots.user, "review-moved", "checklist.md"), "utf8"), "检查单");
assert.throws(() => moveSkill(roots, "user", "ghost", "project", "target"), /没有这个 Skill|缺少 SKILL/);

// Disabling moves the Skill out of discovery; re-enabling puts the whole directory back.
writeSkill(roots.project, "toggle", { description: "可停用", body: "t" });
setSkillEnabled(roots, "project", "toggle", false);
assert.equal(fs.existsSync(path.join(roots.project, "toggle")), false, "a disabled Skill is out of its root");
assert.ok(fs.existsSync(path.join(roots.disabled, "project__toggle")));
assert.deepEqual(listDisabled(roots), [{ scope: "project", name: "toggle" }]);
setSkillEnabled(roots, "project", "toggle", true);
assert.ok(fs.existsSync(path.join(roots.project, "toggle", "SKILL.md")), "re-enabling restores the directory");
assert.deepEqual(listDisabled(roots), []);
// Enabling again when already enabled reports it instead of inventing a move.
assert.throws(() => setSkillEnabled(roots, "project", "toggle", true), /没有在停用/);
setSkillEnabled(roots, "project", "toggle", false);
assert.throws(() => setSkillEnabled(roots, "project", "toggle", false), /已经停用/);
assert.throws(() => setSkillEnabled(roots, "user", "missing", false), /没有这个 Skill/);

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS skill move: import, copy, cross-scope move, and enable/disable keep assets and relative paths");
