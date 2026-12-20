// Frontend acceptance gate: the layout/motion auditor must report zero errors on the built shell, and the
// real page must stay inside five viewport tiers without console errors or horizontal overflow.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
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

const run = promisify(execFile);
const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const frontend = path.join(workspace, "frontend");
const auditor = path.join(os.homedir(), ".pi/agent/skills/minimalist-frontend-ui/scripts/check_motion.py");
const built = path.join(frontend, "dist", "index.html");

// 1. Static audit of the built shell. Only errors block; warnings are reported with their reason.
assert.ok(fs.existsSync(built), `先构建前端：${built} 不存在`);
const { stdout } = await run("python3", [auditor, built]).catch(error => ({ stdout: String(error.stdout ?? error.message) }));
const summary = /Summary:\s*(\d+) error\(s\),\s*(\d+) warning\(s\)/.exec(stdout);
assert.ok(summary, `检查器输出无法解析：${stdout.slice(-300)}`);
assert.equal(Number(summary[1]), 0, `布局/动效检查报错：${stdout.slice(-600)}`);
// The auditor reads a single HTML file, so it cannot see rules living in external CSS bundles. Ours use
// tabular-nums already; treat that specific warning as known, anything else as a real finding.
const warnings = stdout.split("\n").filter(line => line.includes("WARNING")).filter(line => !line.includes("MISSING_TABULAR_NUMS") && !line.includes("Selenium not installed"));
assert.deepEqual(warnings, [], `检查器有未解释的告警：\n${warnings.join("\n")}`);
const hasTabular = fs.readFileSync(path.join(frontend, "src/components/composer/composer.css"), "utf8").includes("tabular-nums");
assert.ok(hasTabular, "动态数字应使用 tabular-nums");

// 2. Five viewport tiers: the page must fit and stay quiet.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-motion-audit-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(frontend, "dist"), PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", chunk => { log += chunk; });
worker.stderr.on("data", chunk => { log += chunk; });
let browser;

/** The five tiers from the skill: narrow phone, short phone, tablet, desktop, wide desktop. */
const TIERS = [["320x680", 320, 680], ["390x420", 390, 420], ["768x1024", 768, 1024], ["1440x900", 1440, 900], ["1920x1080", 1920, 1080]];
try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
	for (const [label, width, height] of TIERS) {
		const page = await browser.newPage({ viewport: { width, height } });
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		for (const hash of ["#/home", "#/prompts", "#/skills"]) {
			await page.goto(`http://127.0.0.1:${port}/?token=${token}${hash}`);
			await sleep(900);
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
			assert.ok(overflow <= 1, `${label} ${hash}: 横向溢出 ${overflow}px`);
		}
		assert.deepEqual(errors, [], `${label}: 控制台有错误`);
		await page.screenshot({ path: path.join(os.homedir(), "workspace/pi/uploads/motion-audit", `${label}.png`) });
		await page.close();
	}
	console.log("motion-audit: 静态检查 0 error，五档无溢出、无控制台错误");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);