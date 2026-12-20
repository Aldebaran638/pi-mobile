// Real Chromium at 320/390/768: a message that referenced a Skill shows a chip, not the injected body,
// and the overlay opens and closes without touching the conversation.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skill-chip-ui-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi/uploads/skill-chip");
fs.mkdirSync(shots, { recursive: true });

fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

// One real transcript row whose text is what Pi actually stores for /skill:<name>.
const body = "这是一段用来检查浮层的技能正文。".repeat(8);
const command = `<skill name="minimalist-frontend-ui" location="${path.join(agent, "skills/minimalist-frontend-ui/SKILL.md")}">\nReferences are relative to the skill directory.\n\n${body}\n</skill>\n\n把侧栏收起来`;
const manager = SessionManager.create(cwd, path.join(agent, "sessions"));
manager.appendMessage({ role: "user", content: command, timestamp: Date.now() });
manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "好的。" }], timestamp: Date.now() });
const sessionFile = manager.getSessionFile();
assert.ok(sessionFile, "会话文件应当已写入");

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
let browser;

try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	// Open it over WS so the server's lookup serves this session.
	const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
	await once(ws, "open");
	ws.send(JSON.stringify({ type: "open", cwd, sessionFile }));
	await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("session did not open")), 30_000);
		ws.on("message", raw => {
			const message = JSON.parse(String(raw));
			if (message.type === "hello" && message.state?.open === true) { clearTimeout(timer); resolve(); }
		});
	});
	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });

	for (const [label, width, height] of [["320", 320, 720], ["390", 390, 820], ["tablet", 768, 1024]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/chat?cwd=${encodeURIComponent(cwd)}&session=${encodeURIComponent(sessionFile)}`);
		await page.waitForSelector(".skill-chip", { timeout: 20_000 }).catch(async error => {
			console.error(`[debug] ${label}:`, (await page.evaluate(() => document.body.innerText)).slice(0, 300), errors.join("; "));
			throw error;
		});
		const bubble = await page.evaluate(() => {
			const user = document.querySelector(".msg-user");
			return user ? user.innerText : "";
		});
		assert.ok(bubble.includes("minimalist-frontend-ui"), `${label}: chip 显示技能名`);
		assert.ok(bubble.includes("把侧栏收起来"), `${label}: 用户自己写的话还在`);
		assert.ok(!bubble.includes("<skill"), `${label}: 气泡里没有原始标记`);
		assert.ok(!bubble.includes("这是一段用来检查浮层的技能正文"), `${label}: 正文不铺在气泡里`);
		// The tab title comes from the first user message; it must not dump the skill body either.
		const title = await page.evaluate(() => document.querySelector(".topbar strong")?.textContent ?? document.querySelector(".sidebar-header strong")?.textContent ?? "");
		assert.ok(!title.includes("<skill"), `${label}: 标题里没有原始标记（实际「${title}」）`);

		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 1, `${label}: 无横向溢出，实际 ${overflow}px`);
		const box = await page.$eval(".skill-chip", element => {
			const rect = element.getBoundingClientRect();
			return { width: rect.width, height: rect.height };
		});
		assert.ok(box.height >= 30, `${label}: chip 触控目标够高，实际 ${Math.round(box.height)}px`);

		// The overlay holds the body, is scrollable, and the × closes it without sending anything.
		await page.click(".skill-chip");
		await page.waitForSelector(".skill-sheet", { timeout: 10_000 });
		const sheetBody = await page.$eval(".skill-sheet-body", element => element.textContent ?? "");
		assert.ok(sheetBody.includes("这是一段用来检查浮层的技能正文"), `${label}: 浮层里有正文`);
		const sheetOverflow = await page.$eval(".skill-sheet", element => element.getBoundingClientRect().right - document.documentElement.clientWidth);
		assert.ok(sheetOverflow <= 1, `${label}: 浮层不超出屏幕`);
		await page.screenshot({ path: path.join(shots, `chip-${label}-overlay.png`) });
		await page.click('[aria-label="关闭技能正文"]');
		await page.waitForFunction(() => !document.querySelector(".skill-sheet"), { timeout: 10_000 });
		await page.close();
	}
	console.log("skill-chip-ui: 320/390/768 气泡只显示 chip、浮层可开可关、无溢出");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);