// Skill files: write one, read only its own file, move it to the trash and put it back.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	assertSkillName,
	listSkillHistory,
	recordSkillEdit,
	dropFromTrash,
	listTrash,
	readSkill,
	restoreSkill,
	skillDir,
	skillRoots,
	trashSkill,
	writeSkill,
} from "../server/skills/skill-store.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skill-"));
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(agent, { recursive: true });
const roots = skillRoots(cwd, agent);

// --- names and paths never leave their root ----------------------------------------------------------
assert.throws(() => assertSkillName("../escape"), /只能/);
assert.throws(() => assertSkillName("a/b"), /只能/);
assert.throws(() => skillDir(roots.project, "../escape"), /越界|只能/);
assert.equal(skillDir(roots.project, "review"), path.join(roots.project, "review"));

// --- writing one creates a file Pi can read back ------------------------------------------------------
const written = writeSkill(roots.project, "review", { description: "审阅改动", body: "# 审阅\n\n逐条核对。" });
assert.ok(fs.existsSync(written.file));
const read = readSkill(roots.project, "review");
assert.equal(read.description, "审阅改动");
assert.match(read.body, /逐条核对/);
assert.match(fs.readFileSync(written.file, "utf8"), /^---\nname: review\ndescription: 审阅改动\n---/);

// Other assets beside SKILL.md survive an edit of the Skill text.
fs.writeFileSync(path.join(written.dir, "checklist.md"), "asset");
writeSkill(roots.project, "review", { description: "审阅改动 v2", body: "# 审阅\n\n更新。" });
assert.equal(fs.readFileSync(path.join(written.dir, "checklist.md"), "utf8"), "asset", "an edit keeps the Skill's other files");
assert.equal(readSkill(roots.project, "review").description, "审阅改动 v2");

// A hidden Skill is marked the way Pi reads it.
writeSkill(roots.user, "quiet", { description: "不主动调用", body: "x", hidden: true });
assert.match(fs.readFileSync(path.join(roots.user, "quiet", "SKILL.md"), "utf8"), /disable-model-invocation: true/);

// --- deleting moves it to the trash, it does not destroy it ------------------------------------------
const trashed = trashSkill(roots, "project", "review");
assert.equal(fs.existsSync(path.join(roots.project, "review")), false, "the Skill left its root");
assert.ok(fs.existsSync(path.join(roots.trash, trashed.key)), "the directory is in the trash");
assert.deepEqual(listTrash(roots).map((entry) => entry.name), ["review"]);

// Restoring puts it back with its assets.
const restored = restoreSkill(roots, trashed.key);
assert.equal(restored.scope, "project");
assert.equal(readSkill(roots.project, "review").description, "审阅改动 v2");
assert.equal(fs.readFileSync(path.join(roots.project, "review", "checklist.md"), "utf8"), "asset");

// Restoring onto an existing name is refused instead of overwriting it.
const second = trashSkill(roots, "project", "review");
writeSkill(roots.project, "review", { description: "新的同名 Skill", body: "y" });
assert.throws(() => restoreSkill(roots, second.key), /已经有同名 Skill/);
assert.equal(readSkill(roots.project, "review").description, "新的同名 Skill", "the existing Skill was not touched");

// --- the trash is emptied only on an explicit call ----------------------------------------------------
dropFromTrash(roots, second.key);
assert.equal(listTrash(roots).length, 0);
assert.throws(() => dropFromTrash(roots, second.key), /没有这一条/);
assert.throws(() => dropFromTrash(roots, "../escape"), /无效/);
assert.throws(() => restoreSkill(roots, "bogus"), /无效/);

// --- a broken or missing Skill is reported, not invented --------------------------------------------
assert.throws(() => readSkill(roots.project, "ghost"), /ENOENT/);
assert.throws(() => writeSkill(roots.project, "bad", { description: "  ", body: "x" }), /说明不能为空/);

// --- each write can record what it replaced, so a version can be put back ---------------------------
writeSkill(roots.user, "recorded", { description: "第一版", body: "a" }, { agentDir: agent, scope: "user", actor: "user" });
writeSkill(roots.user, "recorded", { description: "第二版", body: "b" }, { agentDir: agent, scope: "user", actor: "ai" });
const history = listSkillHistory(agent, "recorded");
assert.equal(history.length, 2, "both writes are kept");
assert.equal(history[0]?.actor, "ai", "newest first, and who did it is recorded");
assert.match(history[0]?.before ?? "", /第一版/, "the previous text is stored");
assert.match(history[0]?.after ?? "", /第二版/);
assert.equal(listSkillHistory(agent, "other").length, 0, "filtering is exact");

// Restoring the first version goes through the same write path, and is recorded too.
const first = listSkillHistory(agent, "recorded").find((entry) => entry.before === "");
assert.ok(first, "the write that created the Skill has no previous text");
writeSkill(roots.user, "recorded", { description: "第一版", body: "a" }, { agentDir: agent, scope: "user", actor: "restore" });
assert.match(fs.readFileSync(path.join(roots.user, "recorded", "SKILL.md"), "utf8"), /第一版/);
assert.equal(listSkillHistory(agent, "recorded")[0]?.actor, "restore", "a restore is itself recorded");

// A torn line never hides the rest.
fs.appendFileSync(path.join(agent, "skills-history.jsonl"), "{ broken\n");
assert.ok(listSkillHistory(agent, "recorded").length >= 1);

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS skill store: write, edit keeps assets, trash and restore, no overwrite, no path escape");