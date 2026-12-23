// 任务清单与执行计划的隔离真浏览器验收：320/390/768 × 默认深浅 + TNO 1962 两套主题。
// 量标题满宽、无竖条、无横向溢出、触控 ≥40px，检查展开/收起、行菜单进退场与差异提示，截图留 uploads/task-cards/。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import WebSocket from "../node_modules/ws/index.js";

const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-task-cards-"));
const shots = path.resolve(workspace, "..", "uploads", "task-cards");
fs.rmSync(shots, { recursive: true, force: true });
fs.mkdirSync(shots, { recursive: true });

const LONG_TITLE = "这是一条很长的测试需求标题，用来确认手机三档宽度下标题会占满整行换行而不会被挤成竖条或横向溢出，同时元信息与操作始终留在第一行";
const longPlanTitle = "很长很长的执行计划标题：把任务清单与执行计划改用通用卡片与语义分区，长标题不再被挤成竖条";

function projectItems(title) {
  return [
    { id: "T01", group: "T · 测试", text: title, status: "active",
      outcome: "点开这条需求就能看到预期结果与步骤，长标题换行而不撑破面板。验收列表有勾选，结果与下一步也在这里。",
      result: "已核对卡片布局", next: "再做三档真浏览器验收",
      acceptance: ["标题占满整行且不横向溢出", "行菜单与展开按钮都能点到"] },
    { id: "T02", group: "T · 测试", text: "第一步：读取现有令牌", status: "done", parent: "T01", result: "已核对" },
    { id: "T03", group: "T · 测试", text: "第二步：重构任务清单", status: "active", parent: "T01" },
    { id: "T04", group: "T · 测试", text: "已完成项：验收与证据", status: "done", acceptance: ["已完成不叠划线"],
      checks: [{ passed: true, result: "核对通过", proof: "uploads/issue4-gate.md" }] },
    { id: "T05", group: "T · 测试", text: "依赖展示：等第一步完成", status: "pending", depends: ["T01"] },
  ];
}

function baseEnv(home, agent, port) {
  return { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend/dist"), PI_MOBILE_WORKSPACE: workspace };
}

async function startServer(label, seed) {
  const dir = path.join(root, label);
  const home = path.join(dir, "home"), agent = path.join(dir, "agent"), cwd = path.join(dir, "work");
  for (const item of [home, agent, cwd]) fs.mkdirSync(item, { recursive: true });
  fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }] } } }));
  fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));
  const manager = SessionManager.create(cwd, path.join(agent, "sessions"));
  manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
  seed(manager);
  const sessionFile = manager.getSessionFile();
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], { env: baseEnv(home, agent, port) });
  let log = "";
  worker.stdout.on("data", (chunk) => { log += chunk; });
  worker.stderr.on("data", (chunk) => { log += chunk; });
  for (let i = 0; i < 150 && !log.includes("local:"); i++) await sleep(200);
  assert.ok(log.includes("local:"), `${label} worker 没起来: ${log.slice(-400)}`);
  const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
  const inbox = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
  ws.on("message", (raw) => inbox.push(JSON.parse(String(raw))));
  await once(ws, "open");
  ws.send(JSON.stringify({ type: "open", cwd, sessionFile }));
  const take = async (type, match = () => true) => {
    for (let i = 0; i < 300; i++) {
      const index = inbox.findIndex((message) => message.type === type && match(message));
      if (index >= 0) return inbox.splice(index, 1)[0];
      await sleep(50);
    }
    throw new Error(`${label}: no ${type}: ${JSON.stringify(inbox).slice(0, 400)}`);
  };
  await take("hello");
  return { label, port, token, cwd, sessionFile, home, agent, log: () => log, ws, inbox, take, stop: () => { try { ws.close(); } catch {} worker.kill("SIGKILL"); } };
}

