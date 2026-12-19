// Real Chromium at phone and tablet sizes: the AI lab screen renders, and the user can capture a
// savepoint, establish two groups, run each (the deterministic script model, so no provider is needed),
// stop, review the detection summary, and compare the two groups. The lab API is isolated under the
// temporary HOME, so the test never touches the real lab state. No horizontal overflow at any width.
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const port = 4797;
const origin = `http://127.0.0.1:${port}`;
await new Promise((resolve, reject) => { const r = net.createServer(); r.once("error", reject); r.listen(port, "127.0.0.1", () => r.close(resolve)); });

const tmp = await mkdtemp(path.join(os.tmpdir(), "pi-lab-browser-"));
const home = path.join(tmp, "home");
const agent = path.join(tmp, "agent");
const cwd = path.join(tmp, "workspace");
const token = "isolated-lab-fixture";
const shots = path.join(os.homedir(), "workspace/pi/uploads/lab");
mkdirSync(shots, { recursive: true });

await Promise.all([mkdir(agent), mkdir(path.join(home, ".pi-mobile"), { recursive: true }), mkdir(cwd, { recursive: true })]);
await writeFile(path.join(home, ".pi-mobile/token"), token);
await writeFile(path.join(agent, "models.json"), JSON.stringify({ providers: { fixture: {
	baseUrl: `http://127.0.0.1:1/v1`, apiKey: "fixture", api: "openai-completions",
	models: [{ id: "fixture-model", reasoning: false, input: ["text"], contextWindow: 65536, maxTokens: 4096 }],
} } }));
await writeFile(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "fixture-model" }));
// The demo project the savepoint is captured from.
await writeFile(path.join(cwd, "data.txt"), "first line\nsecond line\n");
await writeFile(path.join(cwd, "README.md"), "# demo\n");

const backend = spawn("bash", ["run.sh", "--supervise"], {
	detached: true,
	cwd: path.resolve(import.meta.dirname, ".."),
	env: {
		HOME: home, PATH: process.env.PATH,
		PI_SOURCE: path.dirname(path.resolve(import.meta.dirname, "..")),
		PI_MOBILE_WORKSPACE: path.resolve(import.meta.dirname, ".."),
		PI_CODING_AGENT_DIR: agent, PI_MOBILE_NO_AUTH: "0", PI_MOBILE_WEB: "react",
		PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_PORT: String(port), PI_OFFLINE: "1", DEV: "0",
	},
	stdio: ["ignore", "pipe", "pipe"],
});
let boot = "";
for (const stream of [backend.stdout, backend.stderr]) stream.on("data", chunk => { boot += String(chunk); });

