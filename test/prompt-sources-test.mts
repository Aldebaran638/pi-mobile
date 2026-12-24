// The catalog reports what exists, where it lives and what it says, and invents nothing for absent files.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listPromptSources } from "../server/prompts/prompt-sources.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-prompt-sources-"));
const cwd = path.join(root, "project");
const agentDir = path.join(root, "agent");
fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });
fs.mkdirSync(agentDir, { recursive: true });

try {
	fs.writeFileSync(path.join(agentDir, "APPEND_SYSTEM.md"), "global appendix");
	fs.writeFileSync(path.join(cwd, "AGENTS.md"), "project rules");
	fs.writeFileSync(path.join(cwd, ".pi", "SYSTEM.md"), "project system");

	const catalog = listPromptSources({ cwd, agentDir });
	const byId = new Map(catalog.map(item => [item.id, item]));

	// 1. Files that exist are reported with their text and real location.
	for (const [id, expected] of [["append-global", "global appendix"], ["agents", "project rules"], ["system-project", "project system"]] as const) {
		const entry = byId.get(id);
		assert.ok(entry, `${id} is in the catalog`);
		assert.equal(entry.present, true, `${id} is present`);
		assert.equal(entry.text, expected, `${id} text matches the file`);
		assert.ok(path.isAbsolute(entry.location), `${id} reports a real path`);
	}

	// 2. Files that do not exist are listed but carry no invented text.
	const absent = byId.get("system-global");
	assert.ok(absent);
	assert.equal(absent.present, false, "a missing file is not present");
	assert.equal(absent.text, undefined, "a missing file contributes no text");
	assert.ok(catalog.some(item => item.id === "agents-override" && !item.present), "optional project files are listed too");

	// 3. Mobile text and code locations are reported by location, without pretending to be files.
	const plan = byId.get("mobile-plan-mode");
	assert.ok(plan);
	assert.equal(plan.kind, "mode");
	assert.match(plan.location, /plan-draft\.mts/);
	assert.equal(plan.text, undefined, "code-owned text is not summarised as if it were read");
	assert.equal(byId.get("tool-use")?.kind, "tool");
	assert.equal(byId.get("compaction")?.kind, "compaction");

	// 4. Skills join the catalog with their own scope.
	const skillPath = path.join(cwd, ".pi/skills/demo.md");
	fs.mkdirSync(path.dirname(skillPath), { recursive: true });
	fs.writeFileSync(skillPath, "---\nname: demo\n---\nbody");
	const withSkill = listPromptSources({ cwd, agentDir, skills: [{ name: "demo", path: skillPath }, { name: "gone", path: path.join(cwd, ".pi/skills/missing.md") }] });
	const demo = withSkill.find(item => item.id === "skill:demo");
	assert.ok(demo);
	assert.equal(demo.present, true);
	assert.equal(demo.scope, "project", "a project skill is scoped to the project");
	assert.match(demo.text ?? "", /body/);
	const gone = withSkill.find(item => item.id === "skill:gone");
	assert.ok(gone);
	assert.equal(gone.present, false, "a skill that cannot be read is reported as absent");
	assert.equal(gone.text, undefined);

	// 5. Ordering is stable and every entry names a location.
	assert.deepEqual(catalog.map(item => item.id).slice(0, 3), ["pi-system", "system-global", "system-project"]);
	assert.ok(catalog.every(item => item.location.length > 0 && item.label.length > 0));

	// 6. Order and layer follow the request: system text, then tool declarations, then extra messages.
	const ordered = [...catalog].sort((a, b) => a.order - b.order);
	assert.equal(ordered[0]?.id, "pi-system", "the base prompt comes first");
	assert.ok(ordered.findIndex(item => item.id === "tool-use") > ordered.findIndex(item => item.id === "agents"), "tool declarations come after project rules");
	assert.equal(byId.get("tool-use")?.layer, "tools");
	assert.equal(byId.get("mobile-plan-mode")?.layer, "messages");
	assert.equal(byId.get("mobile-plan-mode")?.dynamic, true, "mode text changes per turn");

	// 7. A project file replaces the global one, and the replaced entry is marked instead of hidden.
	fs.writeFileSync(path.join(cwd, ".pi", "APPEND_SYSTEM.md"), "project appendix");
	const shadowed = listPromptSources({ cwd, agentDir });
	const globalAppend = shadowed.find(item => item.id === "append-global");
	assert.ok(globalAppend);
	assert.equal(globalAppend.present, true, "a replaced source still shows that it exists");
	assert.equal(globalAppend.shadowedBy, "append-project", "the winner is named");

	// 8. AGENTS.override replaces AGENTS.md; both stay visible.
	fs.writeFileSync(path.join(cwd, "AGENTS.override.md"), "override rules");
	const overridden = listPromptSources({ cwd, agentDir });
	assert.equal(overridden.find(item => item.id === "agents")?.shadowedBy, "agents-override");
	assert.equal(overridden.find(item => item.id === "agents-override")?.present, true);

	// 9. Two skills with the same name are reported as a conflict.
	const otherSkill = path.join(cwd, ".pi/skills2/demo.md");
	fs.mkdirSync(path.dirname(otherSkill), { recursive: true });
	fs.writeFileSync(otherSkill, "---\nname: demo\n---\nother body");
	const conflicting = listPromptSources({ cwd, agentDir, skills: [{ name: "demo", path: skillPath }, { name: "demo", path: otherSkill }] });
	const conflicted = conflicting.filter(item => item.conflict);
	assert.equal(conflicted.length, 2, "both copies are marked");
	assert.match(conflicted[0]?.conflict ?? "", /同名 Skill/);

	console.log(`PASS prompt sources: ${catalog.length} entries, order, shadowing and conflicts reported`);
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);