// Two applications of the same project entry: replay yields history for T01 (rename), so the change log renders.
const panelServer = await startServer("panel", (manager) => {
  manager.appendCustomEntry("mobile-requirements", { treeVersion: 2, unified: true, items: projectItems("测试需求原标题：手机端长标题换行"), removed: [], review: [] });
  manager.appendCustomEntry("mobile-requirements", { treeVersion: 2, unified: true, items: projectItems(LONG_TITLE), removed: [], review: [] });
});
const planServer = await startServer("plan", (manager) => {
  const first = manager.appendCustomEntry("mobile-plan-draft", { revision: "empty", previous: null, requirements: [
    { key: "first", goal: "执行计划初稿：任务清单改用卡片与分区", outcome: "初稿文案：点开执行计划能看到需求与验收，段落与分区清楚。", steps: ["读取现有令牌", "重构计划视图"], acceptance: ["步骤可见", "验收可见"] },
    { key: "second", goal: "第二个需求：补浏览器验收", outcome: "第二个预期结果写清可核对行为，三档宽度都不溢出。", steps: ["跑三档宽度"], acceptance: ["无横向溢出"], depends: ["first"] },
  ] });
  manager.appendCustomEntry("mobile-plan-draft", { revision: "empty", previous: first, requirements: [
    { key: "first", goal: longPlanTitle, outcome: "点开执行计划就能一次看到需求与验收，长标题占满整行不溢出，步骤与验收分区清楚。", steps: ["读取现有令牌与门禁", "重构执行计划视图", "补组件与浏览器验收"], acceptance: ["卡片元信息独占第一行", "标题占满整行不横向溢出", "行菜单与差异默认折叠"] },
    { key: "second", goal: "第二个需求：补浏览器验收", outcome: "第二个预期结果写清可核对行为，三档宽度都不溢出。", steps: ["跑三档宽度", "核对多主题"], acceptance: ["无横向溢出"], depends: ["first"] },
  ] });
});

const combos = [];
for (const width of [320, 390, 768]) {
  for (const plugin of ["deep-blue", "tno-1962", "tno-neural-1962"]) {
    for (const mode of ["dark", "light"]) combos.push({ width, height: width === 768 ? 1024 : width === 390 ? 820 : 680, plugin, mode });
  }
}

