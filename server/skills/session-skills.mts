// The Skill catalog of a running session: what Pi discovered, where each one came from, and which names
// collide. Only metadata is read here; the body is a separate, explicit read.
import fs from "node:fs";
import path from "node:path";
import { skillCatalog, type SkillSession } from "./skill-session.mts";

interface SourceInfo {
	path: string;
	source: string;
	scope: string;
	origin: string;
}

interface RawSkill {
	name: string;
	description: string;
	filePath: string;
	sourceInfo: SourceInfo;
	disableModelInvocation: boolean;
}

interface RawCollision {
	resourceType: string;
	name: string;
	winnerPath: string;
	loserPath: string;
}

interface RawDiagnostic {
	type: "warning" | "error" | "collision";
	message: string;
	path?: string;
	// Present on collisions: Pi keeps the first loaded Skill and records the one it shadowed.
	collision?: RawCollision;
}

/** The parts of a session this view needs. */
export interface SkillsSource {
	resourceLoader: { getSkills(): { skills: RawSkill[]; diagnostics: RawDiagnostic[] } };
}

export interface SessionSkill {
	name: string;
	description: string;
	filePath: string;
	/** Where it was found: personal agent dir, this project, or a package. */
	scope: string;
	source: string;
	/** True when the model is told not to invoke it on its own. */
	hidden: boolean;
	/** Set when another Skill shares this name; both stay listed so the winner is visible. */
	conflict?: string;
	/** On the losing row: the file that actually loads for this name. */
	coveredBy?: string;
	/** On the winning row: the files it shadows. */
	covers?: string[];
	/** True when this session switched it off: it stays listed here but is no longer declared to the model. */
	disabled?: boolean;
	/** Files sitting beside SKILL.md, by folder. Names only: these are listed, never edited from here. */
	attachments: { folder: string; files: string[] }[];
}

export interface SkillDiagnostic {
	type: "warning" | "error" | "collision";
	message: string;
	path?: string;
}

export interface SessionSkills {
	skills: SessionSkill[];
	/** Anything Pi reported while discovering: undeclared files, broken frontmatter, name collisions. */
	diagnostics: SkillDiagnostic[];
	/** Names this session switched off, newest record first. */
	disabled: string[];
	/** True when the bodies were not read: the catalog lists entries, not content. */
	metadataOnly: true;
}

/** Which root a discovered file belongs to; anything outside both roots came from a package or a path. */
function scopeOfPath(file: string, roots?: { cwd?: string; agentDir?: string }): string {
	if (roots?.agentDir && file.startsWith(`${path.join(roots.agentDir, "skills")}${path.sep}`)) return "user";
	if (roots?.cwd && file.startsWith(`${path.join(roots.cwd, ".pi", "skills")}${path.sep}`)) return "project";
	return "package";
}

/** Files sitting beside one SKILL.md, by folder. Names only: they are listed, never edited from here. */
function attachments(skillFile: string): { folder: string; files: string[] }[] {
	const found: { folder: string; files: string[] }[] = [];
	for (const folder of ["references", "scripts", "assets"]) {
		const dir = path.join(path.dirname(skillFile), folder);
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			continue;
		}
		const files = entries.filter(entry => entry.isFile()).map(entry => entry.name).sort();
		if (files.length > 0) found.push({ folder, files });
	}
	return found;
}

/**
 * List the Skills this session discovered, sorted by name. Two Skills with the same name are both kept and
 * each is marked as a conflict, because the shadowed one is exactly what a reader needs to see.
 */
export function listSessionSkills(
	session: SkillsSource & SkillSession,
	disabled: string[] = [],
	roots?: { cwd?: string; agentDir?: string },
): SessionSkills {
	// The session's own filter hides disabled names from the model; the reader kept aside shows all of them.
	const { skills, diagnostics } = skillCatalog(session);
	const off = new Set(disabled);
	const counts = new Map<string, number>();
	for (const skill of skills) counts.set(skill.name, (counts.get(skill.name) ?? 0) + 1);
	// Pi keeps the first load and drops the shadowed file, so the loser only survives in the diagnostic.
	const collisions = diagnostics
		.map((entry) => entry.collision)
		.filter((collision): collision is RawCollision => collision?.resourceType === "skill");
	const covered = new Map<string, string[]>();
	for (const collision of collisions) {
		// Compare resolved paths: Pi reports the same file in its own normalization.
		const key = path.resolve(collision.winnerPath);
		const list = covered.get(key) ?? [];
		list.push(collision.loserPath);
		covered.set(key, list);
	}
	const listed = skills
		.map((skill) => {
			const shared = counts.get(skill.name) ?? 0;
			return {
				name: skill.name,
				description: skill.description,
				filePath: skill.filePath,
				scope: skill.sourceInfo.scope,
				source: skill.sourceInfo.source,
				hidden: skill.disableModelInvocation,
				attachments: attachments(skill.filePath),
				...(off.has(skill.name) ? { disabled: true } : {}),
				...(shared > 1 ? { conflict: `同名 Skill 出现 ${shared} 次，实际使用哪一个由加载顺序决定` } : {}),
				...(covered.has(path.resolve(skill.filePath)) ? { covers: covered.get(path.resolve(skill.filePath)) } : {}),
			};
		})
		.sort((left, right) => left.name.localeCompare(right.name) || left.filePath.localeCompare(right.filePath));
	// Every shadowed file still belongs on this list: hiding it makes the user think the Skill is gone.
	const shadowed = collisions.flatMap((collision): SessionSkill[] => {
		if (skills.some((skill) => skill.filePath === collision.loserPath)) return [];
		let raw: string;
		try {
			raw = fs.readFileSync(collision.loserPath, "utf8");
		} catch {
			return [];
		}
		return [{
			name: collision.name,
			description: /^description:\s*(.+)$/m.exec(raw)?.[1]?.trim() ?? "",
			filePath: collision.loserPath,
			scope: scopeOfPath(collision.loserPath, roots),
			source: "local",
			hidden: /disable-model-invocation:\s*true/m.test(raw),
			coveredBy: collision.winnerPath,
			attachments: attachments(collision.loserPath),
		}];
	});
	const scopeRank: Record<string, number> = { user: 0, project: 1, path: 2, package: 3 };
	const ordered = [...listed, ...shadowed].sort((left, right) =>
		(scopeRank[left.scope] ?? 9) - (scopeRank[right.scope] ?? 9)
		|| left.name.localeCompare(right.name)
		|| Number(Boolean(left.coveredBy)) - Number(Boolean(right.coveredBy))
		|| left.filePath.localeCompare(right.filePath));
	return {
		skills: ordered,
		diagnostics: diagnostics.map((entry) => ({
			type: entry.type,
			message: entry.message,
			...(entry.path ? { path: entry.path } : {}),
		})),
		disabled: [...off].sort(),
		metadataOnly: true,
	};
}