// The Skill catalog: what was discovered, where it came from, which names collide, and no bodies.
import assert from "node:assert/strict";
import { listSessionSkills } from "../server/session-skills.mts";

const skill = (name: string, scope: string, source: string, path: string, hidden = false) => ({
	name,
	description: `${name} 的说明`,
	filePath: path,
	sourceInfo: { path, source, scope, origin: "top-level" },
	disableModelInvocation: hidden,
});

const session = {
	resourceLoader: {
		getSkills: () => ({
			skills: [
				skill("review", "user", "agent", "/home/u/.pi/agent/skills/review/SKILL.md"),
				skill("deploy", "project", "repo", "/w/.pi/skills/deploy/SKILL.md"),
				// Same name from a package: both stay listed so the shadowed one is visible.
				skill("review", "project", "team-pack", "/w/.pi/skills/review/SKILL.md"),
				skill("quiet", "user", "agent", "/home/u/.pi/agent/skills/quiet/SKILL.md", true),
			],
			diagnostics: [
				{ type: "collision" as const, message: "同名 Skill：review", path: "/w/.pi/skills/review/SKILL.md" },
				{ type: "warning" as const, message: "缺少 description，未声明给模型", path: "/w/.pi/skills/loose/SKILL.md" },
			],
		}),
	},
};

const view = listSessionSkills(session);

// Sorted by name, then path, so two same-named entries have a stable order.
assert.deepEqual(
	view.skills.map((entry) => `${entry.name}@${entry.scope}`),
	["deploy@project", "quiet@user", "review@user", "review@project"],
);

// Provenance is reported, not guessed.
assert.equal(view.skills.find((entry) => entry.name === "deploy")?.source, "repo");
assert.equal(view.skills.find((entry) => entry.name === "deploy")?.filePath, "/w/.pi/skills/deploy/SKILL.md");
assert.equal(view.skills.find((entry) => entry.name === "quiet")?.hidden, true, "a Skill the model may not invoke is marked");

// A shared name marks both entries instead of keeping one.
const reviews = view.skills.filter((entry) => entry.name === "review");
assert.equal(reviews.length, 2, "both same-named Skills are kept");
assert.ok(reviews.every((entry) => entry.conflict?.includes("同名 Skill 出现 2 次")), "both are marked as a conflict");
assert.equal(view.skills.find((entry) => entry.name === "deploy")?.conflict, undefined, "a unique name carries no conflict");

// Diagnostics travel as Pi reported them, so an undeclared or broken Skill is explained.
assert.deepEqual(view.diagnostics.map((entry) => entry.type), ["collision", "warning"]);
assert.match(view.diagnostics[1]?.message ?? "", /未声明/);

// The catalog never contains bodies: reading content stays a separate, explicit step.
assert.equal(view.metadataOnly, true);
assert.ok(view.skills.every((entry) => !("body" in entry) && !("content" in entry)));
assert.ok(view.skills.every((entry) => typeof entry.description === "string"));

// An environment with no Skills is a valid answer.
const empty = listSessionSkills({ resourceLoader: { getSkills: () => ({ skills: [], diagnostics: [] }) }, sessionManager: { getBranch: () => [], appendCustomEntry: () => "" } });
assert.deepEqual(empty, { skills: [], diagnostics: [], disabled: [], metadataOnly: true });

console.log("PASS session skills: discovery, provenance, shared names marked on every entry, no bodies");