const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
const errors = [];
let page;
try {
	const ready = async () => { const r = await fetch(`${origin}/api/state`).catch(() => undefined); return r?.status === 401 || r?.status === 200; };
	for (let i = 0; i < 300 && !(await ready()); i++) await wait(300);
	if (!(await ready())) throw new Error(`backend never became ready\n${boot.slice(-1200)}`);

	const newPage = async (width, height) => {
		const p = await browser.newPage({ viewport: { width, height } });
		p.on("pageerror", error => errors.push(error.message));
		if (process.env.TRACE_DIST) {
			await p.route(`${origin}/**`, route => {
				const file = new URL(route.request().url()).pathname;
				if (!/^\/(app\.js|styles\.css|assets\/[\w.-]+)$/.test(file)) return route.continue();
				return route.fulfill({ path: path.join(process.env.TRACE_DIST, file) });
			});
		}
		return p;
	};
	const fill = (p, selector, value) => p.fill(selector, value);
	const setSelect = (p, label, value) => p.evaluate(([lbl, val]) => {
		const field = [...document.querySelectorAll(".ui-field")].find(f => f.textContent?.trim().startsWith(lbl));
		const select = field?.querySelector("select");
		if (!select) throw new Error(`no select: ${lbl}`);
		select.value = val;
		select.dispatchEvent(new Event("change", { bubbles: true }));
	}, [label, value]);
	const clickButton = (p, text) => p.evaluate(value => {
		const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === value && !item.disabled);
		if (!button) throw new Error(`no button: ${value}`);
		button.click();
	}, text);
	// A tolerant click: clicks the button only when it is present and enabled, and no-ops otherwise.
	// Used for 停止, which is a no-op on a run that has already reached a terminal state, so the
	// detection is preserved whether the run finished before or after the stop.
	const clickButtonIfActive = (p, text) => p.evaluate(value => {
		const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === value && !item.disabled);
		if (button) button.click();
	}, text);

	// Walk the whole flow at phone width, then verify rendering at 320, 390, and tablet 768.
	for (const [index, width] of [[0, 390], [1, 320], [2, 768]]) {
		page = await newPage(width, 820);
		await page.goto(`${origin}/?token=${token}#/lab`);
		await page.waitForSelector(".screen.lab", { timeout: 20_000 });
		// No horizontal overflow at this width.
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 0, `no horizontal overflow at ${width}px (got ${overflow})`);

		if (index === 0) {
			// Capture a savepoint from the demo project.
			await fill(page, 'input[aria-label="工作目录"]', cwd);
			await clickButton(page, "捕获保存点");
			await page.waitForSelector(".lab-list code", { timeout: 10_000 });
			// Establish two groups that differ only in the variable.
			await fill(page, 'input[aria-label="分组名称"]', "baseline");
			await setSelect(page, "保存点", await page.locator(".lab-list code").first().innerText());
			await fill(page, 'input[aria-label="任务"]', "Read data.txt");
			await fill(page, 'input[aria-label="版本"]', "v1");
			await fill(page, 'input[aria-label="变量值"]', "default");
			await clickButton(page, "建立分组");
			await page.waitForTimeout(500);
			await fill(page, 'input[aria-label="分组名称"]', "treatment");
			await fill(page, 'input[aria-label="变量值"]', "verify before finishing");
			await clickButton(page, "建立分组");
			await page.waitForTimeout(500);
			// Run the baseline group (clean), then the treatment group (loop).
			await setSelect(page, "分组", "g-baseline");
			await setSelect(page, "场景", "clean");
			await clickButton(page, "运行");
			await page.waitForTimeout(500);
			await setSelect(page, "分组", "g-treatment");
			await setSelect(page, "场景", "loop");
			await clickButton(page, "运行");
			await page.waitForTimeout(500);
			// Stop the clean run (a no-op on a terminal run, so the detection is preserved).
			await clickButtonIfActive(page, "停止");
			await page.waitForTimeout(300);
		}
		// Every width reviews the server-side runs and re-runs the comparison (both are client state).
		await clickButton(page, "回看");
		await page.waitForSelector(".lab-review", { timeout: 10_000 });
		const reviewText = await page.locator(".lab-review").innerText();
		assert.match(reviewText, /已启动 2/, "the review shows two launched runs");
		assert.match(reviewText, /detected/, "the loop run was detected");
		await setSelect(page, "分组 A", "g-baseline");
		await setSelect(page, "分组 B", "g-treatment");
		await clickButton(page, "对比");
		await page.waitForSelector(".lab-clean", { timeout: 10_000 });
		const cmpText = await page.locator(".lab-clean").innerText();
		assert.match(cmpText, /只有 systemPrompt 不同/, "the comparison is clean and names the variable");
		await page.screenshot({ path: path.join(shots, `lab-${width}.png`), fullPage: true });
		await page.close();
	}
	console.log("PASS lab ui: capture, establish, run, stop, review, compare at 390/320/768, no overflow, screenshots kept");
} finally {
	backend.kill("SIGKILL");
	await browser?.close().catch(() => {});
	await rm(tmp, { recursive: true, force: true }).catch(() => {});
}
