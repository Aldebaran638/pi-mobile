// Screenshot every screen for the visual audit: one run per viewport, no behaviour assertions.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-audit-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi/uploads/audit");
fs.mkdirSync(shots, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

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

const SCREENS = [["home", "#/home"], ["prompts", "#/prompts"], ["tools", "#/prompts?tab=tools"], ["skills", "#/skills"],
	["network", "#/network"], ["usage", "#/qwen"], ["requests", "#/requests"], ["feedback", "#/feedback"], ["lab", "#/lab"], ["settings", "#/settings"], ["browse", "#/browse"]];
const WIDTHS = (process.env.AUDIT_WIDTHS ?? "390").split(",").map(Number);

try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
	for (const width of WIDTHS) {
		const height = width <= 390 ? (width === 320 ? 720 : 820) : 1024;
		for (const [label, hash] of SCREENS) {
			const page = await browser.newPage({ viewport: { width, height } });
			const errors = [];
			page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
			page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 120)}`); });
			await page.goto(`http://127.0.0.1:${port}/?token=${token}${hash}`);
			await sleep(1000);
			const measure = await page.evaluate(() => ({
				overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
				height: document.documentElement.scrollHeight,
			}));
			await page.screenshot({ path: path.join(shots, `${label}-${width}.png`), fullPage: false });
			// 无会话时接口回 409 是预期的，其余控制台错误都算问题。
			const unexpected = errors.filter(error => !/409/.test(error));
			assert.deepEqual(unexpected, [], `${width} ${label}: 控制台有错误`);
			assert.ok(measure.overflow <= 1, `${width} ${label}: 横向溢出 ${measure.overflow}px`);
			console.log(`${width} ${label}: overflow=${measure.overflow} height=${measure.height}${errors.length ? ` (409 expected)` : ""}`);
			await page.close();
		}
	}
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);