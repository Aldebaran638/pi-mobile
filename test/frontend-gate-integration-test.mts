// 集成验证：用 pi 真实的扩展装载器装载 .pi/extensions/frontend-gate.ts，
// 并驱动真实 ExtensionRunner 的 agent_before_settle 边界，确认"门禁失败 → 强制续跑"。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { discoverAndLoadExtensions, createExtensionRuntime } from "@earendil-works/pi-coding-agent/core/extensions/loader.ts";
import { ExtensionRunner } from "@earendil-works/pi-coding-agent/core/extensions/runner.ts";

const repo = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pi-frontend-gate-"));
const write = (rel: string, text: string) => {
	const p = path.join(scratch, rel);
	fs.mkdirSync(path.dirname(p), { recursive: true });
	fs.writeFileSync(p, text);
};

// 用仓库里真实且已通过门禁的 web/ + themes/ 做夹具:
// "通过"分支必须是真通过, 否则测不出钩子的放行行为。
function makeProject(broken: boolean) {
	for (const dir of ["web", "themes"]) fs.rmSync(path.join(scratch, dir), { recursive: true, force: true });
	fs.mkdirSync(path.join(scratch, "tools"), { recursive: true });
	write(".pi/extensions/.keep", "");
	fs.copyFileSync(path.join(repo, ".pi/extensions/frontend-gate.ts"), path.join(scratch, ".pi/extensions/frontend-gate.ts"));
	fs.copyFileSync(path.join(repo, "tools/check_architecture.mjs"), path.join(scratch, "tools/check_architecture.mjs"));
	fs.cpSync(path.join(repo, "web"), path.join(scratch, "web"), { recursive: true });
	fs.cpSync(path.join(repo, "themes"), path.join(scratch, "themes"), { recursive: true });
	if (broken) fs.writeFileSync(path.join(scratch, "web/app.js"), "const x = ;\n");
}

async function settleOnce(broken: boolean) {
	makeProject(broken);
	const loaded = await discoverAndLoadExtensions([], scratch, path.join(scratch, "agent-dir"));
	assert.equal(loaded.errors.length, 0, `扩展装载报错: ${JSON.stringify(loaded.errors)}`);
	const gate = loaded.extensions.find((e) => e.path.endsWith("frontend-gate.ts"));
	assert.ok(gate, "frontend-gate.ts 未被发现");
	const runner = new ExtensionRunner(loaded.extensions, createExtensionRuntime(), scratch, {} as never, {} as never);
	const result = await runner.emitBoundary(
		{ type: "agent_before_settle", outcome: "completed" } as never,
		(entries) => ({ contextEntries: [], contextMessages: [], llmMessages: [], pendingMessages: [], canContinue: true, entries }) as never,
	);
	return { gate, result };
}

const failed = await settleOnce(true);
assert.equal(failed.result.continue, true, "门禁失败必须要求继续");
const drafts = failed.result.entries.filter((e: any) => e.customType === "frontend-gate");
assert.equal(drafts.length, 1, "应追加一条 frontend-gate 内部提醒");
assert.match(drafts[0].content, /check:frontend/, "提醒里要给出复现命令");

const passed = await settleOnce(false);
assert.notEqual(passed.result.continue, true, "门禁通过时不得阻止停止");
assert.equal(passed.result.entries.length, 0, "门禁通过时不追加内容");

fs.rmSync(scratch, { recursive: true, force: true });
console.log("PASS: pi 装载器识别该扩展；真实边界在门禁失败时强制续跑、通过时放行");
