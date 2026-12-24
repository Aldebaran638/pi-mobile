// The Skill management center endpoint: the catalog is metadata only, and every write action goes through skill-store.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { skillRoots, writeSkill } from "../server/skills/skill-store.mts";
import { skillsStatus, writeSkillSetting } from "../server/skills/skills-api.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skills-api-"));
const cwd = path.join(scratch, "work");
const agent = path.join(scratch, "agent");
fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(agent, { recursive: true });

const roots = skillRoots(cwd, agent);

// The catalog lists metadata only: no body text leaks into the directory.
writeSkill(roots.user, "review", { description: "审阅改动", body: "这是正文，不应出现在目录里", hidden: true }, { agentDir: agent, scope: "user", actor: "user" });
writeSkill(roots.project, "deploy", { description: "部署", body: "部署正文" }, { agentDir: agent, scope: "project", actor: "user" });
const catalog = skillsStatus(cwd, agent);
assert.equal(catalog.skills.user.length, 1);
assert.equal(catalog.skills.user[0].name, "review");
assert.equal(catalog.skills.user[0].hidden, true);
assert.equal(catalog.skills.project[0].name, "deploy");
// The skill rows carry no body text; the version history legitimately keeps before/after.
assert.ok(!JSON.stringify(catalog.skills).includes("这是正文"));
assert.ok(JSON.stringify(catalog.history).includes("这是正文"), "history keeps the edited body for restore");
// History is recorded for edits that pass an agentDir.
assert.ok(catalog.history.length >= 2);

// The read action returns just one Skill's body, never the whole catalog.
// Without a cwd there is no project identity: the personal scope only, never the server's own directory.
const personal = skillsStatus(undefined, agent);
assert.deepEqual(personal.skills.project, [], "无 cwd 时不列任何项目 Skill");
assert.deepEqual(personal.skills.user.map((row) => row.name).sort(), ["review"]);
assert.ok(personal.disabled.every((row) => row.scope === "user"), "停用列表只列个人范围");
assert.ok(personal.trash.every((row) => row.scope === "user"), "回收站只列个人范围");
assert.ok(personal.history.every((row) => row.scope === "user"), "改动历史只列个人范围");

/** A request body shaped like the real one, so the write path is exercised the same way. */
const body = (payload: unknown) => ({ setEncoding() { return this; }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(payload)); } }) as never;

const refused = await writeSkillSetting(body({ action: "edit", scope: "project", name: "deploy", description: "部署", body: "改写" }), undefined, agent);
assert.equal(refused.code, 409);
assert.match(String((refused.body as { error: string }).error), /先打开那个目录/);
assert.ok(fs.readFileSync(path.join(roots.project, "deploy", "SKILL.md"), "utf8").includes("部署正文"), "被拒绝的写入不改项目文件");

writeSkill(roots.user, "extra", { description: "额外", body: "旧正文" }, { agentDir: agent, scope: "user", actor: "user" });
const personalEdit = await writeSkillSetting(body({ action: "edit", scope: "user", name: "extra", description: "额外", body: "新的正文" }), undefined, agent);
assert.equal(personalEdit.code, 200, "个人 Skill 仍然可以改");
assert.ok(fs.readFileSync(path.join(roots.user, "extra", "SKILL.md"), "utf8").includes("新的正文"));

const read = writeSkillSetting({ setEncoding() { return this; }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: "read", scope: "user", name: "review" })); } } as never, cwd, agent);
const readRes = await read;
assert.equal(readRes.code, 200);
assert.equal((readRes.body as { body: string }).body, "这是正文，不应出现在目录里");

// A missing Skill is a readable error, not a crash.
const missing = await writeSkillSetting({ setEncoding() { return this; }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: "read", scope: "user", name: "ghost" })); } } as never, cwd, agent);
assert.equal(missing.code, 409);

// A bad action is refused before any file is touched.
const badAction = await writeSkillSetting({ setEncoding() { return this; }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: "warp" })); } } as never, cwd, agent);
assert.equal(badAction.code, 400);

// A write with no scope is refused.
const noScope = await writeSkillSetting({ setEncoding() { return this; }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: "trash", name: "review" })); } } as never, cwd, agent);
assert.equal(noScope.code, 400);

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS skills-api: metadata-only catalog, explicit body read, and readable refusals");
