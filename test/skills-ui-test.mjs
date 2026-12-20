// Real Chromium at 320/390/768: the Skill center shows the personal scope only, never overflows, and
// every control stays inside the viewport even with a very long name and description.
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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-skills-ui-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi/uploads/skills-ui");
fs.mkdirSync(shots, { recursive: true });

fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

const longName = "very-long-skill-name-used-to-check-narrow-layout-does-not-break";
const longDescription = "这条说明故意写得很长，用来检查窄屏下是否会撑破布局。".repeat(4);
const skill = (root, name, description) => {
	fs.mkdirSync(path.join(root, name), { recursive: true });
	fs.writeFileSync(path.join(root, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n\n正文\n`);
};
skill(path.join(agent, "skills"), longName, longDescription);
skill(path.join(agent, "skills"), "review", "审阅改动");
// A project Skill must never show up on this screen.
skill(path.join(cwd, ".pi", "skills"), "project-only-skill", "项目专属");

const webDir = path.join(workspace, "frontend", "dist");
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
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/skills`);
		await page.waitForSelector(".skill-list", { timeout: 20_000 }).catch(async error => {
			console.error(`[debug] ${label}:`, (await page.evaluate(() => document.body.innerText)).slice(0, 300), errors.join("; "));
			throw error;
		});
		const text = await page.evaluate(() => document.body.innerText);
		assert.ok(text.includes(longName), `${label}: 个人 Skill 出现`);
		assert.ok(!text.includes("project-only-skill"), `${label}: 项目 Skill 不出现在应用页`);
		assert.ok(!text.includes("项目 Skill"), `${label}: 没有项目分组标题`);
		assert.ok(text.includes("这里只管个人 Skill"), `${label}: 页头写清只管个人`);

		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 1, `${label}: 无横向溢出，实际 ${overflow}px`);

		// Every visible control must be fully inside the viewport: no clipped buttons.
		const clipped = await page.evaluate(() => {
			const width = document.documentElement.clientWidth;
			// The sidebar is a closed drawer here, so only the screen's own controls count.
			return [...document.querySelectorAll(".skill-center button")]
				.map(button => ({ label: button.textContent?.trim().slice(0, 12) ?? "", rect: button.getBoundingClientRect() }))
				.filter(row => row.rect.width > 0 && (row.rect.right > width + 1 || row.rect.left < -1))
				.map(row => `${row.label}@${Math.round(row.rect.left)}..${Math.round(row.rect.right)}`);
		});
		assert.deepEqual(clipped, [], `${label}: 按钮完整可点`);

		// A long name must stay inside its own card: measuring the element alone misses clipping by a parent.
		const spilled = await page.evaluate(() => {
			const rows = [...document.querySelectorAll(".skill-list > li")];
			const out = [];
			for (const row of rows) {
				const right = row.getBoundingClientRect().right;
				for (const child of row.querySelectorAll(".skill-line strong, .skill-line .muted")) {
					if (child.getBoundingClientRect().right > right + 1) out.push(`${child.textContent?.slice(0, 12)} 超出卡片`);
				}
			}
			return out;
		});
		assert.deepEqual(spilled, [], `${label}: 长名字与长说明不撑破卡片`);

		await page.screenshot({ path: path.join(shots, `skills-${label}.png`) });
		await page.close();
	}
	console.log("skills-ui: 320/390/768 只列个人 Skill，无溢出、无裁切");
} finally {
	if (browser) await browser.close();
	worker.kill("SIGTERM");
}
process.exit(0);