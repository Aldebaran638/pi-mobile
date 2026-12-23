import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
import { createBatch } from "../server/lab-batch.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const uploads = path.resolve(repo, "..", "uploads", "lab-viewport");
fs.mkdirSync(uploads, { recursive: true });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-viewport-"));
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const labRoot = path.join(root, "lab");
const startDir = path.join(root, "start");
const tempWeb = fs.mkdtempSync(path.join(tmpdir(), "lab-viewport-web-"));
for (const dir of [home, agent, labRoot, startDir]) fs.mkdirSync(dir, { recursive: true });
process.env.PI_MOBILE_LAB_DIR = labRoot;
const owner = `owner-${Math.random().toString(36).slice(2, 8)}`;
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const LONG_PROMPT = `${labSamples[0]!.prompt} ${"https://example.org/very-long-unbroken-reference-token-".repeat(8)} 末尾补充：把空态、筛选与批量操作一起检查。`;
const LONG_TITLE = "匿名作品 · 一个很长很长的标题用来确认窄屏不会把标题挤破或横向溢出";

function seedArtifacts(trialId: string, label: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:12px;font:16px sans-serif"><h1>${label}</h1><button id="tap">点我</button><p id="out">未点击</p><script src="./app.js"></script></body></html>`;
  const script = `document.getElementById('tap').addEventListener('click',()=>{document.getElementById('out').textContent='已点击';});`;
  const artifacts = [];
  let total = 0;
  for (const [rel, mime, text] of [["dist/index.html", "text/html", html], ["dist/app.js", "text/javascript", script]] as const) {
    const data = Buffer.from(text);
    const hash = sha(data);
    const blob = path.join(labRoot, "library", "artifacts", "blobs", hash.slice(0, 2), hash);
    fs.mkdirSync(path.dirname(blob), { recursive: true });
    fs.writeFileSync(blob, data);
    artifacts.push({ path: rel, sha256: hash, size: data.length, mimeType: mime });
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
function writeTrialRecord(trialId: string, batchId: string, status: string, stopReason?: string) {
  fs.mkdirSync(path.join(labRoot, "library", "trials"), { recursive: true });
  fs.writeFileSync(path.join(labRoot, "library", "trials", `${trialId}.json`), JSON.stringify({
    id: trialId, batchId, sample: "bookmarks", prompt: LONG_PROMPT, status, startedAt: new Date().toISOString(),
    ...(stopReason ? { stopReason } : {}), model: { provider: "qwen-lan", id: "Qwen3.8-27B" },
  }));
}
function writeCheck(trialId: string, outcome: "passed" | "failed", at: string) {
  const dir = path.join(labRoot, "library", "trials", trialId, "checks", `check-${at}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({ format: 1, trialId, checkId: `check-${at}`, checkedAt: at, outcome, reasons: [] }));
}
function markBatch(batchId: string, phases: { phase: string; trialId?: string; stopReason?: string }[]) {
  const file = path.join(labRoot, "library", "batches", `${batchId}.json`);
  const batch = JSON.parse(fs.readFileSync(file, "utf8"));
  batch.status = "complete";
  batch.attempts.forEach((attempt: Record<string, unknown>, index: number) => {
    const next = phases[index];
    if (!next) return;
    attempt.phase = next.phase;
    if (next.trialId) { attempt.trialId = next.trialId; attempt.claimedAt = new Date().toISOString(); }
  });
  fs.writeFileSync(file, JSON.stringify(batch, null, 2));
}

// Sealed batch for the review screen: two anonymous items, one long prompt/title.
const reviewBatchId = "viewport-review";
createBatch({ labRoot, batchId: reviewBatchId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 2, startDirectory: startDir }] });
const reviewAttempts = (JSON.parse(fs.readFileSync(path.join(labRoot, "library", "batches", `${reviewBatchId}.json`), "utf8")).attempts as { id: string }[]).map((row) => row.id);
for (const id of reviewAttempts) { writeTrialRecord(id, reviewBatchId, "completed", "delivered"); seedArtifacts(id, `作品 ${id.slice(-4)}`); }
markBatch(reviewBatchId, reviewAttempts.map((id) => ({ phase: "done", trialId: id })));
fs.mkdirSync(path.join(labRoot, "library", "reviews"), { recursive: true });
const reviewFile = path.join(labRoot, "library", "reviews", `${reviewBatchId}.json`);
const sealedReview = {
  format: 1, batchId: reviewBatchId, sealedAt: new Date().toISOString(), state: "sealed", revision: "rev-start",
  note: "本批次为单模型批次，无法隐藏已知模型选型；作品自署名允许标记。",
  items: [
    { ticket: "viewport-item-a", attemptId: reviewAttempts[0], sourceOrder: 1, sample: "bookmarks", title: LONG_TITLE, prompt: LONG_PROMPT, reviewPoints: "检查空态、筛选与批量操作，长文本不撑破页面。" },
    { ticket: "viewport-item-b", attemptId: reviewAttempts[1], sourceOrder: 2, sample: "bookmarks", title: "匿名作品乙", prompt: "请完成书签筛选。", reviewPoints: "检查交互。" },
  ],
  evaluations: {}, excludedCount: 0,
};
fs.writeFileSync(reviewFile, JSON.stringify(sealedReview, null, 2));

// Revealed batch for the report screen: one qualified item, one failed-for-over-limit item.
const reportBatchId = "viewport-report";
createBatch({ labRoot, batchId: reportBatchId, owner, mode: "mock", questions: [{ sample: "bookmarks", repeats: 2, startDirectory: startDir }] });
const reportAttempts = (JSON.parse(fs.readFileSync(path.join(labRoot, "library", "batches", `${reportBatchId}.json`), "utf8")).attempts as { id: string }[]).map((row) => row.id);
writeTrialRecord(reportAttempts[0]!, reportBatchId, "completed", "delivered");
writeTrialRecord(reportAttempts[1]!, reportBatchId, "failed", "token-limit");
writeCheck(reportAttempts[0]!, "passed", "2026-12-23T01:00:00.000Z");
writeCheck(reportAttempts[1]!, "failed", "2026-12-23T01:00:00.000Z");
markBatch(reportBatchId, [{ phase: "done", trialId: reportAttempts[0] }, { phase: "failed", trialId: reportAttempts[1] }]);
const reportEvaluations = { "report-ticket-a": { choice: "usable", updatedAt: new Date().toISOString() } };
fs.writeFileSync(path.join(labRoot, "library", "reviews", `${reportBatchId}.json`), JSON.stringify({
  format: 1, batchId: reportBatchId, sealedAt: new Date().toISOString(), state: "revealed",
  revealedAt: new Date().toISOString(), revision: "rev-revealed", note: "单模型批次",
  items: [
    { ticket: "report-ticket-a", attemptId: reportAttempts[0], sourceOrder: 1, sample: "bookmarks", title: "匿名作品甲", prompt: "题面", reviewPoints: "要点" },
    { ticket: "report-ticket-b", attemptId: reviewAttempts[1], sourceOrder: 2, sample: "bookmarks", title: "匿名作品乙", prompt: "题面", reviewPoints: "要点" },
  ],
  evaluations: reportEvaluations, firstRound: reportEvaluations, excludedCount: 0,
}, null, 2));

const built = spawnSync(process.execPath, [path.join(repo, "frontend/node_modules/vite/bin/vite.js"), "build", "--outDir", tempWeb, "--emptyOutDir"], { cwd: path.join(repo, "frontend"), encoding: "utf8", timeout: 60_000 });
assert.equal(built.status, 0, `frontend build failed: ${built.stderr?.slice(-500)}`);
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }] } } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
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
const shots: string[] = [];

async function measure(page: import("/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs").Page, minTouch: number) {
  return page.evaluate((minTouch) => {
    const controls = [...document.querySelectorAll<HTMLElement>("button, [role=button], input, textarea, select")].filter((node) => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    });
    // Hit area can be larger than the visual box when a pseudo-element extends it (switches).
    // Probe real hit testing around the centre after scrolling the control into view.
    const hitHeight = (node: HTMLElement) => {
      let drawn = node.getBoundingClientRect();
      if (drawn.height >= minTouch) return drawn.height;
      node.scrollIntoView({ block: "center" });
      drawn = node.getBoundingClientRect();
      const x = drawn.left + drawn.width / 2;
      const cy = drawn.top + drawn.height / 2;
      const hits = (y: number) => {
        const el = document.elementFromPoint(x, y);
        return !!el && (el === node || node.contains(el));
      };
      let top = cy;
      let bottom = cy;
      while (top - 1 >= 0 && cy - top < 24 && hits(top - 1)) top -= 1;
      while (bottom + 1 <= window.innerHeight && bottom - cy < 24 && hits(bottom + 1)) bottom += 1;
      return bottom - top + 1;
    };
    const labelOf = (node: HTMLElement) => (node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 30);
    const small: string[] = [];
    const clipped: string[] = [];
    for (const node of controls) {
      const rect = node.getBoundingClientRect();
      if (rect.left < -1 || rect.right > window.innerWidth + 1) clipped.push(`${labelOf(node)}@${Math.round(rect.left)}-${Math.round(rect.right)}`);
      const height = hitHeight(node);
      if (height < minTouch || rect.width < 24) small.push(`${labelOf(node)}:${Math.round(rect.width)}x${Math.round(height)}`);
    }
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small, clipped, theme: document.documentElement.dataset.theme ?? "",
    };
  }, minTouch);
}

try {
  let token = "";
  for (let i = 0; i < 120 && !token; i++) {
    await sleep(100);
    try { token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim(); } catch { /* starting */ }
  }
  assert.ok(token, `worker did not start: ${log.slice(-400)}`);
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? path.join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome"), args: ["--no-sandbox"] });
  const base = `http://127.0.0.1:${port}/?token=${token}`;

  for (const theme of ["dark", "light"] as const) {
    for (const [width, height] of [[320, 720], [390, 820], [768, 1024], [1440, 900]] as const) {
      fs.writeFileSync(reviewFile, JSON.stringify(sealedReview, null, 2));
      const context = await browser.newContext({ viewport: { width, height } });
      await context.addInitScript((mode) => { try { localStorage.setItem("pi-theme", mode); } catch { /* ignore */ } }, theme);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 120)}`); });

      const screenChecks: { screen: string; overflow: number; small: string[]; clipped: string[] }[] = [];
      for (const [label, hash, waitText, touch] of [
        ["lab", "#/lab", "就绪 · 1/3 题", 32],
        ["lab-review", `#/lab-review?batch=${reviewBatchId}`, "体验要点", 32],
        ["lab-report", `#/lab-report?batch=${reportBatchId}`, "实验报告", 32],
      ] as const) {
        const minTouch = width >= 1440 ? 0 : touch;
        await page.goto(`${base}${hash}`);
        await page.getByText(waitText).first().waitFor({ timeout: 15_000 });
        if (label === "lab-review") {
          await page.locator(".lab-review-frame").waitFor({ timeout: 15_000 });
          const actionHeights = await page.locator(".lab-review-actions .ui-btn").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
          assert.equal(actionHeights.length, 3, `${theme}/${width}: review must have 3 choices`);
          for (const height of actionHeights) assert.ok(height >= 44, `${theme}/${width}: review choice too small (${height})`);
        }
        const file = path.join(uploads, `${label}-${theme}-${width}.png`);
        await page.screenshot({ path: file });
        shots.push(path.basename(file));
        await page.evaluate(() => {
          window.scrollTo(0, 0);
          for (const node of document.querySelectorAll<HTMLElement>(".lab-review-title, .lab-report-page, .lab-editor, .lab-stage")) node.scrollTop = 0;
        });
        await page.evaluate(async () => {
          for (const panel of document.querySelectorAll(".term-panel")) await Promise.all(panel.getAnimations().map(animation => animation.finished));
        });
        const metrics = await measure(page, minTouch);
        assert.equal(metrics.theme, theme, `${theme}/${width}/${label}: theme not applied (${metrics.theme})`);
        assert.ok(metrics.overflow <= 1, `${theme}/${width}/${label}: horizontal overflow ${metrics.overflow}px`);
        assert.deepEqual(metrics.clipped, [], `${theme}/${width}/${label}: controls clipped horizontally`);
        assert.deepEqual(metrics.small, [], `${theme}/${width}/${label}: touch target too small (<${minTouch}px)`);
        screenChecks.push({ screen: label, overflow: metrics.overflow, small: metrics.small, clipped: metrics.clipped });
      }
      // Lab redesign: tabs, expand/popover, preview modal and report tab stay inside the viewport.
      await page.goto(`${base}#/lab`);
      await page.getByText("就绪 · 1/3 题").first().waitFor({ timeout: 15_000 });
      if (width >= 1440) {
        const shell = await page.locator(".lab-shell").boundingBox();
        assert.ok(shell && shell.width <= 781, `${theme}/${width}: lab column wider than 780 (${shell?.width})`);
      }
      await page.getByRole("button", { name: "展开题目 书签筛选与空态" }).click();
      await page.getByLabel("题面 书签筛选与空态").waitFor();
      await page.getByRole("button", { name: /约束 · 2/ }).click();
      await page.getByRole("dialog", { name: "预设约束" }).waitFor();
      await page.screenshot({ path: path.join(uploads, `lab-expanded-${theme}-${width}.png`) });
      shots.push(`lab-expanded-${theme}-${width}.png`);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "预设约束" }).waitFor({ state: "detached", timeout: 2000 });
      await page.getByRole("tab", { name: /批次/ }).click();
      await page.getByText("viewport-review").first().waitFor({ timeout: 15_000 });
      const runsOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(runsOverflow <= 1, `${theme}/${width}/lab-runs: horizontal overflow ${runsOverflow}px`);
      await page.screenshot({ path: path.join(uploads, `lab-runs-${theme}-${width}.png`) });
      shots.push(`lab-runs-${theme}-${width}.png`);
      const reviewCard = page.locator("article.lab-batch", { hasText: "viewport-review" });
      await reviewCard.getByRole("button", { name: "预览" }).first().click();
      const preview = page.getByRole("dialog", { name: "作品预览" });
      await preview.waitFor({ timeout: 15_000 });
      await preview.locator(".lab-preview-frame").waitFor({ timeout: 15_000 });
      await page.evaluate(async () => { const panel = document.querySelector(".lab-preview-panel"); if (panel) await Promise.all(panel.getAnimations().map(animation => animation.finished)); });
      const previewMeasure = await page.evaluate(() => {
        const rect = document.querySelector(".lab-preview-panel")!.getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, bottom: rect.bottom, right: rect.right, innerWidth: window.innerWidth, innerHeight: window.innerHeight };
      });
      assert.ok(previewMeasure.overflow <= 1, `${theme}/${width}/lab-preview: horizontal overflow ${previewMeasure.overflow}px`);
      assert.ok(previewMeasure.bottom <= previewMeasure.innerHeight + 1 && previewMeasure.right <= previewMeasure.innerWidth + 1, `${theme}/${width}/lab-preview: modal clipped`);
      await page.screenshot({ path: path.join(uploads, `lab-preview-${theme}-${width}.png`) });
      shots.push(`lab-preview-${theme}-${width}.png`);
      await preview.getByRole("button", { name: "关闭" }).click();
      await preview.waitFor({ state: "detached", timeout: 5000 });
      await page.getByRole("tab", { name: /报告/ }).click();
      const reportTab = page.locator("#lab-view-report");
      await reportTab.waitFor({ timeout: 15_000 });
      const reportPill = reportTab.getByRole("button", { name: "viewport-report" });
      if (await reportPill.count()) await reportPill.click();
      await reportTab.getByText("自动通过").first().waitFor({ timeout: 15_000 });
      const reportOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(reportOverflow <= 1, `${theme}/${width}/lab-report-tab: horizontal overflow ${reportOverflow}px`);
      await page.screenshot({ path: path.join(uploads, `lab-report-tab-${theme}-${width}.png`) });
      shots.push(`lab-report-tab-${theme}-${width}.png`);

      // Review: long prompt wrapped, bottom actions still visible above the fold at phone widths.
      await page.goto(`${base}#/lab-review?batch=${reviewBatchId}`);
      await page.locator(".lab-review-frame").waitFor({ timeout: 15_000 });
      if (width <= 390) {
        await page.evaluate(async () => {
          const panel = document.querySelector(".term-panel");
          if (panel) await Promise.all(panel.getAnimations().map(animation => animation.finished));
        });
        const stage = await page.evaluate(() => {
          const frame = document.querySelector(".lab-review-frame")!.getBoundingClientRect();
          const actions = document.querySelector(".lab-review-actions")!.getBoundingClientRect();
          const title = document.querySelector(".lab-review-title")!.getBoundingClientRect();
          return { frameBottom: frame.bottom, actionsTop: actions.top, actionsBottom: actions.bottom, titleWidth: title.width, innerHeight: window.innerHeight, innerWidth: window.innerWidth, prompt: document.querySelector(".lab-review-title p")!.textContent ?? "" };
        });
        assert.ok(stage.prompt.includes("末尾补充"), `${theme}/${width}: long prompt truncated`);
        assert.ok(stage.titleWidth <= stage.innerWidth + 1, `${theme}/${width}: title block overflows`);
        assert.ok(stage.actionsTop >= stage.frameBottom - 1, `${theme}/${width}: bottom actions overlap preview`);
        assert.ok(stage.actionsBottom <= stage.innerHeight + 1, `${theme}/${width}: bottom actions below the fold (${stage.actionsBottom}/${stage.innerHeight})`);
      }
      // Back control returns to the lab screen; browser back returns to the previous screen.
      await page.getByRole("button", { name: "返回批次" }).click();
      await page.getByRole("tab", { name: /批次/ }).waitFor({ timeout: 5000 });
      assert.ok(page.url().endsWith("#/lab"), `${theme}/${width}: back button did not navigate to #/lab (${page.url()})`);
      await page.goto(`${base}#/lab-report?batch=${reportBatchId}`);
      await page.getByText("实验报告").waitFor({ timeout: 5000 });
      await page.goBack();
      await page.getByRole("tab", { name: /批次/ }).waitFor({ timeout: 5000 });
      // Refresh keeps review progress and report numbers.
      await page.goto(`${base}#/lab-review?batch=${reviewBatchId}`);
      await page.locator(".lab-review-frame").waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: "稍后评", exact: true }).click();
      await page.getByText(/稍后 1 · 待评 1/).waitFor();
      await page.reload();
      await page.locator(".lab-review-frame").waitFor({ timeout: 15_000 });
      await page.getByText(/稍后 1 · 待评 1/).waitFor();
      await page.goto(`${base}#/lab-report?batch=${reportBatchId}`);
      await page.getByText("实验报告").waitFor({ timeout: 5000 });
      await page.getByText("1/2").first().waitFor({ timeout: 5000 });
      await page.reload();
      await page.getByText("1/2").first().waitFor({ timeout: 5000 });
      await page.getByText("自动通过").first().waitFor();
      const unexpected = errors.filter((row) => !/409/.test(row));
      assert.deepEqual(unexpected, [], `${theme}/${width}: console errors`);
      console.log(`${theme} ${width}: ${screenChecks.map((row) => `${row.screen}(overflow ${row.overflow})`).join(" ")} back+refresh ok`);
      await context.close();
    }
  }
  fs.writeFileSync(path.join(uploads, "viewport-evidence.json"), JSON.stringify({
    at: new Date().toISOString(), widths: [320, 390, 768], themes: ["dark", "light"],
    screens: ["lab", "lab-review", "lab-report"], isolated: { home, labRoot, realSessionTouched: false }, screenshots: shots,
  }, null, 2));
  for (const name of [...shots, "viewport-evidence.json"]) fs.chmodSync(path.join(uploads, name), 0o644);
  console.log(`PASS lab viewport: 320/390/768 dark+light, touch targets, back, long prompt and refresh verified (${shots.length} screenshots)`);
} finally {
  delete process.env.PI_MOBILE_LAB_DIR;
  await browser?.close();
  worker.kill("SIGKILL");
  await sleep(150);
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(tempWeb, { recursive: true, force: true });
}
process.exit(0);
