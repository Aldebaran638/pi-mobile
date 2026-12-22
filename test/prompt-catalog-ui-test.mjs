// Real Chromium at phone and tablet widths: the catalog renders, filters, expands, and never overflows.
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-prompts-ui-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(cwd, "AGENTS.md"), `project rules\n${"long line about conventions. ".repeat(40)}\n`);
fs.writeFileSync(path.join(agent, "APPEND_SYSTEM.md"), "global appendix");
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
fs.writeFileSync(path.join(home, "settings.json"), "{}");
const shots = path.join(os.homedir(), "workspace/pi/uploads/prompts");
fs.mkdirSync(shots, { recursive: true });

const releases = path.join(os.homedir(), ".pi-mobile/releases");
const store = fs.readdirSync(releases).map(name => path.join(releases, name)).find(p => fs.existsSync(path.join(p, "healthy.json")));
const healthy = JSON.parse(fs.readFileSync(path.join(store, "healthy.json"), "utf8"));
// Use a freshly built workspace frontend (the release snapshot would not contain the new screen).
// `npm run build` wipes dist.next, so fall back to the regular dist that the suite builds first.
const webDir = [path.join(workspace, "frontend", "dist.next"), path.join(workspace, "frontend", "dist")]
	.find(dir => fs.existsSync(path.join(dir, "app.js"))) ?? path.join(store, healthy[0], "mobile/frontend/dist");

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: webDir, PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", chunk => { log += chunk; });
worker.stderr.on("data", chunk => { log += chunk; });
let browser;

