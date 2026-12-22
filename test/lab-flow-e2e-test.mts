import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
import { extractTrialArtifacts } from "../server/lab-artifact.mts";
import { createBatch, readBatch, requestStopAttempt, runBatch } from "../server/lab-batch.mts";
import { runTrustedCheck } from "../server/lab-check.mts";
import { destroyLabEnv } from "../server/lab-env.mts";
import { buildLabReport } from "../server/lab-report.mts";
import { revealBatchReview, sealBatchReview } from "../server/lab-review.mts";
import { startTrial, type TrialRecord } from "../server/lab-run.mts";
import { prepareStart } from "../server/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const uploads = path.resolve(repo, "..", "uploads", "lab-flow");
fs.mkdirSync(uploads, { recursive: true });
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-flow-e2e-"));
const labRoot = path.join(root, "lab");
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const tempWeb = fs.mkdtempSync(path.join(tmpdir(), "lab-flow-web-"));
for (const dir of [home, agent, labRoot]) fs.mkdirSync(dir, { recursive: true });
process.env.PI_MOBILE_LAB_MOCK = "1";
process.env.PI_MOBILE_LAB_DIR = labRoot;
const suffix = Math.random().toString(36).slice(2, 8);
const owner = `owner-${suffix}`;
const destroyed = new Set<string>();
const docker = (args: string[], timeout = 40_000) => spawnSync("docker", args, { encoding: "utf8", timeout });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanupTrials() {
  const dir = path.join(labRoot, "library", "trials");
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(dir, entry), "utf8")) as TrialRecord;
      if (record.env && !destroyed.has(record.env.name)) { destroyLabEnv(record.env); destroyed.add(record.env.name); }
    } catch { /* best effort */ }
  }
}
async function waitInFlight(batchId: string) {
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    const batch = readBatch(labRoot, batchId);
    if (batch.activeAttempt) {
      try {
        const record = JSON.parse(fs.readFileSync(path.join(labRoot, "library", "trials", `${batch.activeAttempt}.json`), "utf8")) as TrialRecord;
        if (record.env) {
          const raw = docker(["exec", "--user", "node", record.env.container, "cat", "/tmp/lab-requests.jsonl"]).stdout ?? "";
          if (raw.trim().split("\n").filter(Boolean).length >= 1) return record;
        }
      } catch { /* starting */ }
    }
    await sleep(100);
  }
  throw new Error("等待真实 Pi 请求超时");
}

