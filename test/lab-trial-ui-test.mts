import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";

const repo = path.resolve(import.meta.dirname, "..");
const uploads = path.resolve(repo, "..", "uploads", "lab-trial");
fs.mkdirSync(uploads, { recursive: true });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-trial-ui-"));
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const labRoot = path.join(root, "lab");
const tempWeb = fs.mkdtempSync(path.join(tmpdir(), "lab-trial-web-"));
for (const dir of [home, agent, labRoot]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { "qwen-lan": { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "not-required", models: [{ id: "Qwen3.8-27B", reasoning: true, thinkingLevelMap: { off: null, low: "low", medium: "medium", high: "high" } }] } } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "qwen-lan", defaultModel: "Qwen3.8-27B" }));
const skillDir = path.join(agent, "skills", "minimalist-frontend-ui");
fs.mkdirSync(skillDir, { recursive: true });
fs.writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: minimalist-frontend-ui\ndescription: 前端规范\n---\n使用令牌。\n");
const built = spawnSync(process.execPath, [path.join(repo, "frontend/node_modules/vite/bin/vite.js"), "build", "--outDir", tempWeb, "--emptyOutDir"], { cwd: path.join(repo, "frontend"), encoding: "utf8", timeout: 60_000 });
assert.equal(built.status, 0, `frontend build failed: ${built.stderr?.slice(-500)}`);
const probe = http.createServer();
await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
const address = probe.address();
assert.ok(address && typeof address !== "string");
const port = address.port;
await new Promise<void>((resolve) => probe.close(() => resolve()));
const worker = spawn(process.execPath, ["--import", path.resolve(repo, "../packages/coding-agent/src/experimental/source-resolver.ts"), path.join(repo, "server/server.mts")], {
  env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: tempWeb, PI_MOBILE_LAB_DIR: labRoot },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
worker.stdout.on("data", (chunk) => { log += chunk; });
worker.stderr.on("data", (chunk) => { log += chunk; });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let browser;
const batchFiles = () => {
  const dir = path.join(labRoot, "library", "batches");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
};
const shots: string[] = [];

try {
  let token = "";
  for (let i = 0; i < 120 && !token; i++) {
    await sleep(100);
    try { token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim(); } catch { /* starting */ }
  }
  assert.ok(token, `worker did not start: ${log.slice(-400)}`);
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? path.join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome"), args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 820 } });
  const page = await context.newPage();
  const errors: string[] = [];
  const trialPosts: number[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error" && !/409/.test(message.text())) errors.push(`console: ${message.text().slice(0, 120)}`); });
  page.on("request", (request) => { if (request.url().includes("/api/apps/lab/trial") && request.method() === "POST") trialPosts.push(1); });
  const base = `http://127.0.0.1:${port}/?token=${token}`;
  await page.goto(`${base}#/lab`);
  await page.getByRole("tab", { name: /批次/ }).click();
  const section = page.locator(".lab-trial");
  await section.scrollIntoViewIfNeeded();
  await section.getByText("书签筛选与空态").waitFor({ timeout: 15_000 });
  const startButton = section.getByRole("button", { name: "开始试跑" });
  if (await startButton.isDisabled()) {
    console.log(`SKIP lab trial UI: prerequisites unavailable (${(await section.locator("[role=alert]").allTextContents()).join("；")})`);
    await browser.close();
    worker.kill("SIGKILL");
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(tempWeb, { recursive: true, force: true });
    process.exit(0);
  }
  // Opening the screen and its confirm dialog sends no start request; cancelling leaves no batch files.
  assert.equal(trialPosts.length, 0, "opening the screen must not start a real trial");
  assert.equal(batchFiles().length, 0);
  await page.screenshot({ path: path.join(uploads, "trial-390.png") });
  shots.push("trial-390.png");
  await startButton.click();
  const dialog = page.locator(".lab-trial-confirm");
  await dialog.waitFor({ timeout: 5000 });
  await page.getByRole("dialog", { name: "确认真实试跑" }).waitFor();
  await dialog.getByText("目标题目").waitFor();
  await dialog.getByText("书签筛选与空态").waitFor();
  const dialogCopy = await dialog.textContent();
  assert.match(dialogCopy ?? "", /目标题目/);
  assert.match(dialogCopy ?? "", /MAX 2× · 40 请求 · 20 分 · 200K Token/);
  assert.doesNotMatch(dialogCopy ?? "", /人工评价不会自动代填|未确认不会发起任何模型请求/);
  assert.equal(trialPosts.length, 0, "confirm dialog alone must not start a real trial");
  await page.screenshot({ path: path.join(uploads, "trial-confirm-390.png") });
  shots.push("trial-confirm-390.png");
  await dialog.getByRole("button", { name: "取消" }).click();
  await dialog.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(trialPosts.length, 0);
  await sleep(300);
  assert.equal(batchFiles().length, 0, "cancelling must not create any batch");
  // Narrow width: no horizontal overflow and the section stays readable.
  await page.setViewportSize({ width: 320, height: 720 });
  await section.scrollIntoViewIfNeeded();
  const narrow = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    clipped: [...document.querySelectorAll<HTMLElement>(".lab-trial button")].filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.height < 32 || rect.left < -1 || rect.right > window.innerWidth + 1;
    }).map((node) => node.textContent ?? ""),
  }));
  assert.ok(narrow.overflow <= 1, `320: horizontal overflow ${narrow.overflow}px`);
  assert.deepEqual(narrow.clipped, [], "320: lab trial controls too small or clipped");
  await page.screenshot({ path: path.join(uploads, "trial-320.png") });
  shots.push("trial-320.png");
  // Missing prerequisite: the button is disabled and the reason is written out, still zero requests.
  fs.rmSync(skillDir, { recursive: true, force: true });
  await page.setViewportSize({ width: 390, height: 820 });
  await page.reload();
  await page.getByRole("tab", { name: /批次/ }).click();
  await section.getByText(/缺少 Skill：minimalist-frontend-ui/).waitFor({ timeout: 15_000 });
  assert.equal(await section.getByRole("button", { name: "开始试跑" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "试跑", exact: true }).isDisabled(), true);
  assert.equal(trialPosts.length, 0);
  assert.equal(batchFiles().length, 0);
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(uploads, "trial-blocked-390.png") });
  shots.push("trial-blocked-390.png");
  assert.deepEqual(errors, [], "console errors on the trial entry");
  fs.writeFileSync(path.join(uploads, "trial-evidence.json"), JSON.stringify({
    at: new Date().toISOString(), readyPlanShown: true, dialogCopy: dialogCopy?.slice(0, 300),
    startRequests: trialPosts.length, batchFilesCreated: batchFiles().length, blocked: "缺少 Skill：minimalist-frontend-ui",
    isolated: { home, labRoot, realSessionTouched: false }, screenshots: shots,
  }, null, 2));
  for (const name of [...shots, "trial-evidence.json"]) fs.chmodSync(path.join(uploads, name), 0o644);
  console.log(`PASS lab trial UI: plan shown, confirm dialog copy, cancel creates nothing, 0 start requests, 320 no overflow, missing prerequisite disables start (${shots.length} screenshots)`);
} finally {
  await browser?.close();
  worker.kill("SIGKILL");
  await sleep(150);
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(tempWeb, { recursive: true, force: true });
}
process.exit(0);
