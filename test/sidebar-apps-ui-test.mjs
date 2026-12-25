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
			localStorage.removeItem("pi-sidebar-width");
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
				icons: buttons.map(button => button.querySelector("svg.ic")?.innerHTML ?? ""),
				leftOffsets: buttons.map(button => {
					const icon = button.querySelector("svg.ic")?.getBoundingClientRect();
					return Math.round((icon?.left ?? 0) - button.getBoundingClientRect().left);
				}) };
		});
		assert.equal(opened.open, true, `${label}: 展开后带 open 类`);
		assert.ok(opened.bodyHeight > 0, `${label}: 展开后真正占位`);
		assert.ok(opened.buttons.length > 0, `${label}: 展开后出现应用入口`);
		assert.ok(opened.icons.every(icon => icon.length > 0), `${label}: 每个应用入口都有图标`);
		assert.ok(opened.leftOffsets.every(offset => offset >= 4 && offset <= 12), `${label}: 应用入口贴左对齐，图标不随整行居中（实际 ${opened.leftOffsets.join(",")}）`);
		assert.equal(new Set(opened.icons).size, opened.icons.length, `${label}: 各应用图标互不相同`);
		assert.equal(await page.evaluate(() => localStorage.getItem("pi-sidebar-open:apps")), "1", `${label}: 开关已记住`);
		await page.screenshot({ path: path.join(shots, `sidebar-${label}-open.png`) });

		// 抽屉右缘可拖拽，限制在可视范围内的 86%；宽度保存到本地。
		const handle = page.locator(".sidebar-resizer");
		const box = await handle.boundingBox();
		assert.ok(box, `${label}: 抽屉右缘有可调节手柄`);
		const beforeWidth = await page.evaluate(() => document.querySelector(".app-sidebar")?.getBoundingClientRect().width ?? 0);
		const delta = width === 320 ? -36 : 60;
		const expectedWidth = Math.max(200, Math.min(Math.max(200, Math.min(560, Math.floor(width * 0.86))), beforeWidth + delta));
		await page.mouse.move(box.x + box.width / 2, box.y + 160);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2 + delta, box.y + 160, { steps: 5 });
		await page.mouse.up();
		await sleep(100);
		const resized = await page.evaluate(() => ({
			width: document.querySelector(".app-sidebar")?.getBoundingClientRect().width ?? 0,
			stored: localStorage.getItem("pi-sidebar-width"),
		}));
		assert.ok(Math.abs(resized.width - expectedWidth) <= 1, `${label}: 拖动后宽度 ${resized.width} ≈ ${expectedWidth}`);
		assert.equal(resized.stored, String(expectedWidth), `${label}: 宽度写入本地`);
		await page.close();
	}

	// 桌面端：拖动分隔条改变列宽并持久化，刷新后仍在。
	const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
	await desktop.goto(`http://127.0.0.1:${port}/?token=${token}#/home`);
	await desktop.evaluate(() => localStorage.removeItem("pi-sidebar-width"));
	await desktop.reload({ waitUntil: "networkidle" });
	await desktop.waitForSelector(".sidebar-resizer", { state: "visible", timeout: 20_000 });
	const desktopHandle = desktop.locator(".sidebar-resizer");
	const deskBox = await desktopHandle.boundingBox();
	assert.ok(deskBox, "桌面端有侧栏宽度调节手柄");
	const beforeDesk = await desktop.evaluate(() => document.querySelector(".app-sidebar")?.getBoundingClientRect().width ?? 0);
	await desktop.mouse.move(deskBox.x + deskBox.width / 2, deskBox.y + 200);
	await desktop.mouse.down();
	await desktop.mouse.move(deskBox.x + deskBox.width / 2 + 100, deskBox.y + 200, { steps: 6 });
	await desktop.mouse.up();
	await sleep(100);
	const afterDesk = await desktop.evaluate(() => ({
		width: document.querySelector(".app-sidebar")?.getBoundingClientRect().width ?? 0,
		main: document.querySelector(".app-main")?.getBoundingClientRect().width ?? 0,
		stored: localStorage.getItem("pi-sidebar-width"),
		overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
	}));
	assert.ok(Math.abs(beforeDesk - 280) <= 1, `桌面默认侧栏宽度 ${beforeDesk}`);
	assert.ok(Math.abs(afterDesk.width - 380) <= 1, `桌面拖动后侧栏宽度 ${afterDesk.width}`);
	assert.ok(Math.abs(afterDesk.main - (1280 - afterDesk.width)) <= 1, "正文区随侧栏收窄且不溢出");
	assert.equal(afterDesk.stored, "380", "桌面宽度写入本地");
	assert.ok(afterDesk.overflow <= 1, `桌面无横向溢出，实际 ${afterDesk.overflow}px`);
	await desktop.reload({ waitUntil: "networkidle" });
	await desktop.waitForSelector(".sidebar-resizer", { state: "visible" });
	const restored = await desktop.evaluate(() => document.querySelector(".app-sidebar")?.getBoundingClientRect().width ?? 0);
	assert.ok(Math.abs(restored - 380) <= 1, `刷新后恢复侧栏宽度 ${restored}`);
	await desktop.keyboard.press("Tab");
	await desktop.locator(".sidebar-resizer").focus();
	await desktop.keyboard.press("ArrowLeft");
	await sleep(50);
	assert.equal(await desktop.evaluate(() => localStorage.getItem("pi-sidebar-width")), "364", "键盘可调宽度");

	// 应用图标随主题整体换风格：六套主题全部加载后，侧栏九个图标逐套不同。
	await desktop.waitForFunction(() => (window.PiThemeEngine?.list().length ?? 0) >= 7);
	await desktop.evaluate(() => {
		const section = document.querySelector('[aria-label="应用"]')?.closest(".sidebar-section");
		if (section && !section.classList.contains("open")) section.querySelector(".sidebar-section-toggle")?.click();
	});
	await sleep(400);
	const themeIds = ["deep-blue", "amber", "emerald", "violet", "tno-1962", "tno-neural-1962", "comic-atelier"];
	const iconSets = {};
	for (const id of themeIds) {
		await desktop.evaluate(themeId => window.PiThemeEngine.use(themeId), id);
		await sleep(30);
		const icons = await desktop.evaluate(() => [...document.querySelectorAll('[aria-label="应用"] button svg.ic')].map(svg => svg.innerHTML));
		assert.ok(icons.length >= 8, `${id}: 侧栏应用图标齐全（实际 ${icons.length} 个）`);
		assert.ok(icons.every(markup => markup.trim().length > 0), `${id}: 每个应用图标都有实际内容`);
		iconSets[id] = icons;
	}
	for (let i = 0; i < themeIds.length; i++) {
		for (let j = i + 1; j < themeIds.length; j++) {
			const a = themeIds[i], b = themeIds[j];
			assert.notDeepEqual(iconSets[a], iconSets[b], `${a} 与 ${b} 的应用图标风格应不同`);
		}
	}
	await desktop.evaluate(() => window.PiThemeEngine.use("deep-blue"));
	await desktop.screenshot({ path: path.join(shots, "sidebar-desktop-open.png") });
	await desktop.close();
	console.log("sidebar-apps-ui: 320/390/768/1280 侧栏应用图标与宽度调节通过");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);