// The task app tool: broken HTML must come back with a line number and leave no file behind.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateAppHtml, writeTaskApp } from "../server/task-app.mts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-task-app-"));
const cwd = path.join(root, "work");
fs.mkdirSync(cwd, { recursive: true });

// A plain page is accepted and stored under the task's own folder.
const page = `<!doctype html><html><body><h1>ok</h1><script>const a = 1; console.log(a);<\/script></body></html>`;
validateAppHtml(page);
const stored = writeTaskApp(cwd, "U123456", page);
assert.equal(stored.path, path.join(cwd, ".pi", "tasks", "U123456", "app.html"));
assert.ok(fs.existsSync(stored.path));
assert.equal(stored.hash.length, 16);
assert.equal(stored.size, Buffer.byteLength(page));
// 元数据与源码分开放：任务表只引用哈希，读的人能看到这是哪一版。
const meta = JSON.parse(fs.readFileSync(path.join(path.dirname(stored.path), "app.json"), "utf8"));
assert.equal(meta.hash, stored.hash);
assert.equal(meta.size, stored.size);
assert.equal(meta.at, stored.at);
assert.ok(Number.isFinite(Date.parse(meta.at)), "时间应当是可解析的 ISO 串");

// A broken script reports the line inside the HTML, not "somewhere in app.js".
const broken = `<!doctype html><html><body>\n<p>before</p>\n<script>\nconst a = ;\n<\/script></body></html>`;
assert.throws(() => validateAppHtml(broken), /脚本语法错误（第 4 行）/);
assert.throws(() => writeTaskApp(cwd, "U123456", broken), /脚本语法错误/);
assert.equal(fs.readFileSync(stored.path, "utf8"), page, "失败时不覆盖上一版");

// Reaching the network is refused wherever it appears.
for (const [html, why] of [
	[`<html><script src="https://cdn.example.com/x.js"><\/script></html>`, "外部脚本"],
	[`<html><link href="http://cdn.example.com/a.css" rel="stylesheet"></html>`, "外部样式"],
	[`<html><style>@import url(https://cdn.example.com/a.css);</style></html>`, "外部样式导入"],
	[`<html><img src="https://cdn.example.com/a.png"></html>`, "外部图片"],
]) {
	assert.throws(() => validateAppHtml(html), /引用了外部地址/, why);
}

// Size, structure and task id are refusals with reasons.
assert.throws(() => validateAppHtml(`<html>${"x".repeat(263 * 1024)}</html>`), /HTML 太大/);
assert.throws(() => validateAppHtml("not html at all"), /找不到任何标签/);
assert.throws(() => validateAppHtml(`<html><script>let a=1;</html>`), /script 标签没有闭合/);
assert.throws(() => writeTaskApp(cwd, "../escape", page), /任务号不合法/);

console.log("task-app: 校验带行号、外链与超限明确拒绝、失败不覆盖上一版");