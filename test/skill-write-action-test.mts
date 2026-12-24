// skill.write tool_use action: an explicit instruction writes a Skill and records an ai version;
// allow mode grants it without a dialog; plan mode blocks the direct write both at the gate and in execute.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAgentSession, SessionManager } from "../server/agent/pi.mts";
import { MobileCollaboration, skillDraftAction, skillWriteAction } from "../server/agent/collaboration.mts";
import { Handoff } from "../server/sessions/handoff.mts";
import { skillRoots, listSkillHistory } from "../server/skills/skill-store.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mobile-skill-write-"));
process.env.PI_OFFLINE = "1";
process.env.PI_CODING_AGENT_DIR = root;
try {
	fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: { fixture: {
		baseUrl: "http://127.0.0.1:1", api: "openai-completions", apiKey: "fixture", models: [{ id: "local" }],
	} } }));
	fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "local" }));
	const manager = SessionManager.create(root, path.join(root, "sessions"));
	manager.appendMessage({ role: "user", content: "hello", timestamp: Date.now() });
	const { session } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: manager });
	const mobile = new MobileCollaboration(root, () => () => {});
	const install = session.setInteractiveHooks.bind(session);
	let hooks: Parameters<typeof install>[0];
	session.setInteractiveHooks = value => { hooks = value; install(value); };
	await mobile.attach(session, new Handoff());
	mobile.setPermissionMode("allow");
	const skillWrite = skillWriteAction(root, root, mobile.collaboration);
	const input = { scope: "project", name: "cart-help", description: "Shopping cart helper", body: "Use the cart API." };

	// allow mode grants the action without a dialog.
	assert.equal(await hooks.approve("tool_use", { action: "skill.write", input }), undefined, "no dialog in allow mode");
	// The explicit instruction writes the Skill and records an ai version.
	const written = await skillWrite.execute(input);
	assert.match(String(written), /已写入 Skill cart-help/);
	const roots = skillRoots(root, root);
	const file = path.join(roots.project, "cart-help", "SKILL.md");
	assert.ok(fs.existsSync(file), "the Skill file is written");
	assert.match(fs.readFileSync(file, "utf8"), /name: cart-help/);
	const history = listSkillHistory(root, "cart-help");
	assert.equal(history.length, 1, "one version recorded");
	assert.equal(history[0].actor, "ai", "the write is attributed to the ai");
	assert.match(history[0].after, /Shopping cart helper/);

	// Plan mode: the gate blocks the direct write, and execute refuses it as a second layer.
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, true);
	assert.match(String(await hooks.approve("tool_use", { action: "skill.write", input })), /blocks/i, "plan mode blocks the write");
	assert.throws(() => skillWrite.execute(input), /计划模式/, "execute also refuses in plan mode");
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);

	// Draft: the AI proposes from selected material but nothing is saved until the user confirms.
	// Use a fresh name so its history starts empty (cart-help was already written above).
	const skillDraft = skillDraftAction(mobile.collaboration);
	const draftInput = { scope: "project", name: "cart-draft", description: "Drafted cart helper", body: "Draft body from selected material." };
	assert.equal(await hooks.approve("tool_use", { action: "skill.draft", input: draftInput }), undefined, "no dialog in allow mode");
	const drafted = await skillDraft.execute(draftInput);
	assert.match(String(drafted), /Skill 草稿，尚未保存/);
	assert.match(String(drafted), /名称：cart-draft/);
	const draftFile = path.join(roots.project, "cart-draft", "SKILL.md");
	assert.ok(!fs.existsSync(draftFile), "the draft does NOT write a file");
	assert.equal(listSkillHistory(root, "cart-draft").length, 0, "the draft records no version");
	// The user confirms: the model now writes via skill.write, which lands the file.
	const confirmed = await skillWrite.execute(draftInput);
	assert.match(String(confirmed), /已写入 Skill cart-draft/);
	assert.ok(fs.existsSync(draftFile), "confirming writes the file");
	assert.equal(listSkillHistory(root, "cart-draft").length, 1, "the confirmation records one version");
	// The user instead refuses: a fresh draft for a different name leaves nothing behind.
	const refused = await skillDraft.execute({ scope: "project", name: "never-saved", description: "x", body: "y" });
	assert.match(String(refused), /Skill 草稿，尚未保存/);
	assert.ok(!fs.existsSync(path.join(roots.project, "never-saved", "SKILL.md")), "a refused draft writes nothing");

	// Plan mode: the gate blocks the draft too, and execute refuses it as a second layer.
	await mobile.togglePlanMode();
	assert.match(String(await hooks.approve("tool_use", { action: "skill.draft", input: draftInput })), /blocks/i, "plan mode blocks the draft");
	assert.throws(() => skillDraft.execute(draftInput), /计划模式/, "execute also refuses the draft in plan mode");
	await mobile.togglePlanMode();
	assert.equal(mobile.collaboration.active, false);

	await mobile.shutdown(true);
	session.dispose();
	console.log("PASS skill.write + skill.draft: write records ai version, draft saves nothing until confirmed, both refused in plan mode");
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
