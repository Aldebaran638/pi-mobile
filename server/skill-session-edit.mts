// Write one Skill body back to its own SKILL.md, and move one row to the trash in its own scope.
// Every session shares these files, so this is the single place where a session-level action reaches disk.
import fs from "node:fs";
import path from "node:path";
import { listSessionSkills } from "./session-skills.mts";
import type { SkillSession } from "./skill-session.mts";
import { readSkill, skillRoots, trashSkill, writeSkill, type SkillScope } from "./skill-store.mts";

export interface EditTarget {
	/** Project directory the session works in; decides which root counts as "this project". */
	cwd: string;
	agentDir: string;
}

interface Located {
	name: string;
	file: string;
	scope: SkillScope;
	root: string;
	hidden: boolean;
}

/**
 * Resolve one row of the session's Skill list to a file we may write. A covered (shadowed) row is only
 * reachable by its path, because Pi already removed it from the loaded catalog by name.
 */
function locate(session: SkillSession, target: EditTarget, name: string, file?: string): Located {
	const rows = listSessionSkills(session, [], { cwd: target.cwd, agentDir: target.agentDir }).skills
		.filter(row => row.name === name && (!file || row.filePath === file));
	if (rows.length === 0) throw new Error(`没有找到 Skill：${name}`);
	if (rows.length > 1) throw new Error(`同名 Skill 有 ${rows.length} 个，先指明是哪一条`);
	const row = rows[0];
	if (row.scope !== "user" && row.scope !== "project") throw new Error(`这个 Skill 来自 ${row.scope}，不在可编辑范围`);
	const root = skillRoots(target.cwd, target.agentDir)[row.scope];
	const inside = path.relative(fs.realpathSync(root), fs.realpathSync(path.dirname(row.filePath)));
	if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) throw new Error("这个 Skill 的路径不在可编辑目录内");
	return { name: row.name, file: row.filePath, scope: row.scope, root, hidden: row.hidden };
}

/** Replace the body of one row, keeping its description and hidden flag. */
export function editSkillBody(
	session: SkillSession,
	target: EditTarget,
	name: string,
	body: string,
	file?: string,
): { file: string; scope: SkillScope } {
	const found = locate(session, target, name, file);
	const current = readSkill(found.root, found.name);
	const written = writeSkill(found.root, found.name, { description: current.description, body, hidden: found.hidden },
		{ agentDir: target.agentDir, scope: found.scope, actor: "user" });
	return { file: written.file, scope: found.scope };
}

/** The body as it sits on disk right now, for the editor to start from. */
export function readSkillBody(
	session: SkillSession,
	target: EditTarget,
	name: string,
	file?: string,
): { scope: SkillScope; file: string; description: string; body: string } {
	const found = locate(session, target, name, file);
	const current = readSkill(found.root, found.name);
	return { scope: found.scope, file: current.file, description: current.description, body: current.body };
}

/** Move one row to the trash inside its own scope, keeping its folder intact. */
export function trashSkillAt(
	session: SkillSession,
	target: EditTarget,
	name: string,
	file?: string,
): { scope: SkillScope; key: string } {
	const found = locate(session, target, name, file);
	const entry = trashSkill(skillRoots(target.cwd, target.agentDir), found.scope, found.name);
	return { scope: found.scope, key: entry.key };
}