let browser;
const evidence = { at: new Date().toISOString(), combos: [] };
try {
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
    const themeReady = async () => {
      await page.waitForFunction(({ plugin, mode }) => document.documentElement.dataset.themePlugin === plugin && document.documentElement.dataset.theme === mode, combo, { timeout: 8000 });
    };

    // ---- task panel ----
    await page.goto(`http://127.0.0.1:${panelServer.port}/?token=${encodeURIComponent(panelServer.token)}#/chat?cwd=${encodeURIComponent(panelServer.cwd)}&session=${encodeURIComponent(panelServer.sessionFile)}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#chat-menu", { timeout: 15000 });
    await themeReady();
    await page.click("#chat-menu");
    await page.getByRole("button", { name: "任务清单" }).click();
    await page.waitForSelector(".task-panel", { timeout: 8000 });
    await page.waitForTimeout(120);
    const panel = await page.evaluate((longTitle) => {
      const rootRow = document.querySelector(".task-view-list .expand-card");
      const rows = [...document.querySelectorAll(".task-view-list .expand-card")];
      const panelBox = document.querySelector(".task-panel");
      const meta = rootRow.querySelector(".expand-card-meta");
      const title = rootRow.querySelector(".expand-card-toggle");
      const titleText = rootRow.querySelector(".expand-card-title");
      const rr = rootRow.getBoundingClientRect(), mr = meta.getBoundingClientRect(), tr = title.getBoundingClientRect(), txt = titleText.getBoundingClientRect();
      const metaButtons = [...meta.querySelectorAll("button")];
      const touch = metaButtons.map((button) => { const box = button.getBoundingClientRect(); return { name: button.getAttribute("aria-label") ?? button.textContent.trim().slice(0, 12), w: +box.width.toFixed(1), h: +box.height.toFixed(1) }; });
      const status = rootRow.querySelector(".expand-card-status");
      const statusBox = status?.getBoundingClientRect();
      return {
        theme: { plugin: document.documentElement.dataset.themePlugin, mode: document.documentElement.dataset.theme },
        rows: rows.length,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        panelOverflow: panelBox.scrollWidth > panelBox.clientWidth + 1,
        rowOverflow: rows.some((row) => row.scrollWidth > row.clientWidth + 1),
        metaHasTitle: meta.textContent.includes(longTitle.slice(0, 12)),
        metaHasId: meta.textContent.includes("T01"),
        metaBottomAboveTitle: mr.bottom <= tr.top + 1,
        metaHeight: +mr.height.toFixed(1),
        rowWidth: +rr.width.toFixed(1),
        titleWidth: +tr.width.toFixed(1),
        titleHeight: +tr.height.toFixed(1),
        textWidth: +txt.width.toFixed(1),
        titleNotClipped: titleText.scrollWidth <= titleText.clientWidth + 1 && titleText.scrollHeight <= titleText.clientHeight + 1,
        touch,
        status: statusBox ? { name: status.getAttribute("aria-label"), w: +statusBox.width.toFixed(1), h: +statusBox.height.toFixed(1) } : null,
        badges: [...rootRow.querySelectorAll(".expand-card-badge")].map((badge) => badge.getAttribute("aria-label")),
        badgeCount: rootRow.querySelectorAll(".expand-card-badge").length,
        caretTransition: getComputedStyle(rootRow.querySelector(".expand-card-caret .ic")).transitionDuration,
      };
    }, LONG_TITLE);
    assert.equal(panel.theme.plugin, combo.plugin, `${tag}: 主题插件没生效`);
    assert.equal(panel.theme.mode, combo.mode, `${tag}: 明暗模式没生效`);
    assert.equal(panel.overflowX, false, `${tag}: 页面横向溢出`);
    assert.equal(panel.panelOverflow, false, `${tag}: 面板横向溢出`);
    assert.equal(panel.rowOverflow, false, `${tag}: 任务行横向溢出`);
    assert.equal(panel.metaHasTitle, false, `${tag}: 元信息行混入标题`);
    assert.equal(panel.metaHasId, true, `${tag}: 元信息行缺编号`);
    assert.equal(panel.metaBottomAboveTitle, true, `${tag}: 标题没有另起一行`);
    assert.ok(panel.titleWidth >= panel.rowWidth - 24, `${tag}: 标题未占满整行 ${panel.titleWidth}/${panel.rowWidth}`);
    assert.ok(panel.titleWidth >= 200, `${tag}: 标题被挤窄 ${panel.titleWidth}`);
    assert.ok(panel.titleHeight >= 40, `${tag}: 长标题未换行 ${panel.titleHeight}`);
    assert.equal(panel.titleNotClipped, true, `${tag}: 标题被裁`);
    assert.ok(panel.badges.length >= 2, `${tag}: 计数徽章缺失 ${JSON.stringify(panel.badges)}`);
    for (const item of panel.touch) assert.ok(item.w >= 39.5 && item.h >= 39.5, `${tag}: 触控目标不足 ${JSON.stringify(item)}`);
    assert.ok(panel.status && panel.status.w >= 39.5 && panel.status.h >= 39.5, `${tag}: 状态胶囊触控不足 ${JSON.stringify(panel.status)}`);
    assert.notEqual(panel.caretTransition, "0s", `${tag}: 展开箭头没有过渡`);

    // Expand and check semantic sections + change log.
    await page.locator(".task-view-list .expand-card .expand-card-toggle").first().click();
    await page.waitForTimeout(360);
    const expanded = await page.evaluate(() => {
      const wrap = document.querySelector(".task-view-list .expand-card .collapse-wrap");
      const row = document.querySelector(".task-view-list .expand-card");
      return {
        open: wrap?.classList.contains("open") ?? false,
        transition: getComputedStyle(wrap).transitionDuration,
        sections: [".section-overview", ".section-steps", ".section-acceptance"].map((selector) => !!row.querySelector(selector)),
        stepChips: row.querySelectorAll(".section-steps .section-step-chip").length,
        progress: row.querySelectorAll(".section-steps .section-progress").length,
        checkMarks: row.querySelectorAll(".section-acceptance .section-check-mark").length,
        changes: row.querySelector(".section-changes-toggle")?.getAttribute("aria-expanded") ?? null,
        changesText: row.querySelector(".section-changes")?.textContent ?? "",
      };
    });
    assert.equal(expanded.open, true, `${tag}: 展开未生效`);
    assert.notEqual(expanded.transition, "0s", `${tag}: 展开没有过渡`);
    assert.deepEqual(expanded.sections, [true, true, true], `${tag}: 语义分区缺失 ${JSON.stringify(expanded.sections)}`);
    assert.ok(expanded.stepChips >= 2 && expanded.progress >= 1, `${tag}: 步骤序号或进度缺失 ${JSON.stringify(expanded)}`);
    assert.ok(expanded.checkMarks >= 2, `${tag}: 验收勾选缺失`);
    assert.equal(expanded.changes, "false", `${tag}: 变更记录不是默认收起`);
    assert.match(expanded.changesText, /变更记录/, `${tag}: 变更记录提示缺失 ${expanded.changesText.slice(0, 60)}`);
    await page.screenshot({ path: path.join(shots, `panel-${tag}.png`) });
    if (expanded.changes === "false") {
      await page.locator(".section-changes-toggle").first().click();
      await page.waitForTimeout(300);
      const openedChanges = await page.evaluate(() => document.querySelector(".section-changes .collapse-wrap")?.getAttribute("aria-hidden"));
      assert.equal(openedChanges, "false", `${tag}: 变更记录打不开`);
      await page.locator(".section-changes-toggle").first().click();
      await page.waitForTimeout(120);
    }

    // Row menu: anchored, animated entry & closing, trigger toggles once, Esc closes only menu.
    const trigger = page.locator(".task-view-list .expand-card .expand-card-actions button[aria-haspopup=menu]").first();
    await trigger.click();
    await page.waitForSelector(".menu-pop.task-row-menu", { timeout: 5000 });
    await page.waitForTimeout(80);
    const menu = await page.evaluate(() => {
      const menu = document.querySelector(".menu-pop.task-row-menu");
      const trigger = document.querySelector(".task-view-list .expand-card .expand-card-actions button[aria-haspopup=menu]");
      const box = menu.getBoundingClientRect(), anchor = trigger.getBoundingClientRect();
      return {
        role: menu.getAttribute("role"),
        animation: getComputedStyle(menu).animationName,
        below: box.top >= anchor.bottom - 2,
        insideViewport: box.left >= 0 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        items: [...menu.querySelectorAll("button")].map((button) => button.textContent.trim()),
      };
    });
    assert.equal(menu.role, "menu", `${tag}: 行菜单不是底座 Popover菜单`);
    assert.notEqual(menu.animation, "none", `${tag}: 行菜单没有入场动画`);
    assert.equal(menu.below, true, `${tag}: 菜单没有贴着触发按钮下方`);
    assert.equal(menu.insideViewport, true, `${tag}: 菜单超出视口`);
    assert.equal(menu.overflowX, false, `${tag}: 打开菜单后横向溢出`);
    for (const item of ["待办", "进行中", "阻塞", "完成", "上移", "拆分", "删除", "依赖…"]) assert.ok(menu.items.includes(item), `${tag}: 菜单缺 ${item}`);
    if (combo.width === 390) await page.screenshot({ path: path.join(shots, `menu-${tag}.png`) });

    // Click outside closes with closing animation, panel stays open.
    await page.locator(".task-head h2").click();
    const closing = await page.evaluate(() => {
      const menu = document.querySelector(".menu-pop.task-row-menu");
      return menu ? { closing: menu.classList.contains("closing"), animation: getComputedStyle(menu).animationName } : null;
    });
    assert.ok(closing?.closing, `${tag}: 点外面没有播退场 ${JSON.stringify(closing)}`);
    assert.notEqual(closing.animation, "none", `${tag}: 退场动画缺失`);
    assert.equal(await page.locator(".task-panel").count(), 1, `${tag}: 点外面误关面板`);
    await page.waitForTimeout(260);
    assert.equal(await page.locator(".menu-pop.task-row-menu").count(), 0, `${tag}: 退场后菜单没有卸载`);

    // Trigger toggles once: pointerdown + click on the trigger closes without reopening.
    await trigger.click();
    await page.waitForSelector(".menu-pop.task-row-menu", { timeout: 5000 });
    const triggerBox = await trigger.boundingBox();
    await page.mouse.move(triggerBox.x + triggerBox.width / 2, triggerBox.y + triggerBox.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(30);
    assert.equal(await trigger.getAttribute("aria-expanded"), "false", `${tag}: 点触发按钮后没有关闭`);
    assert.equal(await page.locator(".menu-pop.task-row-menu.closing").count(), 1, `${tag}: 点触发关闭没有走退场`);
    await page.waitForTimeout(260);
    assert.equal(await page.locator(".menu-pop.task-row-menu").count(), 0, `${tag}: 点触发关闭后菜单未卸载`);
    assert.equal(await page.locator(".task-panel").count(), 1, `${tag}: 点触发误关面板`);

    // Esc closes the row menu first and keeps the panel.
    await trigger.click();
    await page.waitForSelector(".menu-pop.task-row-menu", { timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(30);
    assert.equal(await page.locator(".menu-pop.task-row-menu.closing").count(), 1, `${tag}: Esc 没有走退场`);
    assert.equal(await page.locator(".task-panel").count(), 1, `${tag}: Esc 误关面板`);
    await page.waitForTimeout(260);
    assert.equal(await page.locator(".menu-pop.task-row-menu").count(), 0, `${tag}: Esc 后菜单未卸载`);

    // ---- plan review window ----
    await page.goto(`http://127.0.0.1:${planServer.port}/?token=${encodeURIComponent(planServer.token)}#/chat?cwd=${encodeURIComponent(planServer.cwd)}&session=${encodeURIComponent(planServer.sessionFile)}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#chat-menu", { timeout: 15000 });
    await themeReady();
    planServer.ws.send(JSON.stringify({ type: "plan-review" }));
    await page.waitForSelector(".pending-dialog.plan-review .expand-card", { timeout: 8000 });
    await page.waitForTimeout(100);
    const review = await page.evaluate((longTitle) => {
      const dialog = document.querySelector(".pending-dialog.plan-review");
      const rows = [...dialog.querySelectorAll(".expand-card")];
      const row = rows[0];
      const meta = row.querySelector(".expand-card-meta");
      const title = row.querySelector(".expand-card-toggle");
      const summary = row.querySelector(".expand-card-summary");
      const rr = row.getBoundingClientRect(), tr = title.getBoundingClientRect();
      const primary = [...dialog.querySelectorAll(".dialog-opt.primary")].map((button) => {
        const style = getComputedStyle(button);
        return { text: button.textContent.trim(), bg: style.backgroundColor, border: style.borderTopColor, borderWidth: style.borderTopWidth };
      });
      return {
        rows: rows.length,
        metaHasTitle: meta.textContent.includes(longTitle.slice(0, 12)),
        metaText: meta.textContent,
        rowWidth: +rr.width.toFixed(1),
        titleWidth: +tr.width.toFixed(1),
        summaryWidth: summary ? +summary.getBoundingClientRect().width.toFixed(1) : 0,
        summaryText: summary?.textContent ?? "",
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        dialogOverflow: dialog.scrollWidth > dialog.clientWidth + 1,
        diffCollapsed: row.ownerDocument.querySelector(".task-diff .section-changes-toggle")?.getAttribute("aria-expanded"),
        primary,
      };
    }, longPlanTitle);
    assert.equal(review.rows, 2, `${tag}: 执行计划行数不对`);
    assert.equal(review.metaHasTitle, false, `${tag}: 执行计划元信息行混入标题`);
    assert.ok(review.metaText.includes("first"), `${tag}: 执行计划缺编号 ${review.metaText}`);
    assert.ok(review.titleWidth >= review.rowWidth - 24, `${tag}: 执行计划标题未满宽 ${review.titleWidth}/${review.rowWidth}`);
    assert.ok(review.summaryWidth >= review.rowWidth - 24, `${tag}: 执行计划摘要未满宽 ${review.summaryWidth}/${review.rowWidth}`);
    assert.equal(review.overflowX, false, `${tag}: 执行计划页面横向溢出`);
    assert.equal(review.dialogOverflow, false, `${tag}: 执行计划窗口横向溢出`);
    assert.equal(review.diffCollapsed, "false", `${tag}: 执行计划差异不是默认收起`);
    assert.ok(review.primary.length >= 2, `${tag}: 缺少主操作按钮`);
    for (const button of review.primary) {
      assert.match(button.bg, /\/ 0\.\d+|rgba\([^)]*,\s*0\.\d+\)/, `${tag}: 主按钮仍是实心底 ${button.bg}`);
      assert.ok(parseFloat(button.borderWidth) >= 1, `${tag}: 主按钮缺描边`);
    }
    await page.locator(".pending-dialog.plan-review .expand-card-toggle").first().click();
    await page.waitForTimeout(340);
    const planExpanded = await page.evaluate(() => {
      const dialog = document.querySelector(".pending-dialog.plan-review");
      const row = dialog.querySelector(".expand-card");
      return {
        steps: row.querySelectorAll(".section-steps .section-step-chip").length,
        acceptance: row.querySelectorAll(".section-acceptance .section-check-mark").length,
        diffText: dialog.querySelector(".task-diff")?.textContent ?? "",
      };
    });
    assert.ok(planExpanded.steps >= 2, `${tag}: 执行计划步骤分区缺失`);
    assert.ok(planExpanded.acceptance >= 2, `${tag}: 执行计划验收分区缺失`);
    assert.ok(planExpanded.diffText.includes("与上一版相比"), `${tag}: 差异提示缺失 ${planExpanded.diffText}`);
    assert.match(planExpanded.diffText, /预期结果|步骤|验收/, `${tag}: 差异内容缺失 ${planExpanded.diffText}`);
    await page.locator(".task-diff .section-changes-toggle").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(shots, `plan-${tag}.png`) });
    await page.locator(".pending-dialog.plan-review .modal-header button[aria-label=\"关闭\"]").click();
    await page.waitForSelector(".pending-dialog", { state: "detached", timeout: 5000 });

    assert.deepEqual(errors, [], `${tag}: 控制台有错误 ${JSON.stringify(errors)}`);
    evidence.combos.push({ ...combo, panel, expanded, menu: { role: menu.role, animation: menu.animation, below: menu.below }, review: { rows: review.rows, titleWidth: review.titleWidth, rowWidth: review.rowWidth, diffCollapsed: review.diffCollapsed, primary: review.primary }, screenshots: [`panel-${tag}.png`, `plan-${tag}.png`] });
    await context.close();
  }
  evidence.ok = true;
  fs.writeFileSync(path.join(shots, "evidence.json"), JSON.stringify(evidence, null, 2));
  fs.chmodSync(path.join(shots, "evidence.json"), 0o644);
  console.log(`PASS task cards UI: ${combos.length} combos (320/390/768 × default/tno-1962/tno-neural-1962 × dark/light), screenshots in ${shots}`);
} finally {
  try { await browser?.close(); } catch {}
  panelServer.stop();
  planServer.stop();
  fs.rmSync(root, { recursive: true, force: true });
}
