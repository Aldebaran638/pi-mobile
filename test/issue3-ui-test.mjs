// Issue #3 隔离真浏览器验收：320/390/768 × 深蓝/tno-1962/tno-neural-1962 × dark/light。
// 实点 Skill 表单（字段壳满宽、DocumentEditor 长文全屏/预览/源码）、DocumentViewer、批量提问卡片
//（单列满宽、对称翻页图标在顶栏左右、触控 ≥40px、底栏三文字按钮不折行）并截图到 uploads/issue3-ui/。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { SessionManager } from "@earendil-works/pi-coding-agent";

const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-issue3-ui-"));
const shots = path.resolve(workspace, "..", "uploads", "issue3-ui");
fs.rmSync(shots, { recursive: true, force: true });
fs.mkdirSync(shots, { recursive: true });
const home = path.join(root, "home");
const agent = path.join(root, "agent");
const cwd = path.join(root, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });

const longToken = `https://example.org/${"very-long-unbroken-token-".repeat(18)}end`;
const longBody = `# 长文档标题\n\n${"这是一段用来检查长文档在手机宽度下换行与编辑体验的正文句子，不能横向溢出。".repeat(10)}\n\n${longToken}\n\n- 第一步：检查字段壳\n- 第二步：检查全屏编辑\n\n**重点** 内容需要可读。`;
fs.mkdirSync(path.join(agent, "skills", "editor-demo"), { recursive: true });
fs.writeFileSync(path.join(agent, "skills", "editor-demo", "SKILL.md"),
  `---\nname: editor-demo\ndescription: 用来检查 Skill 表单与长文档查看编辑的示例\n---\n\n${longBody}\n`);

// Fake provider: one batch question.ask tool call, answers-received after tool result.
const providerCalls = [];
const provider = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += String(chunk);
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) { res.writeHead(404).end(); return; }
  const body = JSON.parse(raw);
  providerCalls.push(body);
  const base = { id: "fixture", object: "chat.completion.chunk", created: 1700000000, model: "fixture-model" };
  const write = (delta, finish = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const last = body.messages.at(-1);
  if (last?.role === "tool") {
    write({ role: "assistant", content: "answers-received" });
    write({}, "stop");
    res.end("data: [DONE]\n\n");
    return;
  }
  write({ role: "assistant", tool_calls: [{ index: 0, id: "call_batch", type: "function", function: { name: "tool_use", arguments: JSON.stringify({
    action: "question.ask",
    input: { questions: [
      { question: "Q1 选择哪个方案？", options: [{ label: "ALPHA" }, { label: "BRAVO" }] },
      { question: "Q2 还需要补充什么？请把每一个取舍、风险、替代方案和后续验证步骤都写清楚，方便我在手机上逐条核对，不要只给结论。", options: [{ label: "CHARLIE" }, { label: "DELTA" }] },
    ] },
  }) } }] });
  write({}, "tool_calls");
  res.end("data: [DONE]\n\n");
});
await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
const providerPort = provider.address().port;
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
  baseUrl: `http://127.0.0.1:${providerPort}/v1`, api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
const manager = SessionManager.create(cwd, path.join(agent, "sessions"));
manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
const sessionFile = manager.getSessionFile();

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
  env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend/dist"), PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", (chunk) => { log += chunk; });
worker.stderr.on("data", (chunk) => { log += chunk; });

const combos = [];
for (const width of [320, 390, 768]) {
  for (const plugin of ["deep-blue", "tno-1962", "tno-neural-1962"]) {
    for (const mode of ["dark", "light"]) combos.push({ width, height: width === 768 ? 1024 : width === 390 ? 820 : 720, plugin, mode });
  }
}

