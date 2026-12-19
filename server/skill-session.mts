// Per-session Skill disabling. The names live in the session record and only what the model is told
// changes: no file moves, so every other session keeps seeing the Skill exactly as before.

interface SkillEntry {
	name: string;
	description: string;
	filePath: string;
	sourceInfo: { path: string; source: string; scope: string; origin: string };
	disableModelInvocation: boolean;
}

interface SkillCatalog {
	skills: SkillEntry[];
	diagnostics: { type: "warning" | "error" | "collision"; message: string; path?: string }[];
}

interface SessionRecord {
	type: string;
	customType?: string;
	data?: unknown;
}

/** The parts of a session this module needs. */
export interface SkillSession {
	resourceLoader: { getSkills(): SkillCatalog };
	sessionManager: { getBranch(): SessionRecord[]; appendCustomEntry(customType: string, data?: unknown): void };
	// Pi rebuilds the system prompt (and so re-reads the Skill catalog) only through its tool loadout
	// entry point. Re-applying the current tools is the public way to refresh it without a reload.
	setActiveToolsByName?(toolNames: string[]): void;
	getActiveToolNames?(): string[];
}

interface Binding {
	read(): SkillCatalog;
	disabled: Set<string>;
}

const ENTRY = "mobile-skills-disabled";
const bindings = new WeakMap<object, Binding>();

/** Names disabled in this session, from its newest record. The session file is a trust boundary. */
export function disabledSkills(manager: { getBranch(): SessionRecord[] }): string[] {
	const entry = manager.getBranch().findLast(row => row.type === "custom" && row.customType === ENTRY);
	if (!entry || !entry.data || typeof entry.data !== "object") return [];
	const names = (entry.data as { names?: unknown }).names;
	return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
}

/**
 * Keep the model's catalog free of the disabled names. The unfiltered reader is kept here so the catalog
 * the user sees can still list them; wrapping is installed once per session and only the set changes after.
 */
export function bindSkillFilter(session: SkillSession, names: string[]): void {
	const existing = bindings.get(session);
	if (existing) {
		existing.disabled.clear();
		for (const name of names) existing.disabled.add(name);
		return;
	}
	const read = session.resourceLoader.getSkills.bind(session.resourceLoader);
	const binding: Binding = { read, disabled: new Set(names) };
	bindings.set(session, binding);
	session.resourceLoader.getSkills = () => {
		const catalog = read();
		return { ...catalog, skills: catalog.skills.filter(skill => !binding.disabled.has(skill.name)) };
	};
}

/** The catalog as discovered on disk, including the Skills this session disabled. */
export function skillCatalog(session: SkillSession): SkillCatalog {
	return bindings.get(session)?.read() ?? session.resourceLoader.getSkills();
}

/** Persist the disabled names and apply them to this session right away. */
export function setDisabledSkills(session: SkillSession, names: string[]): string[] {
	const unique = [...new Set(names)].sort();
	session.sessionManager.appendCustomEntry(ENTRY, { names: unique });
	bindSkillFilter(session, unique);
	// The previous prompt is already built; without this the next request still declares the Skill.
	if (session.setActiveToolsByName && session.getActiveToolNames) {
		session.setActiveToolsByName(session.getActiveToolNames());
	}
	return unique;
}