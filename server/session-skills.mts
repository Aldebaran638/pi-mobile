// The Skill catalog of a running session: what Pi discovered, where each one came from, and which names
// collide. Only metadata is read here; the body is a separate, explicit read.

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
	/** True when the bodies were not read: the catalog lists entries, not content. */
	metadataOnly: true;
}

/**
 * List the Skills this session discovered, sorted by name. Two Skills with the same name are both kept and
 * each is marked as a conflict, because the shadowed one is exactly what a reader needs to see.
 */
export function listSessionSkills(session: SkillsSource): SessionSkills {
	const { skills, diagnostics } = session.resourceLoader.getSkills();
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
		metadataOnly: true,
	};
}