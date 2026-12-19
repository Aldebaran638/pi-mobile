// Write one Skill body back to its own SKILL.md. Every session shares this file, so this is the single
// place where a session-level edit reaches the disk; the catalog view and disabling stay per session.
import fs from "node:fs";
import path from "node:path";
import { readSkill, skillRoots, writeSkill, type SkillScope } from "./skill-store.mts";
import { skillCatalog, type SkillSession } from "./skill-session.mts";

export interface EditTarget {
	/** Project directory the session works in; decides which root counts as "this project". */
	cwd: string;
	agentDir: string;
}

/**
 * Replace the body of one Skill, keeping its description and hidden flag. Refuses when the name is
 * ambiguous, comes from a package, or resolves outside the root we would write to: the discovered path
 * is a claim, not permission.
 */
export function editSkillBody(
	session: SkillSession,
	target: EditTarget,
	name: string,
	body: string,
): { file: string; scope: SkillScope } {
	const rows = skillCatalog(session).skills.filter(row => row.name === name);
	if (rows.length === 0) throw new Error(`没有找到 Skill：${name}`);
	if (rows.length > 1) throw new Error(`同名 Skill 有 ${rows.length} 个，先解决冲突再改正文`);
	const row = rows[0];
	const scope = row.sourceInfo.scope;
	if (scope !== "user" && scope !== "project") throw new Error(`这个 Skill 来自 ${scope}，不在可编辑范围`);
	const root = skillRoots(target.cwd, target.agentDir)[scope];
	const inside = path.relative(fs.realpathSync(root), fs.realpathSync(path.dirname(row.filePath)));
	if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) throw new Error("这个 Skill 的路径不在可编辑目录内");
	const current = readSkill(root, name);
	const written = writeSkill(root, name, { description: current.description, body, hidden: row.disableModelInvocation },
		{ agentDir: target.agentDir, scope, actor: "user" });
	return { file: written.file, scope };
}