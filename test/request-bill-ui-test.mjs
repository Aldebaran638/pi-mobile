// 真 Chromium 320/390/768：一轮三次模型请求（两次工具调用 + 最终回复），
// 平时不显示账单，逐段/最终回复点详情核对各自账单、无横向溢出并截图。仅隔离服务 + 假模型。
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const reservation = net.createServer();
await new Promise((resolve, reject) => reservation.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const token = "isolated-bill-ui-fixture";
const tmp = await mkdtemp(path.join(os.tmpdir(), "pi-bill-ui-"));
const agent = path.join(tmp, "agent");
const home = path.join(tmp, "home");
const cwd = path.join(tmp, "workspace");
const shots = path.join(os.homedir(), "workspace/pi/uploads/request-bill-ui");
mkdirSync(shots, { recursive: true });

const calls = [];
const usages = [
  {prompt_tokens: 1200, completion_tokens: 100, total_tokens: 1300, prompt_tokens_details: {cached_tokens: 600, cache_write_tokens: 100}},
  {prompt_tokens: 900, completion_tokens: 50, total_tokens: 950, prompt_tokens_details: {cached_tokens: 300}},
  {prompt_tokens: 1600, completion_tokens: 120, total_tokens: 1720, prompt_tokens_details: {cached_tokens: 800, cache_write_tokens: 200}},
];
const provider = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += String(chunk);
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) { res.writeHead(404).end(); return; }
  const body = JSON.parse(raw);
  calls.push(body);
  const index = calls.length - 1;
  const base = { id: `bill-${index + 1}`, object: "chat.completion.chunk", created: 1700000000 + index, model: "fixture-model" };
  const write = (delta, finish = null, usage) => res.write(`data: ${JSON.stringify({
    ...base, choices: [{index: 0, delta, finish_reason: finish}], ...(usage ? {usage} : {}),
  })}\n\n`);
  res.writeHead(200, {"Content-Type": "text/event-stream"});
  if (index === 0) {
    write({role: "assistant", tool_calls: [{index: 0, id: "read_one", type: "function", function: {name: "read", arguments: JSON.stringify({path: "one.txt"})}}]});
    write({}, "tool_calls", usages[0]);
  } else if (index === 1) {
    write({role: "assistant", tool_calls: [{index: 0, id: "read_two", type: "function", function: {name: "read", arguments: JSON.stringify({path: "two.txt"})}}]});
    write({}, "tool_calls", usages[1]);
  } else {
    write({role: "assistant", content: "检查完成"});
    write({}, "stop", usages[2]);
  }
  res.end("data: [DONE]\n\n");
});

let child;
let browser;
const waitFor = (page, fn, timeout = 25_000) => page.waitForFunction(fn, null, {timeout});
const byName = async (page, scope, name) => scope.locator(`button[aria-label="${name}"]`);

