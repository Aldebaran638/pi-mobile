// Real Chromium at 320/390/768: the sidebar shows directories on the first screen, and the app block
// stays collapsed until it is opened.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-sidebar-apps-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi-mobile/uploads/sidebar-apps");
fs.mkdirSync(shots, { recursive: true });

fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));

const worker = spawn(process.execPath, [path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend", "dist"), PI_MOBILE_WORKSPACE: workspace },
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

	for (const [label, width, height] of [["320", 320, 720], ["390", 390, 820], ["tablet", 768, 1024]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		// Two known directories, so the sidebar has something to show on its first screen.
		await page.addInitScript(([a, b]) => {
			localStorage.setItem("pi-mobile-recents", JSON.stringify([{ cwd: a, at: Date.now() }, { cwd: b, at: Date.now() - 1000 }]));
			localStorage.removeItem("pi-sidebar-open:apps");
		}, [cwd, `${cwd}-second`]);
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/home`);
		await page.waitForSelector(".sidebar-section-toggle", { state: "attached", timeout: 20_000 }).catch(async error => {
			console.error(`[debug] ${label}:`, (await page.evaluate(() => document.body.innerText)).slice(0, 300), errors.join("; "));
			throw error;
		});
		// Narrow screens keep the sidebar behind a drawer toggle; wide screens show it directly.
		const drawerHidden = await page.evaluate(() => {
			const sidebar = document.querySelector(".app-sidebar");
			return !sidebar || getComputedStyle(sidebar).visibility === "hidden";
		});
		if (drawerHidden) {
			await page.click(".topbar .nav-toggle", { timeout: 8000 });
			await sleep(600);
			const state = await page.evaluate(() => {
				const sidebar = document.querySelector(".app-sidebar");
				return { className: sidebar?.className ?? "", visibility: sidebar ? getComputedStyle(sidebar).visibility : "" };
			});
			assert.equal(state.visibility, "visible", `${label}: 抽屉打开后侧栏可见（实际 ${JSON.stringify(state)}）`);
		}

		// The drawer must really be on screen: a hidden sidebar still reports positions.
		const sidebarVisible = await page.evaluate(() => {
			const sidebar = document.querySelector(".app-sidebar");
			return !!sidebar && getComputedStyle(sidebar).visibility === "visible"
				&& sidebar.getBoundingClientRect().left > -1;
		});
		assert.ok(sidebarVisible, `${label}: 侧栏已真正打开（不是隐藏状态下量坐标）`);

		const dirSection = await page.evaluate(() => {
			const heads = [...document.querySelectorAll(".sidebar-section-toggle")];
			const dirs = heads.find(head => (head.textContent ?? "").includes("活跃目录"));
			if (!dirs) return null;
			const rect = dirs.getBoundingClientRect();
			return { top: rect.top, visible: rect.top >= 0 && rect.top < window.innerHeight };
		});
		assert.ok(dirSection, `${label}: 活跃目录这一段存在`);
		assert.ok(dirSection.visible, `${label}: 活跃目录在首屏内（top=${Math.round(dirSection.top)}）`);
		// A collapsed section still has its rows in the DOM, so measure the row itself.
		const dirRow = await page.evaluate(() => {
			const row = document.querySelector(".dir-row .dir-name");
			if (!row) return null;
			const rect = row.getBoundingClientRect();
			return { height: rect.height, top: rect.top, text: row.textContent?.trim() ?? "" };
		});
		assert.ok(dirRow, `${label}: 至少一个活跃目录在 DOM 里`);
		assert.ok(dirRow.height > 0, `${label}: 目录项真的渲染出来了（不是折叠着）`);
		assert.ok(dirRow.top < height, `${label}: 目录项在首屏内（top=${Math.round(dirRow.top)}）`);

		// The app block is collapsed: its nav has no height until opened.
		const collapsed = await page.evaluate(() => {
			const nav = document.querySelector('[aria-label="应用"]');
			const section = nav?.closest(".sidebar-section");
			const body = section?.querySelector(".sidebar-section-body");
			return { hasNav: !!nav, open: section?.classList.contains("open") ?? null,
				bodyRows: body ? getComputedStyle(body).gridTemplateRows : "" };
		});
		assert.ok(collapsed.hasNav, `${label}: 应用段存在（收起着）`);
		assert.equal(collapsed.open, false, `${label}: 默认收起（没有 open 类）`);
		assert.equal(collapsed.bodyRows, "0px", `${label}: 收起时内容行高为 0，不占位置`);

		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 1, `${label}: 无横向溢出，实际 ${overflow}px`);
		await page.screenshot({ path: path.join(shots, `sidebar-${label}-collapsed.png`) });

		// Trigger it from the page: the drawer keeps the header off-screen during its transition.
		await page.evaluate(() => {
			const head = [...document.querySelectorAll(".sidebar-section-toggle")]
				.find(candidate => (candidate.textContent ?? "").includes("应用"));
			candidate_click(head);
			function candidate_click(element) {
				if (!element) throw new Error("找不到应用段的开关");
				element.click();
			}
		});
		await sleep(400);
		const opened = await page.evaluate(() => {
			const nav = document.querySelector('[aria-label="应用"]');
			const section = nav?.closest(".sidebar-section");
			const body = section?.querySelector(".sidebar-section-body");
			const buttons = [...document.querySelectorAll('[aria-label="应用"] button')];
			return { open: section?.classList.contains("open") ?? null, bodyHeight: body?.getBoundingClientRect().height ?? 0,
				buttons: buttons.map(button => button.textContent?.trim()),
				icons: buttons.map(button => button.querySelector("svg.ic")?.innerHTML ?? "") };
		});
		assert.equal(opened.open, true, `${label}: 展开后带 open 类`);
		assert.ok(opened.bodyHeight > 0, `${label}: 展开后真正占位`);
		assert.ok(opened.buttons.length > 0, `${label}: 展开后出现应用入口`);
		assert.ok(opened.icons.every(icon => icon.length > 0), `${label}: 每个应用入口都有图标`);
		assert.equal(new Set(opened.icons).size, opened.icons.length, `${label}: 各应用图标互不相同`);
		assert.equal(await page.evaluate(() => localStorage.getItem("pi-sidebar-open:apps")), "1", `${label}: 开关已记住`);
		await page.screenshot({ path: path.join(shots, `sidebar-${label}-open.png`) });
		await page.close();
	}
	console.log("sidebar-apps-ui: 320/390/768 首屏能看到目录，应用默认收起、展开后出现");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);