let browser;
const evidence = { at: new Date().toISOString(), combos: [] };
try {
  for (let i = 0; i < 150 && !log.includes("local:"); i++) await sleep(200);
  assert.ok(log.includes("local:"), `worker 没起来: ${log.slice(-400)}`);
  const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
  const origin = `http://127.0.0.1:${port}`;
  browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });

  for (const combo of combos) {
    const tag = `${combo.width}-${combo.plugin}-${combo.mode}`;
    const context = await browser.newContext({ viewport: { width: combo.width, height: combo.height } });
    await context.addInitScript(({ mode, plugin }) => {
      try { localStorage.setItem("pi-theme", mode); localStorage.setItem("pi-theme-plugin", plugin); } catch {}
    }, combo);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(`${tag} pageerror: ${String(error).slice(0, 160)}`));
    page.on("console", (message) => { if (message.type() === "error") errors.push(`${tag} console: ${message.text().slice(0, 160)}`); });
    const themeReady = () => page.waitForFunction(({ plugin, mode }) => document.documentElement.dataset.themePlugin === plugin && document.documentElement.dataset.theme === mode, combo, { timeout: 8000 });

    // ---- Skill 管理中心：字段壳 + DocumentEditor 长文 + DocumentViewer ----
    await page.goto(`${origin}/?token=${encodeURIComponent(token)}#/skills`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".skill-list > li", { timeout: 20000 });
    await themeReady();
    await page.getByRole("button", { name: "新建 Skill" }).click();
    await page.waitForSelector(".skill-form .doc-editor", { timeout: 8000 });
    await page.waitForTimeout(120);
    const form = await page.evaluate(() => {
      const formEl = document.querySelector(".skill-form");
      const fr = formEl.getBoundingClientRect();
      const fields = [...formEl.querySelectorAll(".form-field")].map((field) => {
        const label = field.querySelector(".form-field-label")?.getBoundingClientRect();
        const control = field.querySelector("input")?.getBoundingClientRect();
        return { label: field.querySelector(".form-field-label")?.textContent ?? "", labelBottom: label?.bottom ?? 0, controlTop: control?.top ?? 0, controlWidth: control?.width ?? 0 };
      });
      const editor = formEl.querySelector(".doc-editor");
      const area = editor.querySelector("textarea");
      const er = editor.getBoundingClientRect(), ar = area.getBoundingClientRect();
      return {
        formWidth: +fr.width.toFixed(1), fields, editorWidth: +er.width.toFixed(1), textareaWidth: +ar.width.toFixed(1),
        textareaClass: area.className,
        previewButton: !!editor.querySelector('button[aria-pressed="false"]'),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        formOverflow: formEl.scrollWidth > formEl.clientWidth + 1,
      };
    });
    assert.equal(form.overflowX, false, `${tag}: Skill 表单页面横向溢出`);
    assert.equal(form.formOverflow, false, `${tag}: Skill 表单内横向溢出`);
    assert.equal(form.fields.length, 2, `${tag}: 字段壳数量不对 ${JSON.stringify(form.fields)}`);
    for (const field of form.fields) {
      assert.ok(field.labelBottom <= field.controlTop + 1, `${tag}: ${field.label} 标签不在控件上方 ${JSON.stringify(field)}`);
      assert.ok(field.controlWidth >= form.formWidth - 34, `${tag}: ${field.label} 控件未满宽 ${field.controlWidth}/${form.formWidth}`);
    }
    assert.ok(form.editorWidth >= form.formWidth - 34, `${tag}: 编辑器未满宽 ${form.editorWidth}/${form.formWidth}`);
    assert.ok(form.textareaWidth >= form.editorWidth - 28, `${tag}: 编辑输入框未满宽 ${form.textareaWidth}/${form.editorWidth}`);
    assert.match(form.textareaClass, /text-area/, `${tag}: 正文不是底座 TextArea`);
    await page.screenshot({ path: path.join(shots, `skills-${tag}.png`) });
    await page.locator(".skill-form .doc-editor .doc-actions button").filter({ hasText: "取消" }).click();
    await page.waitForSelector(".skill-form", { state: "detached", timeout: 5000 });

    // Edit existing long skill body -> preview + fullscreen editor.
    const row = page.locator(".skill-list > li", { hasText: "editor-demo" }).first();
    await row.getByRole("button", { name: "编辑" }).click();
    await page.waitForSelector(".skill-form .doc-editor", { timeout: 8000 });
    await page.waitForFunction((token) => document.querySelector(".skill-form .doc-editor textarea")?.value?.includes(token), longToken, { timeout: 5000 });
    await page.locator(".skill-form .doc-editor").getByRole("button", { name: "预览" }).click();
    await page.waitForSelector(".skill-form .doc-editor-preview h1");
    const preview = await page.evaluate(() => {
      const editor = document.querySelector(".skill-form .doc-editor");
      const body = editor.querySelector(".doc-editor-preview");
      return {
        heading: body.querySelector("h1")?.textContent ?? "",
        wrapOk: body.scrollWidth <= body.clientWidth + 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
        width: body.getBoundingClientRect().width,
      };
    });
    assert.equal(preview.heading, "长文档标题", `${tag}: Markdown 预览未渲染`);
    assert.equal(preview.wrapOk, true, `${tag}: 长文预览横向溢出`);
    await page.locator(".skill-form .doc-editor").getByRole("button", { name: "编辑" }).click();
    await page.locator(".skill-form .doc-editor").getByRole("button", { name: "全屏" }).click();
    await page.waitForSelector(".overlay .term-panel.doc-editor-modal", { timeout: 5000 });
    await page.waitForTimeout(320);
    const fullscreen = await page.evaluate(() => {
      const overlay = document.querySelector(".overlay");
      const modal = overlay.querySelector(".term-panel.doc-editor-modal");
      const area = modal.querySelector("textarea");
      const actions = modal.querySelector(".doc-actions");
      const box = modal.getBoundingClientRect(), areaBox = area.getBoundingClientRect(), actionBox = actions.getBoundingClientRect();
      return {
        modalWidth: box.width, modalBottom: box.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight,
        areaWidth: areaBox.width, areaHeight: areaBox.height, actionsBottom: actionBox.bottom,
        actionsVisible: actionBox.top >= 0 && actionBox.bottom <= innerHeight + 1,
        overlayOverflow: overlay.scrollWidth > overlay.clientWidth + 1,
        textareaClass: area.className,
      };
    });
    assert.ok(fullscreen.modalWidth <= fullscreen.viewportWidth + 1, `${tag}: 全屏编辑窗口超出视口 ${JSON.stringify(fullscreen)}`);
    assert.ok(fullscreen.modalBottom <= fullscreen.viewportHeight + 1, `${tag}: 全屏编辑窗口超出底部 ${JSON.stringify(fullscreen)}`);
    assert.ok(fullscreen.areaWidth >= fullscreen.modalWidth - 32, `${tag}: 全屏编辑输入框未满宽 ${fullscreen.areaWidth}/${fullscreen.modalWidth}`);
    assert.equal(fullscreen.actionsVisible, true, `${tag}: 全屏底部取消/保存不可见 ${JSON.stringify(fullscreen)}`);
    assert.equal(fullscreen.overlayOverflow, false, `${tag}: 全屏编辑横向溢出`);
    assert.match(fullscreen.textareaClass, /text-area/, `${tag}: 全屏编辑不是底座 TextArea`);
    await page.screenshot({ path: path.join(shots, `editor-${tag}.png`) });
    await page.getByRole("button", { name: "退出全屏编辑" }).click();
    await page.waitForSelector(".overlay", { state: "detached", timeout: 5000 });
    await page.locator(".skill-form .doc-editor .doc-actions button").filter({ hasText: "取消" }).click();
    await page.waitForSelector(".skill-form", { state: "detached", timeout: 5000 });

    // Read body uses DocumentViewer; source wraps long token; fullscreen reading opens via base ModalSheet.
    await page.locator(".skill-list > li", { hasText: "editor-demo" }).first().getByRole("button", { name: "读正文" }).click();
    await page.waitForSelector(".skill-form .doc-viewer", { timeout: 8000 });
    await page.locator(".skill-form .doc-viewer").getByRole("button", { name: "源码" }).click();
    await page.waitForSelector(".skill-form .doc-viewer-source");
    const source = await page.evaluate(() => {
      const pre = document.querySelector(".skill-form .doc-viewer-source");
      const viewer = document.querySelector(".skill-form .doc-viewer");
      return { wrap: pre.scrollWidth <= pre.clientWidth + 1, width: pre.getBoundingClientRect().width, viewerWidth: viewer.getBoundingClientRect().width, hasToken: (pre.textContent ?? "").includes("very-long-unbroken-token") };
    });
    assert.equal(source.hasToken, true, `${tag}: 源码没显示正文`);
    assert.equal(source.wrap, true, `${tag}: 源码长串未换行（横向撑破）`);
    assert.ok(source.width >= source.viewerWidth - 20, `${tag}: 源码区未占满查看器`);
    await page.locator(".skill-form .doc-viewer").getByRole("button", { name: "全屏" }).click();
    await page.waitForSelector(".overlay .term-panel.doc-modal", { timeout: 5000 });
    await page.getByRole("button", { name: "关闭全屏阅读" }).click();
    await page.waitForSelector(".overlay", { state: "detached", timeout: 5000 });

    // ---- 批量提问卡片 ----
    await page.goto(`${origin}/?token=${encodeURIComponent(token)}#/chat?cwd=${encodeURIComponent(cwd)}&session=${encodeURIComponent(sessionFile)}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#chat-input", { timeout: 15000 });
    await themeReady();
    await page.fill("#chat-input", "batch");
    await page.click("#btn-send");
    await page.waitForSelector(".dialog-card .batch-top", { timeout: 15000 });
    await page.waitForTimeout(120);
    const batch = await page.evaluate(() => {
      const card = document.querySelector(".dialog-card");
      const form = card.querySelector("form");
      const fr = form.getBoundingClientRect();
      const opts = [...form.querySelectorAll(".dialog-opt")];
      const input = form.querySelector('textarea[aria-label="补充回答"]');
      const header = form.querySelector(".modal-header");
      const cardBox = card.getBoundingClientRect();
      const headerBox = header.getBoundingClientRect();
      const inputBox = input.getBoundingClientRect();
      const actionsBox = form.querySelector(".page-actions").getBoundingClientRect();
      const prev = form.querySelector('.batch-top button[aria-label="上一题"]');
      const next = form.querySelector('.batch-top button[aria-label="下一题"]');
      const dots = form.querySelector(".batch-dots");
      const actions = [...form.querySelectorAll(".page-actions button")];
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const lines = (button) => { const range = document.createRange(); range.selectNodeContents(button); return range.getClientRects().length; };
      const optBoxes = opts.map(box);
      return {
        display: getComputedStyle(form).display,
        formWidth: +fr.width.toFixed(1),
        optionWidths: optBoxes.map((item) => +item.width.toFixed(1)),
        optionGaps: optBoxes.slice(1).map((item, i) => +(item.top - optBoxes[i].bottom).toFixed(1)),
        inputWidth: +input.getBoundingClientRect().width.toFixed(1),
        inputTop: +input.getBoundingClientRect().top.toFixed(1),
        lastOptionBottom: +optBoxes.at(-1).bottom.toFixed(1),
        placeholder: input.placeholder,
        inputClass: input.className, inputTag: input.tagName,
        inputHeight: +inputBox.height.toFixed(1),
        cardLeft: +cardBox.left.toFixed(1), cardRight: +cardBox.right.toFixed(1),
        cardTop: +cardBox.top.toFixed(1), cardBottom: +cardBox.bottom.toFixed(1),
        headerHeight: +headerBox.height.toFixed(1), actionsBottom: +actionsBox.bottom.toFixed(1),
        prev: box(prev), next: box(next), dots: box(dots),
        prevDisabled: prev.disabled, nextDisabled: next.disabled,
        prevSvg: !!prev.querySelector("svg"), nextSvg: !!next.querySelector("svg"),
        actions: actions.map((button) => ({ text: button.textContent?.trim() ?? "", lines: lines(button), ...box(button) })),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        cardOverflow: card.scrollWidth > card.clientWidth + 1,
      };
    });
    assert.equal(batch.display, "grid", `${tag}: 批量提问表单未用 grid`);
    assert.equal(batch.overflowX, false, `${tag}: 批量提问页面横向溢出`);
    assert.equal(batch.cardOverflow, false, `${tag}: 批量提问卡片横向溢出`);
    assert.ok(batch.optionWidths.every((width) => Math.abs(width - batch.inputWidth) <= 1.5), `${tag}: 选项与输入框宽度不一致 ${JSON.stringify(batch.optionWidths)} vs ${batch.inputWidth}`);
    assert.ok(batch.optionWidths.every((width) => width >= batch.formWidth - 2), `${tag}: 选项未满宽 ${JSON.stringify(batch.optionWidths)}/${batch.formWidth}`);
    assert.ok(batch.inputWidth >= batch.formWidth - 2, `${tag}: 自由输入未满宽 ${batch.inputWidth}/${batch.formWidth}`);
    assert.equal(batch.optionGaps.every((gap) => Math.abs(gap - 8) <= 1.5), true, `${tag}: 选项间距不一致 ${JSON.stringify(batch.optionGaps)}`);
    assert.ok(Math.abs((batch.inputTop - batch.lastOptionBottom) - 8) <= 1.5, `${tag}: 输入框与选项间距不一致`);
    assert.equal(batch.placeholder, "或输入补充说明…", `${tag}: 自由输入缺少提示文案`);
    assert.equal(batch.inputTag, "TEXTAREA", `${tag}: 补充说明不是多行输入`);
    assert.match(batch.inputClass, /text-area/, `${tag}: 补充说明不是底座 TextArea`);
    assert.match(batch.inputClass, /batch-answer/, `${tag}: 补充说明缺少自适应高度样式`);
    assert.ok(batch.prevSvg && batch.nextSvg, `${tag}: 翻页缺少图标`);
    assert.ok(batch.prev.height >= 39.5 && batch.prev.width >= 39.5 && batch.next.height >= 39.5 && batch.next.width >= 39.5, `${tag}: 翻页触控不足 ${JSON.stringify({ prev: batch.prev, next: batch.next })}`);
    assert.ok(batch.prev.right <= batch.dots.left + 1, `${tag}: 上一题不在题号栏左侧`);
    assert.ok(batch.next.left >= batch.dots.right - 1, `${tag}: 下一题不在题号栏右侧`);
    assert.equal(batch.prevDisabled, true, `${tag}: 第一题上一题应禁用`);
    assert.equal(batch.nextDisabled, false, `${tag}: 第一题下一题应可点`);
    assert.deepEqual(batch.actions.map((item) => item.text), ["跳过这题", "全部跳过", "提交全部"], `${tag}: 底栏不是三个文字按钮`);
    for (const action of batch.actions) {
      assert.equal(action.lines, 1, `${tag}: 底栏按钮折行 ${JSON.stringify(action)}`);
      assert.ok(action.height >= 39.5, `${tag}: 底栏按钮触控不足 ${JSON.stringify(action)}`);
      assert.ok(action.left >= batch.cardLeft - 1 && action.right <= batch.cardRight + 1, `${tag}: 底栏按钮被裁 ${JSON.stringify({ action, cardLeft: batch.cardLeft, cardRight: batch.cardRight, formWidth: batch.formWidth })}`);
    }
    // 补充说明随内容增高，清空后收回；底栏与输入区随卡片底边固定。
    const answerField = page.locator('textarea[aria-label="补充回答"]');
    const initialHeight = await answerField.evaluate((element) => element.getBoundingClientRect().height);
    await answerField.fill("第一行\n第二行\n第三行\n第四行\n第五行");
    await page.waitForTimeout(80);
    const grownHeight = await answerField.evaluate((element) => element.getBoundingClientRect().height);
    assert.ok(grownHeight > initialHeight + 30, `${tag}: 补充说明未随输入增高 ${initialHeight} -> ${grownHeight}`);
    await answerField.fill("");
    await page.waitForTimeout(80);
    const shrunkHeight = await answerField.evaluate((element) => element.getBoundingClientRect().height);
    assert.ok(Math.abs(shrunkHeight - initialHeight) <= 3, `${tag}: 清空后未收回 ${initialHeight} -> ${shrunkHeight}`);
    await page.screenshot({ path: path.join(shots, `batch-${tag}.png`) });

    // Paging at top: 长题面把卡片顶部顶高，底栏/输入框/卡片底边保持不动。
    const beforePage = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      return {
        actionsBottom: box(".dialog-card > form .page-actions").bottom,
        inputBottom: box('textarea[aria-label="补充回答"]').bottom,
        cardTop: box(".dialog-card").top,
        cardBottom: box(".dialog-card").bottom,
        headerHeight: box(".dialog-card .modal-header").height,
      };
    });
    await page.click('.batch-top button[aria-label="下一题"]');
    await page.waitForFunction(() => document.querySelector(".dialog-card .modal-header strong")?.textContent?.includes("Q2"), undefined, { timeout: 5000 });
    await page.waitForTimeout(80);
    const afterPage = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      return {
        actionsBottom: box(".dialog-card > form .page-actions").bottom,
        inputBottom: box('textarea[aria-label="补充回答"]').bottom,
        cardTop: box(".dialog-card").top,
        cardBottom: box(".dialog-card").bottom,
        headerHeight: box(".dialog-card .modal-header").height,
      };
    });
    assert.ok(Math.abs(afterPage.actionsBottom - beforePage.actionsBottom) <= 1, `${tag}: 换题后底栏跳动 ${JSON.stringify({ beforePage, afterPage })}`);
    assert.ok(Math.abs(afterPage.inputBottom - beforePage.inputBottom) <= 1, `${tag}: 换题后输入框跳动 ${JSON.stringify({ beforePage, afterPage })}`);
    assert.ok(Math.abs(afterPage.cardBottom - beforePage.cardBottom) <= 1, `${tag}: 卡片底边未固定 ${JSON.stringify({ beforePage, afterPage })}`);
    assert.ok(afterPage.cardTop < beforePage.cardTop - 4, `${tag}: 长题面没有向上长 ${JSON.stringify({ beforePage, afterPage })}`);
    assert.ok(afterPage.headerHeight > beforePage.headerHeight + 4, `${tag}: 长题面没有换行 ${JSON.stringify({ beforePage, afterPage })}`);
    await page.click('.batch-top button[aria-label="上一题"]');
    await page.waitForFunction(() => document.querySelector(".dialog-card .modal-header strong")?.textContent?.includes("Q1"), undefined, { timeout: 5000 });
    await page.locator(".dialog-opt").filter({ hasText: "ALPHA" }).click();
    await page.click('.batch-top button[aria-label="下一题"]');
    await page.waitForFunction(() => document.querySelector(".dialog-card .modal-header strong")?.textContent?.includes("Q2"), undefined, { timeout: 5000 });
    await page.locator(".dialog-opt").filter({ hasText: "CHARLIE" }).click();
    await page.getByRole("button", { name: "提交全部" }).click();
    await page.waitForSelector(".dialog-card", { state: "detached", timeout: 8000 });
    await page.waitForFunction(() => document.body.innerText.includes("answers-received"), undefined, { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(150);

    // 真实点击「全部跳过」：提交整批跳过，服务端接受并继续对话，不出现「对话框不存在或已超时」。
    if (combo.width === 390 && combo.plugin === "deep-blue" && combo.mode === "dark") {
      const callsBeforeSkip = providerCalls.length;
      await page.waitForFunction(() => document.querySelector("#btn-send")?.getAttribute("aria-label") === "发送", undefined, { timeout: 15000 });
      await page.fill("#chat-input", "batch-skip-all");
      await page.click("#btn-send");
      await page.waitForSelector(".dialog-card .batch-top", { timeout: 15000 });
      await page.getByRole("button", { name: "全部跳过" }).click();
      await page.waitForSelector(".dialog-card", { state: "detached", timeout: 8000 });
      for (let waited = 0; waited < 150 && providerCalls.length < callsBeforeSkip + 2; waited++) await sleep(100);
      assert.ok(providerCalls.length >= callsBeforeSkip + 2, `全部跳过后对话没有继续：${providerCalls.length - callsBeforeSkip} 次模型请求`);
      assert.equal(await page.evaluate(() => document.body.innerText.includes("对话框不存在或已超时")), false, "全部跳过仍报对话框不存在或已超时");
      evidence.skipAll = { width: combo.width, plugin: combo.plugin, mode: combo.mode, calls: providerCalls.length - callsBeforeSkip };
    }

    assert.deepEqual(errors, [], `${tag}: 控制台有错误 ${JSON.stringify(errors)}`);
    evidence.combos.push({ ...combo, skills: form, preview, fullscreen: { modalWidth: fullscreen.modalWidth, viewportWidth: fullscreen.viewportWidth, actionsBottom: fullscreen.actionsBottom }, viewer: source, batch: { formWidth: batch.formWidth, optionWidths: batch.optionWidths, inputWidth: batch.inputWidth, placeholder: batch.placeholder, prev: batch.prev, next: batch.next, actions: batch.actions.map((item) => item.text) } });
    await context.close();
  }
  evidence.ok = true;
  fs.writeFileSync(path.join(shots, "evidence.json"), JSON.stringify(evidence, null, 2));
  fs.chmodSync(path.join(shots, "evidence.json"), 0o644);
  console.log(`PASS issue3 UI: ${combos.length} combos (320/390/768 × deep-blue/tno-1962/tno-neural-1962 × dark/light), screenshots in ${shots}`);
} finally {
  try { await browser?.close(); } catch {}
  worker.kill("SIGKILL");
  provider.close();
  fs.rmSync(root, { recursive: true, force: true });
}
