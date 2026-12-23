// 任务面板重设计后的端到端验收：标题栏就是状态、只有两段、分组芯片、归档从「更多」进、
// 自动推进两下才真正开始。真 Chromium 三档宽度，不碰线上。
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const { default: WebSocket } = await import("../node_modules/ws/index.js");
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-task-panel-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi/uploads/task-panel");
fs.rmSync(shots, { recursive: true, force: true });
fs.mkdirSync(shots, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

const manager = SessionManager.create(cwd, path.join(agent, "sessions"));
manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
const sessionFile = manager.getSessionFile();

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend", "dist"), PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", chunk => { log += chunk; });
worker.stderr.on("data", chunk => { log += chunk; });

const inbox = [];
let ws;
async function take(type, match = () => true) {
	for (let i = 0; i < 300; i++) {
		const index = inbox.findIndex(message => message.type === type && match(message));
		if (index >= 0) return inbox.splice(index, 1)[0];
		await sleep(50);
	}
	throw new Error(`no ${type}: ${JSON.stringify(inbox).slice(0, 200)}`);
}
let revision = "";
async function edit(change) {
	const requestId = `e${Math.random()}`;
	ws.send(JSON.stringify({ type: "task-edit", sessionFile, requestId, revision, edit: { list: "project", change } }));
	const message = await take("task-result", frame => frame.requestId === requestId);
	if (message.error) throw new Error(`${JSON.stringify(change)}: ${message.error}`);
	revision = message.board.revision;
	return message.board;
}
/** 新增一条需求。隔离环境只有「自定义」组：建新组要走项目清单导入，不在这个测试的范围里。 */
async function add(text) {
	const board = await edit({ kind: "add", text });
	const row = board.project.find(item => item.text === text);
	assert.ok(row, `没有新建出 ${text}`);
	return row;
}

