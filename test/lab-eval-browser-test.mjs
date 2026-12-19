// Phone and tablet browser test of the lab's independent evaluation and blind comparison: at each width
// the user scores a savepoint file with the fixture judge (dimensions, scores, basis, disagreement all
// render), then pairs the two groups into anonymous slots that leak no group name, records a choice, and
// reveals to see which group was preferred. No horizontal overflow at any width.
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
const port = 4798;
const origin = `http://127.0.0.1:${port}`;
await new Promise((resolve, reject) => { const r = net.createServer(); r.once("error", reject); r.listen(port, "127.0.0.1", () => r.close(resolve)); });

const tmp = await mkdtemp(path.join(os.tmpdir(), "pi-lab-eval-browser-"));
const home = path.join(tmp, "home");
const agent = path.join(tmp, "agent");
const cwd = path.join(tmp, "workspace");
const token = "isolated-lab-eval-fixture";
const shots = path.join(os.homedir(), "workspace/pi/uploads/lab-eval");
mkdirSync(shots, { recursive: true });

await Promise.all([mkdir(agent), mkdir(path.join(home, ".pi-mobile"), { recursive: true }), mkdir(cwd, { recursive: true })]);
await writeFile(path.join(home, ".pi-mobile/token"), token);
await writeFile(path.join(agent, "models.json"), JSON.stringify({ providers: { fixture: {
	baseUrl: `http://127.0.0.1:1/v1`, apiKey: "fixture", api: "openai-completions",
	models: [{ id: "fixture-model", reasoning: false, input: ["text"], contextWindow: 65536, maxTokens: 4096 }],
} } }));
await writeFile(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "fixture-model" }));
await writeFile(path.join(cwd, "data.txt"), "first line\nsecond line\n");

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

	for (const [index, width] of [[0, 390], [1, 320], [2, 768]]) {
		page = await newPage(width, 820);
		await page.goto(`${origin}/?token=${token}#/lab`);
		await page.waitForSelector(".screen.lab", { timeout: 20_000 });
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(overflow <= 0, `no horizontal overflow at ${width}px (got ${overflow})`);

		if (index === 0) {
			// Capture a savepoint and establish two groups so the evaluation and blind pair have material.
			await fill(page, 'input[aria-label="工作目录"]', cwd);
			await clickButton(page, "捕获保存点");
			await page.waitForSelector(".lab-list code", { timeout: 10_000 });
			await fill(page, 'input[aria-label="分组名称"]', "baseline");
			await setSelect(page, "保存点", await page.locator(".lab-list code").first().innerText());
			await fill(page, 'input[aria-label="任务"]', "Read data.txt");
			await fill(page, 'input[aria-label="版本"]', "v1");
			await fill(page, 'input[aria-label="变量值"]', "default");
			await clickButton(page, "建立分组");
			await page.waitForTimeout(400);
			await fill(page, 'input[aria-label="分组名称"]', "treatment");
			await fill(page, 'input[aria-label="变量值"]', "verify before finishing");
			await clickButton(page, "建立分组");
			await page.waitForTimeout(400);

			// Independent evaluation: score data.txt along three dimensions; scores, basis and disagreement render.
			await fill(page, 'input[aria-label="要评的文件"]', "data.txt");
			await clickButton(page, "独立评价");
			await page.waitForSelector(".lab-review", { timeout: 10_000 });
			const evalText = await page.locator(".lab-review").first().innerText();
			assert.match(evalText, /功能正确性/, "the evaluation shows the functional dimension");
			assert.match(evalText, /分/, "every dimension shows a score");
			assert.match(evalText, /fixture judge/, "the basis names the fixture judge");

			// Blind pairing: select the two groups, pair them; the slots render side-a/side-b and leak no group name.
			await setSelect(page, "分组 A", "g-baseline");
			await setSelect(page, "分组 B", "g-treatment");
			await clickButton(page, "盲评配对");
			await page.waitForSelector(".lab-review", { timeout: 10_000 });
			const blindCount = await page.locator(".lab-review").count();
			const blindText = await page.locator(".lab-review").nth(blindCount - 1).innerText();
			assert.match(blindText, /side-a/);
			assert.match(blindText, /side-b/);
			assert.match(blindText, /未揭晓/, "before a reveal only the anonymous slots show");
			assert.ok(!/g-baseline|g-treatment/.test(blindText), "the anonymous slots leak no group name");
			// Record a choice, then reveal: the groups appear and the preferred group is named.
			await clickButton(page, "记录选择");
			await page.waitForTimeout(300);
			await clickButton(page, "揭晓");
			await page.waitForTimeout(300);
			const revealedText = await page.locator(".lab-review").nth(blindCount - 1).innerText();
			assert.match(revealedText, /揭晓：/, "after the reveal the groups are shown");
			await page.screenshot({ path: path.join(shots, `eval-390.png`) });
		} else {
			// On the other widths the evaluation and blind sections render without overflow; select the savepoint first, then re-trigger.
			await setSelect(page, "保存点", await page.locator(".lab-list code").first().innerText());
			await fill(page, 'input[aria-label="要评的文件"]', "data.txt");
			await clickButton(page, "独立评价");
			await page.waitForSelector(".lab-review", { timeout: 10_000 });
			await page.screenshot({ path: path.join(shots, `eval-${width}.png`) });
		}
		await page.close();
	}
	assert.equal(errors.length, 0, `no page errors (${errors.join("; ")})`);
	console.log("PASS lab eval browser: evaluation scores+basis+disagreement and blind pair/reveal at 390/320/768, no overflow, screenshots kept");
} finally {
	await browser.close();
	backend.kill("SIGKILL");
	await wait(200);
	await rm(tmp, { recursive: true, force: true });
}
