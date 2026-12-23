import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
import { appResponse } from "../server/apps.mts";
import { extractTrialArtifacts } from "../server/lab-artifact.mts";
import { issueLabPreviewTicket, PreviewError, resolveLabPreview } from "../server/lab-preview.mts";
import { prepareStart, verifyStart } from "../server/lab-start.mts";
import { labSamples } from "../frontend/src/domain/labSamples.ts";

const repo = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(tmpdir(), "lab-preview-"));
const labRoot = path.join(root, "lab");
process.env.PI_MOBILE_LAB_DIR = labRoot;
const suffix = Math.random().toString(36).slice(2, 8);
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function makeTrial(id: string, startDirectory: string, mutate: (files: Map<string, Buffer>) => void, recordPatch: Record<string, unknown> = {}) {
  const start = verifyStart(startDirectory);
  const files = new Map<string, Buffer>();
  for (const row of start.files) files.set(row.path, fs.readFileSync(path.join(startDirectory, "workspace", row.path)));
  mutate(files);
  const trialDir = path.join(labRoot, "library", "trials", id);
  const frozenDir = path.join(trialDir, "frozen");
  fs.mkdirSync(frozenDir, { recursive: true });
  const manifestFiles = [];
  let total = 0;
  for (const [rel, data] of files) {
    const full = path.join(frozenDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
    manifestFiles.push({ path: rel, sha256: sha(data), size: data.length });
    total += data.length;
  }
  fs.writeFileSync(path.join(trialDir, "frozen.json"), JSON.stringify({ format: 1, trialId: id, at: new Date().toISOString(), digest: sha(JSON.stringify(manifestFiles)), totalBytes: total, files: manifestFiles }));
  fs.writeFileSync(path.join(labRoot, "library", "trials", `${id}.json`), JSON.stringify({ id, batchId: "preview-batch", sample: "bookmarks", status: "completed", env: { startDirectory }, ...recordPatch }));
}

const previewHtml = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="./style.css"></head><body>
<div id="status">ready</div><button id="inc">inc</button><span id="count">0</span>
<a id="toplink" href="https://example.com/top" target="_top">top</a>
<img id="extimg" src="https://example.com/x.png" alt="">
<script src="./app.js"></script></body></html>`;
const previewCss = "#status{color:rgb(1, 2, 3)}";
const previewJs = `document.getElementById('status').textContent='ran';
let count=0;document.getElementById('inc').addEventListener('click',()=>{count++;document.getElementById('count').textContent=String(count);});
window.__probe={storage:'?',parentBlocked:false,fetchBlocked:false};
try{void localStorage.length;window.__probe.storage='open';}catch{window.__probe.storage='blocked';}
try{void window.parent.document;window.__probe.parentBlocked=false;}catch{window.__probe.parentBlocked=true;}
fetch('/api/apps').then(()=>{window.__probe.fetchBlocked=false;}).catch(()=>{window.__probe.fetchBlocked=true;});
fetch('https://example.com/ext').catch(()=>{});
try{window.top.location='https://example.com/top';}catch{}
`;

try {
  const skill = path.join(root, "skill");
  fs.mkdirSync(path.join(skill, "references"), { recursive: true });
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(skill, "assets"), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: frontend\ndescription: 前端练习规范\n---\nUse tokens.\n");
  fs.writeFileSync(path.join(skill, "references/guide.md"), "guide\n");
  fs.writeFileSync(path.join(skill, "scripts/check.sh"), "echo ok\n");
  fs.writeFileSync(path.join(skill, "assets/sample.txt"), "asset\n");
  const rules = path.join(root, "rules.md");
  fs.writeFileSync(rules, "# 前端规则\n不要横向溢出。\n");
  const start = prepareStart({
    root, destination: path.join(root, "start"),
    baseDir: path.join(repo, "containers/lab/frontend-base"),
    question: { sample: "bookmarks", prompt: labSamples[0]!.prompt, generic: false },
    constraints: [{ name: "frontend-rules.md", file: rules }],
    skill: { name: "frontend", dir: skill },
    versions: { image: "pi-mobile-lab:1", pi: "1.7.0", mobile: "test", checks: "base-1",
      model: { provider: "qwen-lan", id: "Qwen3.8-27B", thinking: "low", params: {} }, tools: ["read", "write", "lab_build", "lab_check", "lab_screenshot", "lab_read_image"] },
  });

  const trialA = `pv-${suffix}-a`;
  makeTrial(trialA, start.directory, (files) => {
    files.set("dist/index.html", Buffer.from(previewHtml));
    files.set("dist/style.css", Buffer.from(previewCss));
    files.set("dist/app.js", Buffer.from(previewJs));
    files.set("dist/only-a.js", Buffer.from("window.__onlyA=true;\n"));
  });
  extractTrialArtifacts(labRoot, trialA, { startDirectory: start.directory });
  const trialB = `pv-${suffix}-b`;
  makeTrial(trialB, start.directory, (files) => files.set("dist/index.html", Buffer.from("<!doctype html><p>b</p>")));
  extractTrialArtifacts(labRoot, trialB, { startDirectory: start.directory });
  const trialNoDist = `pv-${suffix}-nodist`;
  makeTrial(trialNoDist, start.directory, () => { /* source only, no previewable package */ });
  extractTrialArtifacts(labRoot, trialNoDist, { startDirectory: start.directory });
  const trialFailed = `pv-${suffix}-failed`;
  makeTrial(trialFailed, start.directory, (files) => files.set("dist/index.html", Buffer.from("<!doctype html><p>failed program still previewable</p>")), { status: "failed", stopReason: "error" });
  extractTrialArtifacts(labRoot, trialFailed, { startDirectory: start.directory });
  // Real Vite builds emit module scripts + crossorigin links; inside the opaque-origin sandbox they need CORS.
  const moduleHtml = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" crossorigin href="./assets/main.css"></head><body><div id="app">loading</div><button id="go">go</button><script type="module" crossorigin src="./assets/main.js"></script></body></html>`;
  const moduleCss = "#app{color:rgb(4, 5, 6)}";
  const moduleJs = `document.getElementById('app').textContent='module-ran';document.getElementById('go').addEventListener('click',()=>{document.getElementById('app').textContent='module-clicked';});`;
  const trialModule = `pv-${suffix}-module`;
  makeTrial(trialModule, start.directory, (files) => {
    files.set("dist/index.html", Buffer.from(moduleHtml));
    files.set("dist/assets/main.css", Buffer.from(moduleCss));
    files.set("dist/assets/main.js", Buffer.from(moduleJs));
  });
  extractTrialArtifacts(labRoot, trialModule, { startDirectory: start.directory });

  // Ticket issuance is opaque and available for a failed program with a safe build, but not without artifacts.
  const issued = issueLabPreviewTicket(labRoot, trialA);
  assert.ok(issued.ticket.length >= 24);
  assert.equal(issued.ticket.includes(trialA), false, "ticket must not encode the trial id");
  assert.equal(issued.url, `/api/apps/lab/preview/${issued.ticket}/index.html`);
  const failedTicket = issueLabPreviewTicket(labRoot, trialFailed);
  assert.ok(failedTicket.ticket.length >= 24);
  const moduleIssued = issueLabPreviewTicket(labRoot, trialModule);
  assert.throws(() => issueLabPreviewTicket(labRoot, trialNoDist), (error: unknown) => error instanceof PreviewError && error.status === 409 && /无法预览/.test(error.message));
  const expired = issueLabPreviewTicket(labRoot, trialA, { ttlMs: 1 });
  assert.throws(() => resolveLabPreview(labRoot, expired.ticket, "index.html", { now: Date.now() + 10_000 }), (error: unknown) => error instanceof PreviewError && error.status === 404);

  let mode: "anonymous" | "authenticated" = "authenticated";
  const serverHits: string[] = [];
  const server = http.createServer(async (req, res) => {
    serverHits.push(req.url ?? "");
    if (req.url === "/parent.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><iframe id="pv" sandbox="allow-scripts" src="${issued.url}"></iframe>`);
      return;
    }
    if (req.url === "/module.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><iframe id="pv" sandbox="allow-scripts" src="${moduleIssued.url}"></iframe>`);
      return;
    }
    const result = await appResponse(req, new URL(req.url!, `http://${req.headers.host}`), mode, path.join(root, "no-grant"));
    const page = result as { code: number; body: unknown; type?: string; headers?: Record<string, string> };
    if (page.type) { res.writeHead(page.code, { "Content-Type": page.type, ...(page.headers ?? {}) }); res.end(page.body as string | Buffer); return; }
    res.writeHead(page.code, { "Content-Type": "application/json" }).end(JSON.stringify(page.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  let browser;
  try {
    // Issuance requires auth; the preview URL itself is a capability and needs no Bearer token.
    mode = "anonymous";
    const anonIssue = await fetch(`${origin}/api/apps/lab/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trialId: trialA }) });
    assert.equal(anonIssue.status, 401);
    mode = "authenticated";
    const issue = await fetch(`${origin}/api/apps/lab/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trialId: trialA }) });
    assert.equal(issue.status, 200);
    const ticketBody = (await issue.json()) as { ticket: string; url: string };
    assert.equal(ticketBody.ticket.includes(trialA), false);
    const noDistIssue = await fetch(`${origin}/api/apps/lab/preview-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trialId: trialNoDist }) });
    assert.equal(noDistIssue.status, 409);
    assert.match(((await noDistIssue.json()) as { error: string }).error, /无法预览/);

    mode = "anonymous";
    const pageResponse = await fetch(`${origin}${ticketBody.url}`);
    assert.equal(pageResponse.status, 200);
    const csp = pageResponse.headers.get("content-security-policy") ?? "";
    assert.match(csp, /^sandbox allow-scripts/);
    assert.ok(!csp.includes("allow-same-origin"));
    assert.ok(!csp.includes("allow-top-navigation"));
    assert.match(csp, /connect-src 'none'/);
    assert.match(csp, /form-action 'none'/);
    assert.match(csp, /base-uri 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.equal(await pageResponse.text(), previewHtml);
    const js = await fetch(`${origin}/api/apps/lab/preview/${ticketBody.ticket}/app.js`);
    assert.equal(js.status, 200);
    assert.equal(await js.text(), previewJs);
    const css = await fetch(`${origin}/api/apps/lab/preview/${ticketBody.ticket}/style.css`);
    assert.equal(css.status, 200);
    assert.equal(await css.text(), previewCss);
    const head = await fetch(`${origin}/api/apps/lab/preview/${ticketBody.ticket}/app.js`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(Buffer.byteLength(previewJs)));
    assert.equal((await fetch(`${origin}/api/apps/lab/preview/${ticketBody.ticket}/missing.js`)).status, 404);
    assert.ok([400, 404].includes((await fetch(`${origin}/api/apps/lab/preview/${ticketBody.ticket}/%2e%2e/%2e%2e/etc/passwd`)).status));
    assert.equal((await fetch(`${origin}/api/apps/lab/preview/not-a-ticket/index.html`)).status, 404);
    // Another trial's ticket cannot read this trial's file, even if the path exists in the archive.
    const ticketB = issueLabPreviewTicket(labRoot, trialB);
    assert.equal((await fetch(`${origin}/api/apps/lab/preview/${ticketB.ticket}/only-a.js`)).status, 404);

    // Real browser: runs in an opaque-origin sandbox, no same-origin, no external requests, no top navigation.
    serverHits.length = 0;
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? path.join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome"), args: ["--no-sandbox"] });
    const page = await browser.newPage();
    const requests: string[] = [];
    const failures = new Map<string, string>();
    page.on("request", (request) => requests.push(request.url()));
    page.on("requestfailed", (request) => failures.set(request.url(), request.failure()?.errorText ?? ""));
    await page.goto(`${origin}/parent.html`);
    await page.waitForTimeout(650);
    const frame = page.frames().find((candidate) => candidate.url().includes(`/api/apps/lab/preview/${issued.ticket}/`) || candidate.url().includes(`/api/apps/lab/preview/${ticketBody.ticket}/`));
    assert.ok(frame, "preview iframe must load");
    await frame.waitForSelector("#status");
    assert.equal(await frame.locator("#status").textContent(), "ran");
    assert.equal(await frame.evaluate(() => getComputedStyle(document.getElementById("status")!).color), "rgb(1, 2, 3)");
    await frame.click("#inc");
    await frame.click("#inc");
    assert.equal(await frame.locator("#count").textContent(), "2");
    const probe = await frame.evaluate(() => (window as unknown as { __probe: { storage: string; parentBlocked: boolean; fetchBlocked: boolean } }).__probe);
    assert.equal(probe.storage, "blocked", "sandbox has opaque origin, no storage/same-origin privileges");
    assert.equal(probe.parentBlocked, true, "frame cannot reach the parent document");
    assert.equal(probe.fetchBlocked, true, "management API fetch is blocked");
    const beforeTop = page.url();
    await frame.click("#toplink").catch(() => {});
    await page.waitForTimeout(300);
    assert.equal(page.url(), beforeTop, "top-level navigation must be blocked by the sandbox");
    for (const request of requests) {
      if (request.startsWith("https://example.com")) {
        assert.match(failures.get(request) ?? "", /csp|blocked|ERR_ABORTED/i, `external request was not blocked by CSP/sandbox: ${request}`);
      } else {
        const pathname = new URL(request).pathname;
        assert.ok(pathname === "/parent.html" || pathname.startsWith("/api/apps/lab/preview/"), `unexpected request: ${request}`);
      }
    }
    const leaked = serverHits.filter((hit) => hit.startsWith("/api/apps") && !hit.startsWith("/api/apps/lab/preview/") && !hit.startsWith("/api/apps/lab/preview-ticket"));
    assert.deepEqual(leaked, [], "preview must not reach management APIs");
    // Module scripts and crossorigin stylesheets of a real Vite build must load in the opaque sandbox.
    const moduleScript = await fetch(`${origin}/api/apps/lab/preview/${moduleIssued.ticket}/assets/main.js`);
    assert.equal(moduleScript.headers.get("access-control-allow-origin"), "*");
    const modulePage = await browser.newPage();
    await modulePage.goto(`${origin}/module.html`);
    await modulePage.waitForTimeout(800);
    const moduleFrame = modulePage.frames().find((candidate) => candidate.url().includes(`/api/apps/lab/preview/${moduleIssued.ticket}/`));
    assert.ok(moduleFrame, "module preview iframe must load");
    await moduleFrame.waitForFunction(() => document.getElementById("app")?.textContent === "module-ran", undefined, { timeout: 5000 });
    assert.equal(await moduleFrame.evaluate(() => getComputedStyle(document.getElementById("app")!).color), "rgb(4, 5, 6)");
    await moduleFrame.click("#go");
    assert.equal(await moduleFrame.locator("#app").textContent(), "module-clicked");
    await modulePage.close();
    await browser.close();
    browser = undefined;

    // Real Mobile server: ticket issuance needs the token, while the preview URL loads without it.
    const liveHome = path.join(root, "live-home");
    const liveAgent = path.join(root, "live-agent");
    fs.mkdirSync(liveAgent, { recursive: true });
    fs.writeFileSync(path.join(liveAgent, "models.json"), JSON.stringify({ providers: { stub: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }] } } }));
    fs.writeFileSync(path.join(liveAgent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
    const probePort = http.createServer();
    await new Promise<void>((resolve) => probePort.listen(0, "127.0.0.1", resolve));
    const liveAddress = probePort.address();
    assert.ok(liveAddress && typeof liveAddress !== "string");
    const livePort = liveAddress.port;
    await new Promise<void>((resolve) => probePort.close(() => resolve()));
    const child = spawn(process.execPath, ["--import", path.resolve(repo, "../packages/coding-agent/src/experimental/source-resolver.ts"), path.join(repo, "server/server.mts")], {
      env: { HOME: liveHome, PATH: process.env.PATH, PI_CODING_AGENT_DIR: liveAgent, PI_MOBILE_PORT: String(livePort), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(repo, "frontend/dist"), PI_MOBILE_LAB_DIR: labRoot },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let liveLog = "";
    child.stdout.on("data", (chunk) => { liveLog += chunk; });
    child.stderr.on("data", (chunk) => { liveLog += chunk; });
    try {
      let token = "";
      for (let i = 0; i < 80 && !token; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        try { token = fs.readFileSync(path.join(liveHome, ".pi-mobile/token"), "utf8").trim(); } catch { /* not written yet */ }
      }
      assert.ok(token, `live server did not start: ${liveLog.slice(-300)}`);
      const liveOrigin = `http://127.0.0.1:${livePort}`;
      const ticketResponse = await fetch(`${liveOrigin}/api/apps/lab/preview-ticket`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ trialId: trialA }) });
      assert.equal(ticketResponse.status, 200);
      const liveTicket = (await ticketResponse.json()) as { url: string };
      const noToken = await fetch(`${liveOrigin}${liveTicket.url}`);
      assert.equal(noToken.status, 200);
      assert.equal(await noToken.text(), previewHtml);
      assert.match(noToken.headers.get("content-security-policy") ?? "", /^sandbox allow-scripts/);
    } finally {
      child.kill("SIGKILL");
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    console.log("PASS lab preview: opaque ticket, auth issuance (also via live server), CSP sandbox opaque-origin interaction, own-artifact-only access, external/API/top-nav blocked, failed program previewable, missing artifacts rejected");
  } finally {
    await browser?.close();
    server.close();
  }
} finally {
  delete process.env.PI_MOBILE_LAB_DIR;
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(0);