let browser;
try {
	for (let i = 0; i < 150 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker 没起来: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
	ws.on("message", raw => inbox.push(JSON.parse(String(raw))));
	await once(ws, "open");
	ws.send(JSON.stringify({ type: "open", cwd, sessionFile }));
	const hello = await take("hello");
	// 空清单的版本号就是 "empty"，第一条 add 要带着它。
	revision = hello.board?.revision ?? "empty";

	// 先建三条需求（其中一条带依赖、一条进行中），两条归档；已完成留空，用来验空态。
	const r1 = await add("把任务面板按新结构重做，灵感拆成独立入口");
	const r2 = await add("回归套件拆成快慢两档，日常只跑非浏览器段");
	const u1 = await add("准备把旧审批回归迁到新审阅流程");
	await edit({ kind: "dependencies", id: r2.id, depends: [r1.id] });
	await edit({ kind: "status", id: u1.id, status: "active" });
	const old1 = await add("实验室整体退出：22 个模块按单一模型重写");
	await edit({ kind: "status", id: old1.id, status: "done" });
	await edit({ kind: "archive", ids: [old1.id] });
	const old2 = await add("多容器网络规则联验");
	await edit({ kind: "archive", ids: [old2.id] });

	browser = await chromium.launch({ executablePath: chrome });
	const errors = [];
	const openPanel = async (page) => {
		await page.goto(`http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}#/chat?cwd=${encodeURIComponent(cwd)}&session=${encodeURIComponent(sessionFile)}`, { waitUntil: "domcontentloaded" });
		await page.waitForSelector("#chat-menu", { timeout: 15000 });
		await page.click("#chat-menu");
		const item = page.getByRole("button", { name: "任务清单" });
		await item.waitFor({ timeout: 8000 });
		await item.click();
		await page.waitForSelector(".task-panel", { timeout: 8000 });
	};
	const metrics = (page) => page.evaluate(() => {
		const panel = document.querySelector(".task-panel").getBoundingClientRect();
		const rows = [...document.querySelectorAll(".task-view-list .expand-card")];
		const clipped = rows.filter(row => {
			const line = row.querySelector(".expand-card-meta").getBoundingClientRect();
			return line.right > panel.right + 1 || line.width <= 0;
		}).length;
		return {
			overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
			clipped,
			seg: [...document.querySelectorAll(".task-seg button")].map(button => button.textContent.trim()),
			count: document.querySelector(".task-head .task-count")?.textContent ?? "",
			rows: rows.length,
		};
	});

	for (const [width, height, tag] of [[390, 820, "390"], [320, 680, "320"], [768, 1024, "768"]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		page.on("pageerror", cause => errors.push(`${tag} pageerror: ${String(cause).slice(0, 120)}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`${tag}: ${message.text().slice(0, 120)}`); });
		await openPanel(page);

		const first = await metrics(page);
		assert.equal(first.overflowX, false, `${tag}: 面板横向溢出`);
		assert.equal(first.clipped, 0, `${tag}: 有行被裁`);
		const demand = Number(first.seg[0].replace(/[^0-9]/g, ""));
		const doneCount = Number(first.seg[1].replace(/[^0-9]/g, ""));
		assert.equal(demand, 3, `${tag}: 需求计数不对 ${JSON.stringify(first.seg)}`);
		assert.match(first.count.replace(/\s/g, ""), /^\d+\/\d+$/, `${tag}: 标题栏进度格式不对 ${first.count}`);
		assert.equal(Number(first.count.split("/")[0].trim()), doneCount, `${tag}: 标题栏与已完成计数不一致`);
		await page.screenshot({ path: `${shots}/${tag}-open.png` });

		// 展开第一行：详情走 0fr/1fr 的 CollapsePanel（.collapse-wrap.open）。
		await page.locator('.task-view-list .expand-card .expand-card-caret').first().click();
		await page.waitForTimeout(350);
		const expandedOpen = await page.evaluate(() => document.querySelectorAll(".collapse-wrap.open").length);
		assert.equal(expandedOpen, 1, `${tag}: 展开没有生效`);
		await page.screenshot({ path: `${shots}/${tag}-expanded.png` });

		// 状态与低频操作收进行的 ⋮ 菜单：菜单在面板内、不被裁；依赖改带搜索的选择浮层。
		await page.locator('.task-view-list .expand-card .expand-card-actions button[aria-haspopup="menu"]').first().click();
		await page.waitForSelector(".task-row-menu", { timeout: 5000 });
		await page.waitForTimeout(120);
		const menuBox = await page.evaluate(() => {
			const panel = document.querySelector(".task-panel").getBoundingClientRect();
			const menu = document.querySelector(".task-row-menu");
			const box = menu.getBoundingClientRect();
			return { items: [...menu.querySelectorAll("button")].map(button => button.textContent.trim()),
				inside: box.left >= panel.left - 1 && box.right <= panel.right + 1 && box.width > 0 };
		});
		for (const item of ["待办", "进行中", "阻塞", "完成", "上移", "拆分", "删除", "依赖…"])
			assert.ok(menuBox.items.includes(item), `${tag}: ⋮ 菜单缺「${item}」 ${JSON.stringify(menuBox)}`);
		assert.equal(menuBox.inside, true, `${tag}: ⋮ 菜单超出面板`);
		await page.screenshot({ path: `${shots}/${tag}-row-menu.png` });
		await page.getByRole("menuitem", { name: "依赖…" }).click();
		await page.waitForSelector(".dep-overlay", { timeout: 5000 });
		const dep = await page.evaluate(() => {
			const picker = document.querySelector(".dep-overlay");
			const box = picker.querySelector(".choice-sheet").getBoundingClientRect();
			return { rows: picker.querySelectorAll(".choice-row").length, width: box.width,
				overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth };
		});
		assert.ok(dep.rows >= 2, `${tag}: 依赖浮层候选不对 ${JSON.stringify(dep)}`);
		assert.equal(dep.overflowX, false, `${tag}: 依赖浮层横向溢出`);
		await page.screenshot({ path: `${shots}/${tag}-deps.png` });
		await page.locator(".dep-overlay").getByRole("button", { name: "取消" }).click();
		await page.waitForTimeout(320);
		assert.equal(await page.locator(".dep-overlay").count(), 0, `${tag}: 依赖浮层没有收起`);

		// 空态：没有任何已完成任务时，那一页必须给一句人话 + 一个动作，而不是空白。
		if (doneCount === 0) {
			await page.getByRole("button", { name: /^已完成/ }).click();
			await page.waitForTimeout(300);
			const empty = await page.evaluate(() => document.querySelector(".task-empty")?.textContent?.trim() ?? "");
			assert.ok(/还没有完成的任务/.test(empty), `${tag}: 空态没有说明 ${empty}`);
			await page.screenshot({ path: `${shots}/${tag}-empty.png` });
			await page.getByRole("button", { name: /^需求/ }).click();
			await page.waitForTimeout(250);
		}

		// 自动推进：第一下只把同一个槽位变成确认，不花任何模型调用。
		const runButton = page.locator(".task-run");
		await runButton.click();
		await page.waitForTimeout(200);
		assert.equal(await runButton.getAttribute("aria-label"), "确认开始", `${tag}: 第一下就该是确认`);
		const sentBefore = await page.evaluate(() => document.querySelectorAll(".task-run[data-arming=true]").length);
		assert.equal(sentBefore, 1, `${tag}: 没有进入确认态`);
		await page.screenshot({ path: `${shots}/${tag}-arming.png` });

		// 更多 -> 已归档：二级视图只列归档行，主列表不重复渲染。
		await page.getByRole("button", { name: "更多", exact: true }).click();
		await page.waitForTimeout(200);
		await page.screenshot({ path: `${shots}/${tag}-menu.png` });
		await page.getByRole("menuitem", { name: "已归档" }).click();
		await page.waitForTimeout(350);
		const archive = await page.evaluate(() => ({
			title: document.querySelector(".task-head h2")?.textContent ?? "",
			archived: document.querySelectorAll(".task-arch details").length,
			rows: document.querySelectorAll(".task-view-list .expand-card").length,
			leaking: document.querySelectorAll(".task-seg").length,
		}));
		assert.equal(archive.archived, 2, `${tag}: 归档行数不对 ${JSON.stringify(archive)}`);
		assert.equal(archive.rows, 0, `${tag}: 归档页不该渲染任务列表`);
		assert.equal(archive.leaking, 0, `${tag}: 归档页不该显示需求/已完成两段`);
		assert.equal(archive.title, "已归档", `${tag}: 归档页标题不对 ${archive.title}`);
		await page.screenshot({ path: `${shots}/${tag}-archive.png` });
		await page.getByRole("button", { name: "返回清单" }).click();
		await page.waitForTimeout(300);
		assert.equal(await page.locator(".task-seg").count(), 1, `${tag}: 返回后没有回到清单`);

		// 已完成那一页：行是淡色 + 绿点，不叠划线。
		if (doneCount > 0) {
			await page.getByRole("button", { name: /^已完成/ }).click();
			await page.waitForTimeout(300);
			const done = await page.evaluate(() => {
				const row = document.querySelector(".task-view-list .expand-card");
				const style = getComputedStyle(row.querySelector(".expand-card-title"));
				return { state: row.getAttribute("data-tone"), decoration: style.textDecorationLine };
			});
			assert.equal(done.state, "ok", `${tag}: 已完成行状态不对`);
			assert.equal(done.decoration, "none", `${tag}: 已完成行不该叠划线`);
			await page.screenshot({ path: `${shots}/${tag}-done.png` });
		}

		await page.close();
		if (doneCount === 0) {
			const row = await add("恢复验证覆盖同时存在的生成、排队、问答、审批、压缩和终端任务");
			await edit({ kind: "status", id: row.id, status: "done" });
		}
	}
	assert.deepEqual(errors, [], `控制台有错误: ${JSON.stringify(errors)}`);
	console.log(`PASS task panel: 3 段/芯片/空态/确认/归档二级/已完成淡色, shots in ${shots}`);
} finally {
	try { ws?.close(); } catch {}
	try { await browser?.close(); } catch {}
	worker.kill("SIGKILL");
	fs.rmSync(scratch, { recursive: true, force: true });
}