import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-review-ui-"));
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const labRoot = path.join(root, "lab");
const tempWeb = fs.mkdtempSync(path.join(tmpdir(), "lab-review-web-"));
const built = spawnSync(process.execPath, [path.join(repo, "frontend/node_modules/vite/bin/vite.js"), "build", "--outDir", tempWeb, "--emptyOutDir"], { cwd: path.join(repo, "frontend"), encoding: "utf8", timeout: 60_000 });
assert.equal(built.status, 0, `frontend build failed: ${built.stderr?.slice(-500)}`);
for (const dir of [home, agent, labRoot]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }] } } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

function seedItem(trialId: string, label: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:12px;font:16px sans-serif"><h1>${label}</h1><button id="tap">点我</button><p id="out">未点击</p><script src="./app.js"></script></body></html>`;
  const script = `document.getElementById('tap').addEventListener('click',()=>{document.getElementById('out').textContent='已点击';});`;
  const artifacts = [];
  let total = 0;
  for (const [rel, mime, text] of [["dist/index.html", "text/html", html], ["dist/app.js", "text/javascript", script]] as const) {
    const data = Buffer.from(text);
    const sha = createHash("sha256").update(data).digest("hex");
    const blob = path.join(labRoot, "library", "artifacts", "blobs", sha.slice(0, 2), sha);
    fs.mkdirSync(path.dirname(blob), { recursive: true });
    fs.writeFileSync(blob, data);
    artifacts.push({ path: rel, sha256: sha, size: data.length, mimeType: mime });
    total += data.length;
  }
  const trialDir = path.join(labRoot, "library", "trials", trialId);
  fs.mkdirSync(trialDir, { recursive: true });
  fs.writeFileSync(path.join(trialDir, "artifacts.json"), JSON.stringify({
    format: 1, trialId, frozenDigest: artifacts[0]!.sha256, extractedAt: new Date().toISOString(), validatedFiles: 2,
    sourceDiff: { files: [], patchTruncated: false }, artifacts,
    screenshots: [], logs: [], totals: { files: 2, bytes: total, blobs: 2 },
  }));
}
seedItem("trial-review-a", "作品甲");
seedItem("trial-review-b", "作品乙");
const batchId = "ui-review-batch";
fs.mkdirSync(path.join(labRoot, "library", "reviews"), { recursive: true });
fs.writeFileSync(path.join(labRoot, "library", "reviews", `${batchId}.json`), JSON.stringify({
  format: 1, batchId, sealedAt: new Date().toISOString(), state: "sealed", revision: "rev-start",
  note: "本批次为单模型批次，无法隐藏已知模型选型；作品自署名允许标记。",
  items: [
    { ticket: "review-item-a", attemptId: "trial-review-a", title: "匿名作品甲", prompt: "请完成作品甲。", reviewPoints: "检查空态。" },
    { ticket: "review-item-b", attemptId: "trial-review-b", title: "匿名作品乙", prompt: "请完成作品乙。", reviewPoints: "检查交互。" },
  ],
  evaluations: {}, excludedCount: 0,
}, null, 2));

