// Real Chromium at phone and tablet widths: the network page renders, edits only the container layer, and never overflows.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-network-ui-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
fs.writeFileSync(path.join(home, "settings.json"), "{}");
const webDir = [path.join(workspace, "frontend", "dist.next"), path.join(workspace, "frontend", "dist")]
	.find(dir => fs.existsSync(path.join(dir, "app.js")));
assert.ok(webDir, "a built frontend is required: run npm --prefix frontend run build first");
const shots = path.join(os.homedir(), "workspace/pi/uploads/network");
fs.mkdirSync(shots, { recursive: true });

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

	for (const [label, width, height] of [["320", 320, 720], ["390", 390, 820], ["tablet", 768, 1024]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		// 应用段默认收起：先让它展开，否则侧栏里的入口按钮不可见也点不到。
		await page.addInitScript(() => localStorage.setItem("pi-sidebar-open:apps", "1"));
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/network`);
		await page.waitForSelector(".net-list li", { timeout: 20_000 }).catch(async error => {
			console.error(`[debug] ${label}`, (await page.evaluate(() => document.body.innerText)).slice(0, 260), errors.join("; "));
			throw error;
		});
		const globalRules = await page.$$eval(".net-list.readonly li", items => items.length);
		assert.ok(globalRules >= 9, `${label}: the global layer lists its rules, saw ${globalRules}`);
		// The global layer is read-only: no revoke button inside it.
		const revokeInGlobal = await page.$$eval(".net-list.readonly button", items => items.length);
		assert.ok(revokeInGlobal === 0, `${label}: the global layer offers no edit`);
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 1, `${label}: no horizontal overflow, saw ${overflow}px`);
		await page.screenshot({ path: path.join(shots, `network-${label}.png`) });

		if (label === "390") {
			// 默认落在「全局」段（实际生效的那一层）；改容器规则要先切到「本容器」。
			await page.click('.segmented button:has-text("本容器")');
			await page.waitForSelector('input[aria-label="要放行的目标"]', { timeout: 10_000 });
			// A real edit lands in the container layer only, then the revoke removes it again.
			await page.fill('input[aria-label="容器名"]', "uitest");
			await page.fill('input[aria-label="要放行的目标"]', "example.org:8443");
			await page.click('button:has-text("仅为这个容器放行")');
			await page.waitForFunction(() => document.body.innerText.includes("example.org:8443"), undefined, { timeout: 10_000 });
			const own = await page.$$eval(".net-list li code", items => items.map(item => item.textContent ?? ""));
			assert.ok(own.includes("example.org:8443"), "the container layer shows the new rule");
			await page.screenshot({ path: path.join(shots, "network-390-added.png") });
			await page.click('.net-list li:has(code:text-is("example.org:8443")) button:has-text("撤销")');
			await page.waitForFunction(() => !document.body.innerText.includes("example.org:8443"), undefined, { timeout: 10_000 });
			// The global layer is untouched by the container edit:切回「全局」段再数。
			await page.click('.segmented button:has-text("全局")');
			await page.waitForSelector(".net-list.readonly li", { timeout: 10_000 });
			const stillGlobal = await page.$$eval(".net-list.readonly li", items => items.length);
			assert.ok(stillGlobal === globalRules, "the global layer is unchanged");
		}

		if (label === "tablet") {
			await page.goto(`http://127.0.0.1:${port}/?token=${token}#/`);
			await page.waitForFunction(() => document.body.innerText.includes("π Mobile"), { timeout: 15_000 });
			const entry = page.locator("button", { hasText: "网络规则" }).first();
			assert.ok(await entry.count(), "the application list offers 网络规则");
			const toggle = page.locator('button[aria-label="会话导航"]').first();
			if (await toggle.isVisible().catch(() => false)) await toggle.click();
			await entry.click();
			await page.waitForSelector(".net-list li", { timeout: 15_000 });
		}
		await page.close();
	}
	console.log("PASS network rules UI: 320/390/768 render, global read-only, container edit lands and revokes, entry present");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGKILL");
	fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);