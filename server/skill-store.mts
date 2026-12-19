// Skill files the phone may edit: create or change one SKILL.md, move one to the trash, and put it back.
// Nothing here deletes a directory outright, and every path is checked to stay inside a skills root.
import fs from "node:fs";
import path from "node:path";

export type SkillScope = "user" | "project";

export interface SkillRoots {
	/** Personal Skills: the agent dir. */
	user: string;
	/** This project's Skills. */
	project: string;
	/** Where removed Skills wait, never inside either root. */
	trash: string;
	/** Where disabled Skills wait; not scanned by discovery, but kept intact. */
	disabled: string;
}

export function skillRoots(cwd: string, agentDir: string): SkillRoots {
	return {
		user: path.join(agentDir, "skills"),
		project: path.join(cwd, ".pi", "skills"),
		trash: path.join(agentDir, "skills-trash"),
		disabled: path.join(agentDir, "skills-disabled"),
	};
}

export interface SkillEdit {
	at: string;
	scope: SkillScope;
	name: string;
	actor: "user" | "ai" | "restore";
	before: string;
	after: string;
}

export function skillHistoryPath(agentDir: string): string {
	return path.join(agentDir, "skills-history.jsonl");
}

export function recordSkillEdit(agentDir: string, edit: Omit<SkillEdit, "at"> & { at?: string }): SkillEdit {
	const entry: SkillEdit = { at: edit.at ?? new Date().toISOString(), ...edit };
	fs.mkdirSync(agentDir, { recursive: true });
	fs.appendFileSync(skillHistoryPath(agentDir), `${JSON.stringify(entry)}\n`);
	return entry;
}

/** Newest first; a torn line is skipped so one bad write cannot hide the rest. */
export function listSkillHistory(agentDir: string, name?: string, limit = 20): SkillEdit[] {
	let raw: string;
	try {
		raw = fs.readFileSync(skillHistoryPath(agentDir), "utf8");
	} catch {
		return [];
	}
	const entries: SkillEdit[] = [];
	for (const line of raw.split("\n")) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as SkillEdit;
			if (typeof entry.name !== "string" || typeof entry.before !== "string") continue;
			if (name !== undefined && entry.name !== name) continue;
			entries.push(entry);
		} catch {
			// Ignore a torn line.
		}
	}
	return entries.reverse().slice(0, limit);
}

export interface SkillText {
	description: string;
	body: string;
	/** When true the model is told not to invoke it on its own. */
	hidden?: boolean;
}

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** A Skill name has to be a plain directory name: no separators, no traversal. */
export function assertSkillName(name: string): string {
	if (!NAME.test(name)) throw new Error("Skill 名只能用字母数字、点、下划线与连字符，且不能以符号开头");
	return name;
}

/** The directory of one Skill inside a root, refusing anything that would land outside it. */
export function skillDir(root: string, name: string): string {
	const dir = path.resolve(root, assertSkillName(name));
	const base = path.resolve(root);
	if (dir !== path.join(base, name)) throw new Error(`Skill 路径越界：${name}`);
	return dir;
}

function frontmatter(description: string, hidden: boolean | undefined): string {
	// Keep the value on one line: Pi reads these as plain scalars in the header block.
	const oneLine = description.replace(/\s*\n\s*/g, " ").trim();
	return ["---", "name: __NAME__", `description: ${oneLine}`, ...(hidden ? ["disable-model-invocation: true"] : []), "---", ""].join("\n");
}

/** Write one Skill. An existing directory is replaced file by file, so other assets beside SKILL.md stay. */
export function writeSkill(
	root: string,
	name: string,
	text: SkillText,
	options: { agentDir?: string; scope?: SkillScope; actor?: "user" | "ai" } = {},
): { dir: string; file: string } {
	if (!text.description.trim()) throw new Error("Skill 的说明不能为空");
	const dir = skillDir(root, name);
	const file = path.join(dir, "SKILL.md");
	const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
	fs.mkdirSync(dir, { recursive: true });
	const head = frontmatter(text.description, text.hidden).replace("__NAME__", name);
	const body = text.body.trim() ? `${text.body.trim()}\n` : "";
	// Write a sibling first, then swap it in, so a failed write leaves the previous Skill intact.
	const tmp = `${file}.tmp`;
	try {
		fs.writeFileSync(tmp, `${head}\n${body}`);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// A leftover temporary file is harmless.
		}
		throw error;
	}
	if (options.agentDir && options.scope) {
		recordSkillEdit(options.agentDir, {
			scope: options.scope,
			name,
			actor: options.actor ?? "user",
			before,
			after: fs.readFileSync(file, "utf8"),
		});
	}
	return { dir, file };
}