let browser;
let worker;
try {
  const skill = path.join(root, "skill");
  for (const sub of ["references", "scripts", "assets"]) fs.mkdirSync(path.join(skill, sub), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: 前端练习规范\n---\nUse tokens.\n");
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rules = path.join(root, "rules.md");
  fs.writeFileSync(rules, "# 前端规则\n不要横向溢出。\n");
  const start = prepareStart({
    root, destination: path.join(root, "start"), baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "e2e", checks: "base-1",
      model: { provider: "qwen-lan", id: "Qwen3.8-27B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });

  // Success + self-check rework: real Pi loop in temporary containers, trusted check, previewable artifacts.
  const successId = `flow-${suffix}-ok`;
  createBatch({ labRoot, batchId: successId, owner, mode: "mock", mockScenario: "rework", limits: { maxRequests: 20, timeoutMs: 120_000 }, questions: [{ sample: "bookmarks", repeats: 2, startDirectory: start.directory }] });
  const successBatch = await runBatch(labRoot, successId);
  assert.equal(successBatch.status, "complete");
  assert.deepEqual(successBatch.attempts.map((row) => row.phase), ["done", "done"]);
  for (const attempt of successBatch.attempts) {
    extractTrialArtifacts(labRoot, attempt.id, { startDirectory: start.directory });
    const check = runTrustedCheck(labRoot, attempt.id, { probe: [] });
    assert.equal(check.outcome, "passed", JSON.stringify(check));
  }
  const sealed = sealBatchReview(labRoot, successId);
  assert.equal(sealed.total, 2);

  // Failure paths on real Pi + temporary containers: help, token limit, all-failed batch, interruption.
  const helpId = `flow-${suffix}-help`;
  createBatch({ labRoot, batchId: helpId, owner, mode: "mock", mockScenario: "help", limits: { maxRequests: 10, timeoutMs: 15_000 }, questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start.directory }] });
  await runBatch(labRoot, helpId);
  sealBatchReview(labRoot, helpId);
  assert.equal(revealBatchReview(labRoot, helpId, { confirm: true, revision: sealBatchReview(labRoot, helpId).revision }).state, "revealed");

  const limitId = `flow-${suffix}-limit`;
  createBatch({ labRoot, batchId: limitId, owner, mode: "mock", mockScenario: "read", limits: { maxRequests: 10, maxTokens: 10, timeoutMs: 25_000 }, questions: [{ sample: "bookmarks", repeats: 1, startDirectory: start.directory }] });
  await runBatch(labRoot, limitId);
  const limitSealed = sealBatchReview(labRoot, limitId);
  revealBatchReview(labRoot, limitId, { confirm: true, revision: limitSealed.revision });
  assert.equal(buildLabReport(labRoot, limitId).reasons[0]?.code, "token-limit");

  const failId = `flow-${suffix}-fail`;
  createBatch({ labRoot, batchId: failId, owner, mode: "mock", mockScenario: "retry", limits: { maxRequests: 1, timeoutMs: 30_000 }, questions: [{ sample: "bookmarks", repeats: 2, startDirectory: start.directory }] });
  const failBatch = await runBatch(labRoot, failId);
  assert.ok(failBatch.attempts.every((row) => row.phase === "failed"));
  const failSealed = sealBatchReview(labRoot, failId);
  assert.equal(failSealed.total, 0);

  const interruptId = `flow-${suffix}-stop`;
  createBatch({ labRoot, batchId: interruptId, owner, mode: "mock", mockScenario: "slow", limits: { maxRequests: 10, timeoutMs: 30_000 }, questions: [{ sample: "bookmarks", repeats: 2, startDirectory: start.directory }] });
  const running = runBatch(labRoot, interruptId);
  const inFlight = await waitInFlight(interruptId);
  requestStopAttempt(labRoot, interruptId);
  const interrupted = await running;
  assert.equal(interrupted.attempts[0]!.phase, "cancelled");
  assert.equal(interrupted.attempts[1]!.phase, "done");
  assert.equal((docker(["inspect", "--format", "{{.State.Running}}", inFlight.env!.container]).stdout ?? "").trim(), "false");
  const interruptSealed = sealBatchReview(labRoot, interruptId);
  revealBatchReview(labRoot, interruptId, { confirm: true, revision: interruptSealed.revision });
  assert.equal(buildLabReport(labRoot, interruptId).outcomes[0]?.reason, "stopped");

  // Isolated Mobile server + real phone-size browser flow: review, offline disconnect, re-judge, reveal, report.
  const built = spawnSync(process.execPath, [path.join(repo, "frontend/node_modules/vite/bin/vite.js"), "build", "--outDir", tempWeb, "--emptyOutDir"], { cwd: path.join(repo, "frontend"), encoding: "utf8", timeout: 60_000 });
  assert.equal(built.status, 0, built.stderr?.slice(-400));
  fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }] } } }));
  fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
  const probe = http.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  worker = spawn(process.execPath, ["--import", path.resolve(repo, "../packages/coding-agent/src/experimental/source-resolver.ts"), path.join(repo, "server/server.mts")], {
    env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: tempWeb, PI_MOBILE_LAB_DIR: labRoot },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  worker.stdout.on("data", (chunk) => { log += chunk; });
  worker.stderr.on("data", (chunk) => { log += chunk; });
  let token = "";
  for (let i = 0; i < 120 && !token; i++) {
    await sleep(100);
    try { token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim(); } catch { /* starting */ }
  }
  assert.ok(token, `worker did not start: ${log.slice(-300)}`);
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? path.join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome"), args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 820 } });
  const page = await context.newPage();
  const base = `http://127.0.0.1:${port}/?token=${token}`;
  await page.goto(`${base}#/lab`);
  await page.getByText(successId).waitFor({ timeout: 10_000 });
  assert.equal((await page.getByText(/AI 实验室/).count()) > 0, true);

  await page.goto(`${base}#/lab-review?batch=${successId}`);
  await page.locator(".lab-review-frame").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "稍后评", exact: true }).click();
  await page.getByText(/稍后 1 · 待评 1/).waitFor();
  // Simulate the phone dropping offline during review, then reconnecting.
  await context.setOffline(true);
  await sleep(500);
  await context.setOffline(false);
  await sleep(1200);
  await page.locator(".lab-review-frame").waitFor();
  await page.getByText(/稍后 1 · 待评 1/).waitFor();
  await page.getByRole("button", { name: "满意，可直接用", exact: true }).click();
  await page.getByText(/已评 1 · 稍后 1 · 待评 0/).waitFor();
  await page.getByRole("button", { name: /第 1 件/ }).click();
  await page.getByRole("button", { name: "满意，可直接用", exact: true }).click();
  await page.getByText(/已评 2 · 稍后 0 · 待评 0/).waitFor();
  await page.getByRole("button", { name: "整批揭晓", exact: true }).click();
  await page.getByRole("button", { name: "确认揭晓", exact: true }).click();
  await page.getByText(/已揭晓，首轮评价已锁定/).waitFor();
  const reviewShot = path.join(uploads, "review-revealed-390.png");
  await page.screenshot({ path: reviewShot });

  await page.goto(`${base}#/lab-report?batch=${successId}`);
  await page.getByText("2/2").first().waitFor();
  const reportShot = path.join(uploads, "report-success-390.png");
  await page.screenshot({ path: reportShot });
  await page.goto(`${base}#/lab-review?batch=${failId}`);
  await page.getByText(/本批没有可评作品/).waitFor();
  await page.getByRole("button", { name: "整批揭晓", exact: true }).click();
  await page.getByRole("button", { name: "确认揭晓", exact: true }).click();
  await page.getByText(/已揭晓：本批没有可评作品/).waitFor();
  await page.goto(`${base}#/lab-report?batch=${failId}`);
  await page.getByText(/超出请求次数上限/).first().waitFor();
  assert.equal(buildLabReport(labRoot, failId).reasons[0]?.code, "request-limit");
  const zeroShot = path.join(uploads, "report-zero-390.png");
  await page.screenshot({ path: zeroShot });

  const summary = {
    at: new Date().toISOString(),
    isolated: { home, labRoot, realSessionTouched: false },
    runs: {
      successRework: { batchId: successId, attempts: successBatch.attempts.length, phases: successBatch.attempts.map((row) => row.phase), trustedChecks: successBatch.attempts.map((row) => row.id) },
      help: { batchId: helpId }, tokenLimit: { batchId: limitId }, allFailed: { batchId: failId, attempts: failBatch.attempts.length },
      interrupted: { batchId: interruptId, phases: interrupted.attempts.map((row) => row.phase) },
    },
    browser: { offlineDisconnectRecovered: true, reviewRevealed: true, zeroReviewFinished: true },
    screenshots: [path.basename(reviewShot), path.basename(reportShot), path.basename(zeroShot)],
  };
  fs.writeFileSync(path.join(uploads, "flow-evidence.json"), JSON.stringify(summary, null, 2));
  for (const file of [reviewShot, reportShot, zeroShot, path.join(uploads, "flow-evidence.json")]) fs.chmodSync(file, 0o644);
  console.log(`PASS lab flow e2e: real Pi rework+check passed, help/token-limit/all-failed/interrupted recorded, phone review survived offline disconnect, re-judged, revealed and reported in isolation (${successBatch.attempts.length} success trials)`);
} finally {
  delete process.env.PI_MOBILE_LAB_MOCK;
  delete process.env.PI_MOBILE_LAB_DIR;
  await browser?.close();
  if (worker) { worker.kill("SIGKILL"); await sleep(150); }
  cleanupTrials();
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(tempWeb, { recursive: true, force: true });
}
process.exit(0);
