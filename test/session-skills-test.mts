// The Skill catalog: what was discovered, where it came from, which names collide, and no bodies.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";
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

// Grouped by scope (personal first), then by name, then path, so same-named entries keep a stable order.
assert.deepEqual(
	view.skills.map((entry) => `${entry.name}@${entry.scope}`),
	["quiet@user", "review@user", "deploy@project", "review@project"],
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
// Pi keeps the first load: the personal Skill wins a name collision, and the project one is recorded
// as shadowed. Both must stay on the list, because hiding the loser looks like the Skill vanished.
const collisionRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skill-collision-"));
const collisionAgent = path.join(collisionRoot, "agent");
const collisionCwd = path.join(collisionRoot, "work");
for (const [root, description] of [[path.join(collisionAgent, "skills"), "个人的说明"], [path.join(collisionCwd, ".pi", "skills"), "项目的说明"]]) {
	fs.mkdirSync(path.join(root, "dup"), { recursive: true });
	fs.writeFileSync(path.join(root, "dup", "SKILL.md"), `---\nname: dup\ndescription: ${description}\n---\n\n正文\n`);
}
const loader = new DefaultResourceLoader({ cwd: collisionCwd, agentDir: collisionAgent });
await loader.reload();
const collisionView = listSessionSkills({ resourceLoader: loader, sessionManager: { getBranch: () => [], appendCustomEntry: () => "" } },
	[], { cwd: collisionCwd, agentDir: collisionAgent });
const dupRows = collisionView.skills.filter(row => row.name === "dup");
assert.equal(dupRows.length, 2, "同名两行都在");
const winner = dupRows.find(row => !row.coveredBy);
const shadowed = dupRows.find(row => row.coveredBy);
assert.ok(winner && shadowed, "一行生效、一行被覆盖");
console.log("collision winner scope:", winner.scope, "shadowed scope:", shadowed.scope);
assert.equal(winner.scope, "project", "项目 Skill 生效：后加载的覆盖个人");
assert.equal(shadowed.scope, "user", "个人那个被覆盖");
assert.ok(shadowed.description.includes("个人的说明"), "被覆盖行仍能读到自己的说明");
assert.ok(winner.covers?.some((file) => file.includes(path.join("agent", "skills"))), "生效行记下它覆盖了谁（个人那个）");
console.log("PASS collision: 同名两行都在，项目覆盖个人");