try {
  await new Promise(resolve => provider.listen(0, "127.0.0.1", resolve));
  await Promise.all([mkdir(agent), mkdir(home), mkdir(path.join(home, ".pi-mobile"), {recursive: true}), mkdir(cwd)]);
  await writeFile(path.join(home, ".pi-mobile/token"), token);
  await writeFile(path.join(cwd, "one.txt"), "first fixture file\n");
  await writeFile(path.join(cwd, "two.txt"), "second fixture file\n");
  await writeFile(path.join(agent, "models.json"), JSON.stringify({providers: {fixture: {
    baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, apiKey: "fixture", api: "openai-completions",
    models: [{id: "fixture-model", name: "Fixture Model", reasoning: false, input: ["text"], contextWindow: 65536, maxTokens: 4096,
      cost: {input: 1000, output: 2000, cacheRead: 100, cacheWrite: 1250}}],
  }}}));
  await writeFile(path.join(agent, "settings.json"), JSON.stringify({defaultProvider: "fixture", defaultModel: "fixture-model"}));
  const loader = path.join(path.dirname(workspace), "packages/coding-agent/src/experimental/source-resolver.ts");
  child = spawn(process.execPath, ["--import", loader, path.join(workspace, "server/server.mts")], {
    env: {
      HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent,
      PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_WORKSPACE: workspace,
      PI_MOBILE_WEB: "react", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend", "dist"), PI_OFFLINE: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let boot = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { boot += String(chunk); });
  let ready = false;
  for (let i = 0; i < 300 && !ready; i++) {
    const response = await fetch(`${origin}/api/state`).catch(() => undefined);
    ready = response?.status === 401 || response?.status === 200;
    if (!ready) await wait(150);
  }
  if (!ready) throw new Error(`backend never became ready\n${boot.slice(-1200)}`);

  browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: {width: 390, height: 820} });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text().slice(0, 200)); });
  await page.addInitScript(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function(data) {
      if (typeof data === "string" && JSON.parse(data).type === "prompt") send.call(this, JSON.stringify({type: "permission-mode", mode: "allow"}));
      return send.call(this, data);
    };
  });
  await page.goto(`${origin}/?token=${token}#/sessions?cwd=${encodeURIComponent(cwd)}`);
  await page.waitForSelector("#screen-sessions .primary:not([disabled])", {timeout: 15_000});
  await page.click("#screen-sessions .primary");
  await page.waitForSelector("#chat-input", {timeout: 20_000});
  await page.fill("#chat-input", "检查两个文件");
  await page.click("#btn-send");
  await waitFor(page, () => (document.querySelector("#chat-messages")?.textContent?.includes("检查完成") ?? false), 40_000);
  assert.equal(calls.length, 3, `one turn must make exactly three model requests, saw ${calls.length}`);
  assert.equal(await page.locator(".process-box").count(), 1, "consecutive process blocks from all requests merge into one ProcessBox");
  assert.equal(await page.locator(".process-box .process-detail-host").count(), 2, "two intermediate request details attach to their process block rows");
  assert.equal(await page.locator(".process-box .msg-tools.inline-detail").count(), 2);
  const processToggle = page.locator(".process-box .process-toggle");
  assert.equal(await processToggle.getAttribute("aria-expanded"), "false", "process block starts collapsed");
  assert.equal(await page.locator(".msg-tools.detail-only").count(), 2, "two intermediate requests have detail-only entry");
  assert.equal(await page.locator(".msg-tools:not(.detail-only)").count(), 1, "final reply keeps existing action row");
  assert.equal(await page.locator('.msg-tools.detail-only [aria-label="复制这条消息"]').count(), 0);
  assert.equal(await page.locator('.msg-tools.detail-only [aria-label="重试这一轮"]').count(), 0);
  assert.equal(await page.locator('.msg-tools:not(.detail-only) [aria-label="复制这条消息"]').count(), 1);
  assert.equal(await page.locator('.msg-tools:not(.detail-only) [aria-label="重试这一轮"]').count(), 1);

  const expected = [
    {input: "500", output: "100", cacheRead: "600", cacheWrite: "100", total: "1,300", rate: "50%", cost: "目录价估算 ≈$0.885", model: "fixture-model · fixture"},
    {input: "600", output: "50", cacheRead: "300", cacheWrite: "0", total: "950", rate: "33.3%", cost: "目录价估算 ≈$0.73", model: "fixture-model · fixture"},
    {input: "600", output: "120", cacheRead: "800", cacheWrite: "200", total: "1,720", rate: "50%", cost: "目录价估算 ≈$1.17", model: "fixture-model · fixture"},
  ];

  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width, height: width === 320 ? 720 : 820});
    await waitFor(page, () => document.querySelectorAll(".request-bill").length === 0);
    const closedText = await page.locator("#chat-messages").innerText();
    assert.ok(!/缓存命中率|费用|未记录用量|Token 明细/.test(closedText), `${width}: closed chat must not render bill text`);
    const closedOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(closedOverflow <= 1, `${width} closed: horizontal overflow ${closedOverflow}px`);
    await page.screenshot({path: path.join(shots, `${width}-closed.png`)});
    assert.equal(await processToggle.getAttribute("aria-expanded"), "false");

    // 详情入口在合并后的过程块内部，先展开过程块才出现。
    await processToggle.click();
    await page.waitForFunction(() => document.querySelector(".process-box .process-toggle")?.getAttribute("aria-expanded") === "true");
    await page.waitForTimeout(320);
    const detailButtons = page.locator('.msg-tools [aria-label="消息详情"]');
    assert.equal(await detailButtons.count(), 3, `${width}: one detail per request`);
    assert.equal(await page.locator(".process-box .msg-tools.inline-detail [aria-label='消息详情']").count(), 2);
    assert.equal(await page.locator(".msg-tools:not(.detail-only) [aria-label='消息详情']").count(), 1);
    for (let i = 0; i < 3; i++) {
      await detailButtons.nth(i).click();
      await page.waitForSelector(".request-bill", {timeout: 5000});
    }
    assert.equal(await page.locator(".request-bill").count(), 3, `${width}: one bill per request`);
    assert.equal(await page.locator(".process-box .request-bill").count(), 2, `${width}: two inline bills open below their process blocks`);
    for (let i = 0; i < 3; i++) {
      const bill = page.locator(".request-bill").nth(i);
      const cells = await bill.locator(".request-bill-cell").evaluateAll(items => items.map(item => [item.querySelector("dt")?.textContent, item.querySelector("dd")?.textContent]));
      const map = Object.fromEntries(cells);
      const want = expected[i];
      assert.equal(map["输入"], want.input, `${width} request ${i + 1} input`);
      assert.equal(map["输出"], want.output, `${width} request ${i + 1} output`);
      assert.equal(map["缓存读"], want.cacheRead, `${width} request ${i + 1} cacheRead`);
      assert.equal(map["缓存写"], want.cacheWrite, `${width} request ${i + 1} cacheWrite`);
      assert.equal(map["合计"], want.total, `${width} request ${i + 1} total`);
      const text = await bill.innerText();
      assert.ok(text.includes(want.rate), `${width} request ${i + 1} cache hit ${want.rate}: ${text}`);
      assert.ok(text.includes(want.cost), `${width} request ${i + 1} cost ${want.cost}: ${text}`);
      assert.ok(text.includes(want.model), `${width} request ${i + 1} model`);
      assert.ok(/时间\s*\d/.test(text), `${width} request ${i + 1} time`);
      assert.ok(text.includes("正常"), `${width} request ${i + 1} status`);
      const overflow = await bill.evaluate(el => Math.max(el.scrollWidth - el.clientWidth, el.getBoundingClientRect().right - window.innerWidth));
      assert.ok(overflow <= 1, `${width} request ${i + 1}: bill horizontal overflow ${overflow}px`);
    }
    // 详情按钮和过程块摘要同一行；点击后账单在该块下方，而不是另起一行详情入口。
    for (let i = 0; i < 2; i++) {
      const host = page.locator(".process-box .process-detail-host").nth(i);
      const block = host.locator(":scope > details").first();
      const trigger = host.locator(".inline-detail-trigger");
      const bill = host.locator(".request-bill");
      const [bb, tb, pb] = await Promise.all([block.boundingBox(), trigger.boundingBox(), bill.boundingBox()]);
      assert.ok(bb && tb && pb, `${width} host ${i}: geometry available`);
      assert.ok(Math.abs(tb.y - bb.y) <= 6, `${width} host ${i}: detail trigger on block summary row (${tb.y} vs ${bb.y})`);
      assert.ok(tb.x + tb.width >= bb.x + bb.width - 4 && tb.x >= bb.x, `${width} host ${i}: detail trigger at row right`);
      const status = block.locator(".status");
      if (await status.count()) {
        const sb = await status.boundingBox();
        assert.ok(sb && sb.x + sb.width + 8 <= tb.x, `${width} host ${i}: tool status and detail trigger separated (status right ${sb ? sb.x + sb.width : "?"} vs trigger ${tb.x})`);
      }
      assert.ok(pb.y >= bb.y + bb.height - 2, `${width} host ${i}: bill opens below the process block`);
      assert.ok(pb.y >= tb.y + tb.height - 2, `${width} host ${i}: bill below its trigger`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `${width} open: horizontal overflow ${overflow}px`);
    for (let i = 0; i < 3; i++) {
      await page.locator(".request-bill").nth(i).scrollIntoViewIfNeeded();
      await page.screenshot({path: path.join(shots, `${width}-bill-${i + 1}.png`)});
    }
    await page.locator(".request-bill").last().scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(shots, `${width}-open.png`)});

    // 再点一次收起，关闭动画结束后账单内容应真正卸载。
    const expanded = page.locator('.msg-tools [aria-label="消息详情"][aria-expanded="true"]');
    assert.equal(await expanded.count(), 3);
    for (let i = 0; i < 3; i++) await page.locator('.msg-tools [aria-label="消息详情"][aria-expanded="true"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll(".request-bill").length === 0, null, {timeout: 2000});
    await processToggle.click();
    await page.waitForFunction(() => document.querySelector(".process-box .process-toggle")?.getAttribute("aria-expanded") === "false");
    await page.waitForTimeout(300);
  }
  // 主题不决定结构：切到 1962 / 神经核控 1962 与浅色重载，仍用同一套网格保证工具状态与详情按钮不重叠。
  const themeCases = [
    {plugin: "tno-neural-1962", mode: "dark", width: 320},
    {plugin: "tno-neural-1962", mode: "light", width: 390},
    {plugin: "tno-1962", mode: "dark", width: 390},
    {plugin: "tno-1962", mode: "light", width: 390},
  ];
  for (const combo of themeCases) {
    await page.setViewportSize({width: combo.width, height: combo.width === 320 ? 720 : 820});
    await page.evaluate(({plugin, mode}) => {
      localStorage.setItem("pi-theme-plugin", plugin);
      localStorage.setItem("pi-theme", mode);
    }, combo);
    await page.reload();
    await page.waitForSelector("#chat-input", {timeout: 20_000});
    await page.waitForFunction(({plugin, mode}) => document.documentElement.dataset.themePlugin === plugin && document.documentElement.dataset.theme === mode, combo, {timeout: 15_000});
    await waitFor(page, () => (document.querySelector("#chat-messages")?.textContent?.includes("检查完成") ?? false), 20_000);
    await page.locator(".process-box .process-toggle").click();
    await page.waitForFunction(() => document.querySelector(".process-box .process-toggle")?.getAttribute("aria-expanded") === "true");
    await page.waitForTimeout(320);
    const inlineButtons = page.locator(".process-box .msg-tools.inline-detail [aria-label='消息详情']");
    assert.equal(await inlineButtons.count(), 2, `${combo.plugin} ${combo.mode}: inline detail on two request blocks`);
    for (let i = 0; i < 2; i++) await inlineButtons.nth(i).click();
    await page.waitForFunction(() => document.querySelectorAll(".process-box .request-bill").length === 2, null, {timeout: 5000});
    for (let i = 0; i < 2; i++) {
      const host = page.locator(".process-box .process-detail-host").nth(i);
      const block = host.locator(":scope > details").first();
      const trigger = host.locator(".inline-detail-trigger");
      const bill = host.locator(".request-bill");
      const [bb, tb, pb, sb] = await Promise.all([
        block.boundingBox(), trigger.boundingBox(), bill.boundingBox(), block.locator(".status").boundingBox(),
      ]);
      assert.ok(bb && tb && pb && sb, `${combo.plugin} ${combo.mode} ${i}: geometry available`);
      assert.ok(sb.x + sb.width + 8 <= tb.x, `${combo.plugin} ${combo.mode} ${i}: status/trigger separated (${sb.x + sb.width} vs ${tb.x})`);
      assert.ok(tb.x >= bb.x + bb.width && tb.x + tb.width <= combo.width + 1, `${combo.plugin} ${combo.mode} ${i}: trigger sits in its own column beside block`);
      assert.ok(pb.y >= bb.y + bb.height - 2, `${combo.plugin} ${combo.mode} ${i}: bill below block`);
      assert.ok(pb.x + pb.width <= combo.width + 1, `${combo.plugin} ${combo.mode} ${i}: bill inside viewport`);
    }
    const themeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(themeOverflow <= 1, `${combo.plugin} ${combo.mode}: horizontal overflow ${themeOverflow}px`);
    await page.locator(".process-box .request-bill").first().scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(shots, `theme-${combo.plugin}-${combo.mode}-${combo.width}.png`)});
  }
  assert.equal(calls.length, 3, "opening/closing details, resizing and theme switches must not resend to the model");
  assert.deepEqual(errors, [], `page errors: ${errors.join("; ")}`);
  console.log(`PASS request bill browser: 3 requests, 3 isolated bills, hidden until details open, 320/390/768 no overflow`);
} finally {
  if (browser) await browser.close();
  if (child) {
    child.kill("SIGTERM");
    await Promise.race([new Promise(resolve => child.once("exit", resolve)), wait(3000)]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  provider.closeAllConnections?.();
  provider.close();
  await rm(tmp, {recursive: true, force: true});
}
process.exit(0);
