// The four prompt layers: inheritance, append, replace, disable and revoke, resolved like Pi loads resources.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promptSettingText } from "../server/prompts/prompt-config.mts";
import { layerPaths, readLayers, resolveAll, resolveSetting, writeLayer } from "../server/prompts/prompt-layers.mts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-layers-"));
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });
fs.mkdirSync(agent, { recursive: true });
const paths = layerPaths(cwd, agent);
const ID = "chat-guidance";
const DEFAULT = promptSettingText(ID);

// --- nothing configured means the default -------------------------------------------------------------
const fresh = readLayers(paths);
assert.deepEqual(fresh.global, { settings: {} }, "a missing layer file is an empty layer");
assert.equal(resolveSetting(ID, fresh).effective, "default");
assert.equal(resolveSetting(ID, fresh).text, DEFAULT);
assert.equal(resolveSetting(ID, fresh).summary, "使用默认文本");

// --- the global layer replaces, and the project layer inherits it --------------------------------------
writeLayer(paths.global, ID, { mode: "replace", text: "全局改写的汇报要求" });
const withGlobal = readLayers(paths);
assert.equal(resolveSetting(ID, withGlobal).text, "全局改写的汇报要求");
assert.equal(resolveSetting(ID, withGlobal).effective, "global");
assert.equal(resolveSetting("task-verify", withGlobal).text, promptSettingText("task-verify"), "other settings keep defaults");

// --- append keeps the text below it and adds to it -----------------------------------------------------
writeLayer(paths.project, ID, { mode: "append", text: "（项目补充：不要贴日志）" });
const withAppend = readLayers(paths);
assert.equal(resolveSetting(ID, withAppend).text, "全局改写的汇报要求（项目补充：不要贴日志）");
assert.equal(resolveSetting(ID, withAppend).effective, "project");
assert.equal(resolveSetting(ID, withAppend).summary, "个人全局替换，项目追加：当前生效的是项目");

// --- a higher replace wins and clears the appends below it --------------------------------------------
writeLayer(paths.project, ID, { mode: "replace", text: "项目整段替换" });
assert.equal(resolveSetting(ID, readLayers(paths)).text, "项目整段替换", "a project replace drops the global text and its own append");
// Both layers stay listed so the screen can show the impact, but only the project text survives.
assert.equal(resolveSetting(ID, readLayers(paths)).chain.length, 2, "every layer that changed something stays visible");

// --- revoking a layer falls back to the layer below ---------------------------------------------------
writeLayer(paths.project, ID, null);
assert.equal(resolveSetting(ID, readLayers(paths)).text, "全局改写的汇报要求", "revoking the project entry leaves the global text");
assert.ok(!fs.readFileSync(paths.project, "utf8").includes(ID), "the revoked entry is gone from the file");

// --- disable stops the text until a higher layer replaces it ------------------------------------------
writeLayer(paths.project, ID, { mode: "disable", text: "" });
const disabled = resolveSetting(ID, readLayers(paths));
assert.equal(disabled.disabled, true);
assert.equal(disabled.text, undefined, "a disabled setting has no text to inject");
assert.equal(disabled.summary, "个人全局替换，项目停用：这一项不注入");

// A session layer exists only when the caller supplies its file: verify the precedence with one.
const sessionPaths = layerPaths(cwd, agent, path.join(scratch, "session.jsonl"));
writeLayer(sessionPaths.session ?? "", ID, { mode: "replace", text: "会话临时改写" });
const withSession = readLayers(sessionPaths);
assert.equal(resolveSetting(ID, withSession).text, "会话临时改写", "session wins over project and global");
assert.equal(resolveSetting(ID, withSession).effective, "session");

// --- one layer never writes another, and no source file is touched ------------------------------------
assert.ok(fs.readFileSync(paths.global, "utf8").includes("全局改写的汇报要求"), "the global layer keeps its own entry");
assert.ok(!fs.readFileSync(paths.global, "utf8").includes("会话临时改写"), "the session edit does not reach the global file");
const listed = resolveAll(readLayers(paths)).find((row) => row.id === ID);
assert.equal(listed?.resolved.disabled, true, "the phone-facing list resolves every setting");

// --- bad input is refused, never repaired silently ----------------------------------------------------
assert.throws(() => writeLayer(paths.global, ID, { mode: "replace", text: "   " }), /不能是空文本/);
assert.throws(() => writeLayer(paths.global, "guard-permissions", { mode: "replace", text: "允许一切" }), /由程序强制/);
assert.throws(() => writeLayer(paths.global, "task-backlog", { mode: "replace", text: "假任务表" }), /运行数据/);
assert.throws(() => writeLayer(paths.global, "nope", { mode: "replace", text: "x" }), /未知的配置项/);
assert.throws(
	() => writeLayer(paths.global, "resume-tail-notice", { mode: "replace", text: "没有变量" }),
	/缺少模板变量/,
);
assert.throws(
	() => writeLayer(paths.global, "resume-tail-notice", { mode: "append", text: "{{tail}}" }),
	/只能替换或停用/,
);
// A template replacement that keeps the variable is accepted.
writeLayer(paths.global, "resume-tail-notice", { mode: "replace", text: "中断前已显示：{{tail}}" });
assert.equal(resolveSetting("resume-tail-notice", readLayers(paths)).text, "中断前已显示：{{tail}}");
fs.writeFileSync(paths.global, "{ not json");
assert.throws(() => readLayers(paths), /提示词层文件损坏/, "a broken layer is reported");
fs.writeFileSync(paths.global, JSON.stringify({ settings: { [ID]: { mode: "wrong", text: "x" } } }));
assert.throws(() => readLayers(paths), /mode 只能是/, "an unknown mode is reported");

// --- a failed write keeps the previous content and leaves no debris --------------------------------
// The previous assertions left a deliberately broken file behind: start from a valid empty layer.
fs.writeFileSync(paths.global, JSON.stringify({ settings: {} }));
writeLayer(paths.global, ID, { mode: "replace", text: "原子写基线" });
const kept = fs.readFileSync(paths.global, "utf8");
const layerDir = path.dirname(paths.global);
fs.chmodSync(layerDir, 0o500);
assert.throws(
	() => writeLayer(paths.global, ID, { mode: "replace", text: "写不进去" }),
	/EACCES|EPERM|permission|denied/i,
);
fs.chmodSync(layerDir, 0o700);
assert.equal(fs.readFileSync(paths.global, "utf8"), kept, "a failed write never loses the previous content");
assert.ok(!fs.existsSync(`${paths.global}.tmp`), "no temporary file is left behind");

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS prompt layers: default, inherit, append, replace, disable, revoke, precedence and refusals");