/** Read one Skill's own file, and only that file. */
export function readSkill(root: string, name: string): { file: string; description: string; body: string } {
	const file = path.join(skillDir(root, name), "SKILL.md");
	const raw = fs.readFileSync(file, "utf8");
	const match = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
	const header = match?.[1] ?? "";
	const description = /^description:\s*(.*)$/m.exec(header)?.[1] ?? "";
	return { file, description, body: match ? raw.slice(match[0].length).trim() : raw.trim() };
}

export interface TrashEntry {
	/** Name of the folder inside the trash root. */
	key: string;
	name: string;
	scope: SkillScope;
	at: string;
}

/** Move a Skill out of its root into the trash. The source directory is moved, never copied and deleted. */
export function trashSkill(roots: SkillRoots, scope: SkillScope, name: string): TrashEntry {
	const from = skillDir(roots[scope], name);
	if (!fs.existsSync(from)) throw new Error(`没有这个 Skill：${name}`);
	const at = new Date().toISOString();
	const key = `${at.replace(/[:.]/g, "-")}__${scope}__${name}`;
	const target = path.join(roots.trash, key);
	fs.mkdirSync(roots.trash, { recursive: true });
	fs.renameSync(from, target);
	return { key, name, scope, at };
}

export function listTrash(roots: SkillRoots): TrashEntry[] {
	let names: string[];
	try {
		names = fs.readdirSync(roots.trash);
	} catch {
		return [];
	}
	const entries: TrashEntry[] = [];
	for (const key of names) {
		const parts = key.split("__");
		if (parts.length !== 3) continue;
		const [at, scope, name] = parts as [string, string, string];
		if (scope !== "user" && scope !== "project") continue;
		// The key prefix is the write time as it was stored; keep it verbatim rather than re-parsing it.
		entries.push({ key, name, scope, at: at as string });
	}
	return entries.sort((left, right) => right.key.localeCompare(left.key));
}

/** Put a trashed Skill back. An existing Skill of the same name is never overwritten. */
export function restoreSkill(roots: SkillRoots, key: string): { scope: SkillScope; name: string; dir: string } {
	const parts = key.split("__");
	if (parts.length !== 3) throw new Error("回收站记录无效");
	const [, scope, name] = parts as [string, string, string];
	if (scope !== "user" && scope !== "project") throw new Error("回收站记录无效");
	const from = path.join(roots.trash, key);
	if (!fs.existsSync(from)) throw new Error("回收站里没有这一条");
	const to = skillDir(roots[scope], name);
	if (fs.existsSync(to)) throw new Error(`已经有同名 Skill：${name}，先改名再恢复`);
	fs.mkdirSync(roots[scope], { recursive: true });
	fs.renameSync(from, to);
	return { scope, name, dir: to };
}

/** Remove a trashed entry for good. Kept separate so "empty the trash" is its own explicit action. */
export function dropFromTrash(roots: SkillRoots, key: string): void {
	if (key.includes("/") || key.includes("..")) throw new Error("回收站记录无效");
	const target = path.join(roots.trash, key);
	if (!fs.existsSync(target)) throw new Error("回收站里没有这一条");
	fs.rmSync(target, { recursive: true, force: true });
}

