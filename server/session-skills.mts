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

interface RawDiagnostic {
	type: "warning" | "error" | "collision";
	message: string;
	path?: string;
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
export function listSessionSkills(session: SkillsSource & SkillSession, disabled: string[] = []): SessionSkills {
	// The session's own filter hides disabled names from the model; the reader kept aside shows all of them.
	const { skills, diagnostics } = skillCatalog(session);
	const off = new Set(disabled);
	const counts = new Map<string, number>();
	for (const skill of skills) counts.set(skill.name, (counts.get(skill.name) ?? 0) + 1);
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
			};
		})
		.sort((left, right) => left.name.localeCompare(right.name) || left.filePath.localeCompare(right.filePath));
	return {
		skills: listed,
		diagnostics: diagnostics.map((entry) => ({
			type: entry.type,
			message: entry.message,
			...(entry.path ? { path: entry.path } : {}),
		})),
		disabled: [...off].sort(),
		metadataOnly: true,
	};
}