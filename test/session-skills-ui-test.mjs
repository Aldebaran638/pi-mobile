// Real Chromium at 320/390/768 on the session Skill page: both same-named rows show, the covered one is
// labelled, nothing overflows, and every control stays inside the viewport.
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
const { default: WebSocket } = await import("../node_modules/ws/index.js");
import assert from "node:assert/strict";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-session-skills-ui-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi/uploads/session-skills");
fs.mkdirSync(shots, { recursive: true });

fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

const skill = (root, name, description) => {
	fs.mkdirSync(path.join(root, name), { recursive: true });
	fs.writeFileSync(path.join(root, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n\n正文\n`);
};
skill(path.join(agent, "skills"), "dup", "个人版说明，故意写得长一些用来检查窄屏换行");
skill(path.join(cwd, ".pi", "skills"), "dup", "项目版说明，它才是生效的那个");
skill(path.join(agent, "skills"), "solo", "只有个人有");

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

/** Create a session file with one message (an empty session is never written), then open it over WS. */
async function openSession(token) {
	// Pi does not persist a session that has no conversation, so seed one message first.
	const manager = SessionManager.create(cwd, path.join(agent, "sessions"));
	manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
	const sessionFile = manager.getSessionFile();
	assert.ok(sessionFile, "会话文件应当已写入");
	const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
	await once(ws, "open");
	ws.send(JSON.stringify({ type: "open", cwd, sessionFile }));
	const opened = new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`session did not open: ${log.slice(-300)}`)), 30_000);
		ws.on("message", (raw) => {
			const message = JSON.parse(String(raw));
			if (message.type === "hello" && message.state?.open === true) { clearTimeout(timer); resolve(); }
			if (message.type === "error") { clearTimeout(timer); reject(new Error(message.message)); }
		});
	});
	await opened;
	ws.close();
	return sessionFile;
}

try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	const sessionFile = await openSession(token);
	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });

	for (const [label, width, height] of [["320", 320, 720], ["390", 390, 820], ["tablet", 768, 1024]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/session-skills?session=${encodeURIComponent(sessionFile)}`);
		await page.waitForSelector(".skill-list > li", { timeout: 20_000 }).catch(async error => {
			console.error(`[debug] ${label}:`, (await page.evaluate(() => document.body.innerText)).slice(0, 300), errors.join("; "));
			throw error;
		});
		const text = await page.evaluate(() => document.body.innerText);
		assert.ok(text.includes("个人版说明"), `${label}: 被覆盖的个人行也在`);
		assert.ok(text.includes("项目版说明"), `${label}: 生效的项目行在`);
		assert.ok(text.includes("被同名覆盖"), `${label}: 被覆盖行有标记`);
		assert.ok(text.includes("覆盖 1 个同名"), `${label}: 生效行说明覆盖了谁`);
		assert.ok(text.includes("solo"), `${label}: 独有的个人 Skill 也在`);

		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 1, `${label}: 无横向溢出，实际 ${overflow}px`);
		const clipped = await page.evaluate(() => {
			const width = document.documentElement.clientWidth;
			return [...document.querySelectorAll(".session-skills button, .session-skills strong")]
				.map(element => ({ label: element.textContent?.trim().slice(0, 10) ?? "", rect: element.getBoundingClientRect() }))
				.filter(row => row.rect.width > 0 && (row.rect.right > width + 1 || row.rect.left < -1))
				.map(row => row.label);
		});
		assert.deepEqual(clipped, [], `${label}: 按钮与名字完整`);
		await page.screenshot({ path: path.join(shots, `session-skills-${label}.png`) });
		await page.close();
	}
	console.log("session-skills-ui: 320/390/768 同名两行都在、标出覆盖、无溢出");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);