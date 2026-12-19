// Writing one Skill body back to its shared SKILL.md: the description and hidden flag survive, other
// files in the folder are untouched, and a path that is not inside a skills root is refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { editSkillBody } from "../server/skill-session-edit.mts";
import { listSkillHistory } from "../server/skill-store.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-edit-"));
const cwd = path.join(root, "project");
const agentDir = path.join(root, "agent");
const userSkills = path.join(agentDir, "skills");

function writeSkillFile(dir: string, name: string, description: string, body: string, hidden = false) {
	fs.mkdirSync(path.join(dir, name), { recursive: true });
	fs.writeFileSync(path.join(dir, name, "SKILL.md"),
		`---\nname: ${name}\ndescription: ${description}\n${hidden ? "disable-model-invocation: true\n" : ""}---\n\n${body}\n`);
	fs.writeFileSync(path.join(dir, name, "notes.md"), "附件内容\n");
}

writeSkillFile(userSkills, "alpha", "alpha 的说明", "旧正文", true);

/** A session whose catalog claims the given entries, as discovery would report them. */
function session(rows: { name: string; dir: string; scope: string; hidden?: boolean }[]) {
	return {
		resourceLoader: { getSkills: () => ({ skills: rows.map(row => ({
			name: row.name,
			description: "说明",
			filePath: path.join(row.dir, "SKILL.md"),
			sourceInfo: { path: row.dir, source: "local", scope: row.scope, origin: "top-level" },
			disableModelInvocation: row.hidden ?? false,
		})), diagnostics: [] }) },
		sessionManager: { getBranch: () => [], appendCustomEntry: () => "" },
	};
}

const one = session([{ name: "alpha", dir: path.join(userSkills, "alpha"), scope: "user", hidden: true }]);
const written = editSkillBody(one, { cwd, agentDir }, "alpha", "新正文\n第二行");
assert.equal(written.scope, "user");
const text = fs.readFileSync(path.join(userSkills, "alpha", "SKILL.md"), "utf8");
assert.ok(text.includes("新正文\n第二行"), "正文写回文件");
assert.ok(text.includes("description: alpha 的说明"), "说明保留");
assert.ok(text.includes("disable-model-invocation: true"), "隐藏标记保留");
assert.equal(fs.readFileSync(path.join(userSkills, "alpha", "notes.md"), "utf8"), "附件内容\n", "旁边的附件不动");
assert.ok(listSkillHistory(agentDir, "alpha").length >= 1, "写入留下版本记录");

// Ambiguous names, unknown names and package skills are refused instead of guessing a target.
assert.throws(() => editSkillBody(
	session([
		{ name: "alpha", dir: path.join(userSkills, "alpha"), scope: "user" },
		{ name: "alpha", dir: path.join(cwd, ".pi", "skills", "alpha"), scope: "project" },
	]), { cwd, agentDir }, "alpha", "x"), /同名 Skill/);
assert.throws(() => editSkillBody(one, { cwd, agentDir }, "missing", "x"), /没有找到/);
assert.throws(() => editSkillBody(
	session([{ name: "pkg", dir: "/somewhere/package/skills/pkg", scope: "package" }]), { cwd, agentDir }, "pkg", "x"), /不在可编辑范围/);

// A discovered path outside the root is a claim, not permission: refuse to write there.
const outside = path.join(root, "outside", "evil");
writeSkillFile(path.join(root, "outside"), "evil", "外部", "外部正文");
assert.throws(() => editSkillBody(
	session([{ name: "evil", dir: outside, scope: "user" }]), { cwd, agentDir }, "evil", "x"), /不在可编辑目录内/);
assert.ok(fs.readFileSync(path.join(outside, "SKILL.md"), "utf8").includes("外部正文"), "被拒绝的写入不改文件");

// Project skills are writable too, under the project root.
writeSkillFile(path.join(cwd, ".pi", "skills"), "beta", "beta 说明", "旧");
const project = editSkillBody(
	session([{ name: "beta", dir: path.join(cwd, ".pi", "skills", "beta"), scope: "project" }]),
	{ cwd, agentDir }, "beta", "项目正文");
assert.equal(project.scope, "project");
assert.ok(fs.readFileSync(path.join(cwd, ".pi", "skills", "beta", "SKILL.md"), "utf8").includes("项目正文"));

console.log("skill-edit: 正文写回共用文件，保留说明与附件，越界与冲突被拒绝");
process.exit(0);