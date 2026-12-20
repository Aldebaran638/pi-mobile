// The Skill management center: read the file-level catalog and dispatch the phone's edits.
// Every operation goes through skill-store, so a Skill's assets and relative paths always travel with it.
import http from "node:http";
import path from "node:path";
import {
	copySkill,
	dropFromTrash,
	importSkill,
	listDisabled,
	listSkillHistory,
	listTrash,
	moveSkill,
	readSkill,
	restoreSkill,
	setSkillEnabled,
	skillRoots,
	trashSkill,
	writeSkill,
	type SkillScope,
} from "./skill-store.mts";
import fs from "node:fs";

export interface SkillRow {
	name: string;
	description: string;
	/** True when the model is told not to invoke this one on its own. */
	hidden: boolean;
	/** The SKILL.md on disk; the body is read through its own action, never mixed into the catalog. */
	file: string;
}

export interface SkillCatalog {
	skills: Record<SkillScope, SkillRow[]>;
	trash: { key: string; name: string; scope: SkillScope; at: string }[];
	disabled: { scope: SkillScope; name: string }[];
	history: { at: string; scope: SkillScope; name: string; actor: string; before: string; after: string }[];
}

/**
 * The catalog as it sits on disk: metadata only, no bodies, so the directory never drags text along.
 * Without a cwd there is no project identity, so only the personal scope is reported — never the
 * server process's own working directory.
 */
export function skillsStatus(cwd: string | undefined, agentDir: string): SkillCatalog {
	const roots = skillRoots(cwd ?? "", agentDir);
	const personalOnly = <T extends { scope: SkillScope }>(rows: T[]): T[] => (cwd ? rows : rows.filter((row) => row.scope === "user"));
	const scan = (scope: SkillScope): SkillRow[] => {
		if (!cwd && scope === "project") return [];
		let names: string[];
		try {
			names = fs.readdirSync(roots[scope], { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
		} catch {
			return [];
		}
		return names
			.filter((name) => fs.existsSync(path.join(roots[scope], name, "SKILL.md")))
			.map((name) => {
				const { description, file } = readSkill(roots[scope], name);
				const hidden = /disable-model-invocation:\s*true/m.test(fs.readFileSync(file, "utf8"));
				return { name, description, hidden, file };
			})
			.sort((left, right) => left.name.localeCompare(right.name));
	};
	const history = personalOnly(listSkillHistory(agentDir, undefined, 20).map((entry) => ({
		at: entry.at,
		scope: entry.scope,
		name: entry.name,
		actor: entry.actor,
		before: entry.before,
		after: entry.after,
	})));
	return { skills: { user: scan("user"), project: cwd ? scan("project") : [] },
		trash: personalOnly(listTrash(roots)), disabled: personalOnly(listDisabled(roots)), history };
}

function scopeOf(value: unknown): SkillScope | undefined {
	return value === "user" || value === "project" ? value : undefined;
}
function nameOf(value: unknown): string {
	return typeof value === "string" ? value : "";
}

/** The phone's write actions. The read action returns just one Skill's body; everything else returns the whole catalog. */
export async function writeSkillSetting(req: http.IncomingMessage, cwd: string | undefined, agentDir: string): Promise<{ code: number; body: unknown }> {
	const body = await readBody(req);
	if (!body) return { code: 400, body: { error: "请求格式不对" } };
	const roots = skillRoots(cwd ?? "", agentDir);
	/** A project write needs the project it belongs to; the server's own cwd is not that project. */
	const rootFor = (scope: SkillScope): string => {
		if (scope === "project" && !cwd) throw new Error("改项目 Skill 需要先打开那个目录");
		return roots[scope];
	};
	const needProjectCwd = (...scopes: SkillScope[]) => {
		if (!cwd && scopes.includes("project")) throw new Error("改项目 Skill 需要先打开那个目录");
	};
	const action = typeof body.action === "string" ? body.action : "";
	try {
		switch (action) {
			case "read": {
				const scope = scopeOf(body.scope);
				const name = nameOf(body.name);
				if (!scope) return { code: 400, body: { error: "缺作用域" } };
				const { description, body: text, file } = readSkill(rootFor(scope), name);
				return { code: 200, body: { scope, name, description, body: text, file } };
			}
			case "edit": {
				const scope = scopeOf(body.scope);
				if (!scope) return { code: 400, body: { error: "缺作用域" } };
				const description = typeof body.description === "string" ? body.description : "";
				const text = typeof body.body === "string" ? body.body : "";
				writeSkill(rootFor(scope), nameOf(body.name), { description, body: text, hidden: body.hidden === true }, { agentDir, scope, actor: "user" });
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "import": {
				const scope = scopeOf(body.scope);
				const sourceDir = typeof body.sourceDir === "string" ? body.sourceDir : "";
				if (!scope) return { code: 400, body: { error: "缺作用域" } };
				if (!sourceDir) return { code: 400, body: { error: "缺来源目录" } };
				needProjectCwd(scope);
				importSkill(roots, scope, nameOf(body.name), sourceDir);
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "copy": {
				const from = scopeOf(body.fromScope);
				const to = scopeOf(body.toScope);
				if (!from || !to) return { code: 400, body: { error: "缺作用域" } };
				needProjectCwd(from, to);
				copySkill(roots, from, nameOf(body.fromName), to, nameOf(body.toName));
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "move": {
				const from = scopeOf(body.fromScope);
				const to = scopeOf(body.toScope);
				if (!from || !to) return { code: 400, body: { error: "缺作用域" } };
				needProjectCwd(from, to);
				moveSkill(roots, from, nameOf(body.fromName), to, nameOf(body.toName));
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "enable": {
				const scope = scopeOf(body.scope);
				if (!scope) return { code: 400, body: { error: "缺作用域" } };
				if (typeof body.enabled !== "boolean") return { code: 400, body: { error: "缺 enabled" } };
				needProjectCwd(scope);
				setSkillEnabled(roots, scope, nameOf(body.name), body.enabled);
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "trash": {
				const scope = scopeOf(body.scope);
				if (!scope) return { code: 400, body: { error: "缺作用域" } };
				needProjectCwd(scope);
				trashSkill(roots, scope, nameOf(body.name));
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "restore": {
				restoreSkill(roots, typeof body.key === "string" ? body.key : "");
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			case "drop": {
				dropFromTrash(roots, typeof body.key === "string" ? body.key : "");
				return { code: 200, body: skillsStatus(cwd, agentDir) };
			}
			default:
				return { code: 400, body: { error: "action 不对" } };
		}
	} catch (error) {
		return { code: 409, body: { error: error instanceof Error ? error.message : String(error) } };
	}
}

async function readBody(req: http.IncomingMessage, limit = 200_000): Promise<Record<string, unknown> | undefined> {
	let text = "";
	req.setEncoding("utf8");
	for await (const chunk of req) {
		text += chunk;
		if (text.length > limit) return undefined;
	}
	try {
		const parsed: unknown = JSON.parse(text);
		return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}