const probe = http.createServer();
await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
const address = probe.address();
assert.ok(address && typeof address !== "string");
const port = address.port;
await new Promise<void>((resolve) => probe.close(() => resolve()));
const child = spawn(process.execPath, ["--import", path.resolve(repo, "../packages/coding-agent/src/experimental/source-resolver.ts"), path.join(repo, "server/server.mts")], {
  env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: tempWeb, PI_MOBILE_LAB_DIR: labRoot },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
child.stdout.on("data", (chunk) => { log += chunk; });
child.stderr.on("data", (chunk) => { log += chunk; });
let browser;
try {
  let token = "";
  for (let i = 0; i < 120 && !token; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    try { token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim(); } catch { /* starting */ }
  }
  assert.ok(token, `worker did not start: ${log.slice(-400)}`);
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? path.join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome"), args: ["--no-sandbox"] });
  const page = await browser.newPage();
  for (const [width, height] of [[320, 680], [390, 820]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${port}/?token=${token}#/lab-review?batch=${batchId}`);
    await page.locator(".lab-review-frame").waitFor({ timeout: 10_000 });
    await page.evaluate(async () => {
      const panel = document.querySelector(".term-panel");
      if (panel) await Promise.all(panel.getAnimations().map(animation => animation.finished));
    });
    const measurements = await page.evaluate(() => {
      const frame = document.querySelector(".lab-review-frame")!.getBoundingClientRect();
      const actions = document.querySelector(".lab-review-actions")!.getBoundingClientRect();
      const buttons = [...document.querySelectorAll(".lab-review-actions .ui-btn")].map((button) => {
        const rect = button.getBoundingClientRect();
        return { text: button.textContent ?? "", width: rect.width, height: rect.height, left: rect.left, right: rect.right, bottom: rect.bottom };
      });
      return { frame: { top: frame.top, bottom: frame.bottom, left: frame.left, right: frame.right }, actions: { top: actions.top, bottom: actions.bottom }, buttons, innerHeight: window.innerHeight, innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth };
    });
    assert.ok(measurements.actions.top >= measurements.frame.bottom - 1, `${width}: bottom actions overlap the preview frame`);
    assert.ok(measurements.actions.bottom <= measurements.innerHeight + 1, `${width}: bottom actions must be visible without scrolling (${measurements.actions.bottom}/${measurements.innerHeight})`);
    assert.ok(measurements.scrollWidth <= measurements.innerWidth + 1, `${width}: horizontal overflow`);
    assert.equal(measurements.buttons.length, 3);
    for (const button of measurements.buttons) {
      assert.ok(button.height >= 44, `${width}: button too small ${button.text} ${button.height}`);
      assert.ok(button.width >= 60, `${width}: button too narrow ${button.text} ${button.width}`);
      assert.ok(button.left >= 0 && button.right <= measurements.innerWidth + 1, `${width}: button clipped ${button.text}`);
    }
  }
  // Real phone flow: preview interaction, 稍后评 moves to the end, refresh keeps progress, go back and re-judge.
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto(`http://127.0.0.1:${port}/?token=${token}#/lab-review?batch=${batchId}`);
  await page.locator(".lab-review-frame").waitFor();
  const frame = page.frameLocator(".lab-review-frame");
  await frame.locator("#tap").click();
  assert.equal(await frame.locator("#out").textContent(), "已点击");
  await page.getByRole("button", { name: "稍后评" }).click();
  await page.getByText(/稍后 1 · 待评 1/).waitFor();
  await page.getByText("匿名作品乙").waitFor();
  await page.reload();
  await page.locator(".lab-review-frame").waitFor();
  await page.getByText(/已评 0 · 稍后 1 · 待评 1/).waitFor();
  await page.getByText("匿名作品乙").waitFor();
  await page.getByRole("button", { name: "满意可用" }).click();
  await page.getByText(/已评 1 · 稍后 1 · 待评 0/).waitFor();
  // The later item moved to the end and is now the only one pending; go back to it and re-judge.
  await page.getByText("匿名作品甲").waitFor();
  await page.getByRole("button", { name: /第 1 件/ }).click();
  await page.getByRole("button", { name: "需修改" }).click();
  await page.getByText(/已评 2 · 稍后 0 · 待评 0/).waitFor();
  const saved = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "reviews", `${batchId}.json`), "utf8")) as { evaluations: Record<string, { choice: string; selfMarked?: boolean }> };
  assert.equal(saved.evaluations["review-item-a"]?.choice, "needs-work");
  assert.equal(saved.evaluations["review-item-b"]?.choice, "usable");
  console.log("PASS lab review UI: 320/390 bottom actions visible and clear of preview, touch targets >=44px, interaction, later-to-end, refresh resume and re-judge persist");
} finally {
  await browser?.close();
  child.kill("SIGKILL");
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(tempWeb, { recursive: true, force: true });
}
process.exit(0);