/** Copy a whole directory tree, preserving structure so SKILL.md and its assets keep their relative paths. */
function copyTree(from: string, to: string): void {
	fs.mkdirSync(to, { recursive: true });
	for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
		const source = path.join(from, entry.name);
		const target = path.join(to, entry.name);
		if (entry.isDirectory()) copyTree(source, target);
		else if (entry.isFile()) fs.copyFileSync(source, target);
		// Symlinks and other node types are skipped rather than resolved, so a Skill never follows a link out of its root.
	}
}

/** The directory of one Skill, requiring it to actually hold a SKILL.md before it is treated as a Skill. */
function requireSkillDir(root: string, name: string): string {
	const dir = skillDir(root, name);
	if (!fs.existsSync(path.join(dir, "SKILL.md"))) throw new Error(`这不像一个 Skill，缺少 SKILL.md：${name}`);
	return dir;
}

/** Import a Skill from any source directory into a scope, keeping every asset and its relative path. */
export function importSkill(roots: SkillRoots, scope: SkillScope, name: string, sourceDir: string): { dir: string } {
	const source = path.resolve(sourceDir);
	if (!fs.existsSync(path.join(source, "SKILL.md"))) throw new Error("导入的目录里没有 SKILL.md");
	const target = skillDir(roots[scope], name);
	if (fs.existsSync(target)) throw new Error(`已经有同名 Skill：${name}，先改名再导入`);
	copyTree(source, target);
	return { dir: target };
}

/** Copy a Skill to another scope or name; the source stays, resources and relative paths come along. */
export function copySkill(roots: SkillRoots, fromScope: SkillScope, fromName: string, toScope: SkillScope, toName: string): { dir: string } {
	const source = requireSkillDir(roots[fromScope], fromName);
	const target = skillDir(roots[toScope], toName);
	if (fs.existsSync(target)) throw new Error(`已经有同名 Skill：${toName}，先改名再复制`);
	copyTree(source, target);
	return { dir: target };
}

/** Move a Skill across scopes; the source directory is renamed, never copied and deleted. */
export function moveSkill(roots: SkillRoots, fromScope: SkillScope, fromName: string, toScope: SkillScope, toName: string): { dir: string } {
	const source = requireSkillDir(roots[fromScope], fromName);
	const target = skillDir(roots[toScope], toName);
	if (fs.existsSync(target)) throw new Error(`已经有同名 Skill：${toName}，先改名再移动`);
	fs.mkdirSync(roots[toScope], { recursive: true });
	fs.renameSync(source, target);
	return { dir: target };
}

/** Disable a Skill by moving it out of discovery, or re-enable it by moving it back. Either way the directory is intact. */
export function setSkillEnabled(roots: SkillRoots, scope: SkillScope, name: string, enabled: boolean): { scope: SkillScope; name: string } {
	const inRoot = skillDir(roots[scope], name);
	const inDisabled = path.join(roots.disabled, `${scope}__${name}`);
	if (enabled) {
		if (!fs.existsSync(inDisabled)) throw new Error(`这个 Skill 没有在停用：${name}`);
		if (fs.existsSync(inRoot)) throw new Error(`已经有同名 Skill：${name}，先改名再启用`);
		fs.mkdirSync(roots[scope], { recursive: true });
		fs.renameSync(inDisabled, inRoot);
	} else {
		if (fs.existsSync(inDisabled)) throw new Error(`这个 Skill 已经停用：${name}`);
		if (!fs.existsSync(inRoot)) throw new Error(`没有这个 Skill：${name}`);
		fs.mkdirSync(roots.disabled, { recursive: true });
		fs.renameSync(inRoot, inDisabled);
	}
	return { scope, name };
}

/** The Skills currently disabled, so a disabled Skill can be re-enabled by name. */
export function listDisabled(roots: SkillRoots): { scope: SkillScope; name: string }[] {
	let names: string[];
	try {
		names = fs.readdirSync(roots.disabled);
	} catch {
		return [];
	}
	const entries: { scope: SkillScope; name: string }[] = [];
	for (const key of names) {
		const parts = key.split("__");
		if (parts.length !== 2) continue;
		const [scope, name] = parts as [string, string];
		if (scope !== "user" && scope !== "project") continue;
		entries.push({ scope: scope as SkillScope, name });
	}
	return entries;
}