try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });

	// Write one override first: the phone must then be able to see its layer and undo it.
	const write = await fetch(`http://127.0.0.1:${port}/api/apps/prompts`, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({ layer: "global", id: "chat-guidance", mode: "replace", text: "浏览器测试写入的汇报要求" }),
	});
	assert.equal(write.status, 200, `the override is written: ${write.status}`);

	for (const [label, width, height] of [["320", 320, 720], ["390", 390, 820], ["tablet", 768, 1024]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		// 应用段默认收起：先让它展开，否则侧栏里的入口按钮不可见也点不到。
		await page.addInitScript(() => localStorage.setItem("pi-sidebar-open:apps", "1"));
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		page.on("requestfailed", request => errors.push(`failed: ${request.url().slice(0, 120)} ${request.failure()?.errorText ?? ""}`));
		page.on("response", response => { if (response.status() >= 400) errors.push(`http ${response.status()}: ${response.url().slice(0, 120)}`); });
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/`);
		await sleep(1500);
		const entryVisible = await page.evaluate(() => document.body.innerText.includes("来源总览"));
		if (!entryVisible) console.error(`[debug] ${label} home=`, (await page.evaluate(() => document.body.innerText)).slice(0, 240));
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/prompts`);
		await page.waitForSelector(".prompt-list .prompt-row", { timeout: 20_000 }).catch(async error => {
			console.error(`[debug] ${label} prompts=`, (await page.evaluate(() => document.body.innerText)).slice(0, 240), errors.join("; "));
			throw error;
		});
		const rows = await page.$$eval(".prompt-list:not(.setting-list) .prompt-row", items => items.length);
		assert.ok(rows >= 16, `${label}: the catalog lists every source, saw ${rows}`);
		// The settings block states, per item, whether it is the default or which layer decided it.
		const settings = await page.$$eval(".setting-list .prompt-row", items => items.map(item => item.textContent ?? ""));
		assert.ok(settings.some(text => text.includes("进度汇报要求")), `${label}: the editable settings are listed`);
		assert.ok(settings.some(text => text.includes("使用默认文本") || text.includes("由程序强制") || text.includes("按当轮内容生成")),
			`${label}: each setting states where its text comes from`);

		// No horizontal overflow anywhere on the page.
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 1, `${label}: no horizontal overflow, saw ${overflow}px`);

		if (label === "390") {
			// Search narrows the list to the matching source.
			await page.fill('input[aria-label="检索来源"]', "APPEND_SYSTEM");
			await page.waitForFunction(() => document.querySelectorAll(".prompt-list:not(.setting-list) .prompt-row").length < 16);
			const filtered = await page.$$eval(".prompt-list:not(.setting-list) .prompt-row", items => items.map(item => item.textContent ?? ""));
			assert.ok(filtered.some(text => text.includes("APPEND_SYSTEM")), "search keeps the matching entry");
			// Expanding shows the real text, wrapped inside the screen.
			await page.click(".prompt-list:not(.setting-list) .prompt-row");
			await page.waitForSelector(".prompt-text", { timeout: 10_000 });
			const clipped = await page.$eval(".prompt-text", element => element.scrollWidth - element.clientWidth);
			assert.ok(clipped <= 1, `long text wraps instead of scrolling sideways, saw ${clipped}px`);
			await page.screenshot({ path: path.join(shots, `prompts-${label}.png`), fullPage: false });
			// The layer filter works too.
			await page.fill('input[aria-label="检索来源"]', "");
			await page.click('button[role="tab"]:has-text("工具声明")');
			await page.waitForFunction(() => [...document.querySelectorAll(".prompt-list:not(.setting-list) .prompt-row")].every(row => !row.textContent?.includes("APPEND_SYSTEM")));
			await page.screenshot({ path: path.join(shots, "prompts-390-tools.png") });
			// 可编辑文案默认收起（三十来项，会把来源目录顶下去），先展开这块。
			await page.click(".prompt-settings-fold summary");
			await page.waitForTimeout(400);
			// The settings block shows the layer that decided this setting, and the phone can undo it.
			await page.fill('input[aria-label="检索来源"]', "");
			const setting = page.locator(".setting-list li", { hasText: "进度汇报要求" }).first();
			assert.match(await setting.innerText(), /个人全局替换/, "the row names the layer that decided it");
			await setting.locator(".prompt-row").click();
			await page.screenshot({ path: path.join(shots, "prompts-390-version.png") });
			await setting.locator('button:has-text("撤销个人全局")').click();
			await page.waitForFunction(() =>
				[...document.querySelectorAll(".setting-list li")].some(li =>
					li.textContent?.includes("进度汇报要求") && li.textContent?.includes("使用默认文本")),
				undefined, { timeout: 15_000 });
			await page.screenshot({ path: path.join(shots, "prompts-390-restored.png") });
			// The tools screen is reachable and, with no session selected in the browser, says so.
			// The old /tools link lands on the tools tab of the sources screen.
			await page.goto(`http://127.0.0.1:${port}/?token=${token}#/tools`);
			await page.waitForSelector(".tools-body", { timeout: 15_000 });
			assert.match(await page.innerText(".tools-body"), /先打开一个会话/);
			await page.screenshot({ path: path.join(shots, "tools-390-nosession.png") });
			// Back to the catalog for the source-editing check below.
			await page.goto(`http://127.0.0.1:${port}/?token=${token}#/prompts`);
			await page.waitForSelector(".prompt-list:not(.setting-list) .prompt-row", { timeout: 15_000 });
			// A file-backed source is edited as the file itself. Reset the layer filter first: AGENTS.md is system text.
			await page.click('button[role="tab"]:has-text("全部")');
			await page.fill('input[aria-label="检索来源"]', "AGENTS.md");
			const source = page.locator(".prompt-list:not(.setting-list) li", { hasText: "AGENTS.md" }).first();
			await source.locator(".prompt-row").click();
			const editor = source.locator('textarea[aria-label*="编辑"]');
			await editor.waitFor({ timeout: 10_000 });
			await editor.fill("# project rules here\n手机上改过的项目规范\n");
			await source.locator('button:has-text("保存源文件")').click();
			await page.waitForFunction(() =>
				[...document.querySelectorAll(".prompt-list li")].some(li => li.textContent?.includes("手机上改过的项目规范")),
				undefined, { timeout: 15_000 });
			await page.screenshot({ path: path.join(shots, "prompts-390-source-edited.png") });

		} else {
			await page.screenshot({ path: path.join(shots, `prompts-${label}.png`) });
		}

		// The application list offers the same entry.
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/`);
		await page.waitForFunction(() => document.body.innerText.includes("应用") || document.querySelector(".app-card, .app-tile"), { timeout: 15_000 }).catch(() => undefined);
		const entry = page.locator("button", { hasText: "来源总览" }).first();
		assert.ok(await entry.count(), `${label}: the application list offers 来源总览`);
		if (label === "tablet") {
			// The sidebar is a drawer: open it, then the entry itself must open the catalog.
			const toggle = page.locator('button[aria-label="会话导航"]').first();
			if (await toggle.isVisible().catch(() => false)) await toggle.click();
			await entry.click();
			await page.waitForSelector(".prompt-list:not(.setting-list) .prompt-row", { timeout: 15_000 });
		}
		await page.close();
	}

	console.log("PASS prompt catalog UI: 320/390/768 render, filter, expand, no overflow, entry present");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGKILL");
	fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);