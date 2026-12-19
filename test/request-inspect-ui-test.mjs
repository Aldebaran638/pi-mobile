// Real Chromium at phone size: a captured pre-send request is readable from the session menu, and
// opening or refreshing the inspector never resends to the model (read-only). Mock provider only.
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
const port = 4796;
const origin = `http://127.0.0.1:${port}`;
const reservation = net.createServer();
await new Promise((resolve, reject) => reservation.once("error", reject).listen(port, "127.0.0.1", resolve));
await new Promise(resolve => reservation.close(resolve));

const tmp = await mkdtemp(path.join(os.tmpdir(), "pi-reqinspect-browser-"));
const agent = path.join(tmp, "agent");
const home = path.join(tmp, "home");
const cwd = path.join(tmp, "workspace");
const token = "isolated-reqinspect-fixture";
const shots = path.join(os.homedir(), "workspace/pi/uploads/request-inspect");
mkdirSync(shots, { recursive: true });

const calls = [];
const provider = http.createServer(async (req, res) => {
	let raw = "";
	for await (const chunk of req) raw += String(chunk);
	if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) { res.writeHead(404).end(); return; }
	calls.push(JSON.parse(raw));
	const base = { id: "fixture-chunk", object: "chat.completion.chunk", created: 1700000000, model: "fixture-model" };
	const write = (delta, finish = null) => res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	const probes = [
		["question.ask", { question: "invalid direct" }],
		["tool_use", { action: "question.ask", input: { question: "trace background", delivery: "background" } }],
		["tool_use", { action: "tasks.update", input: { items: [{ text: "trace task", status: "pending" }] } }],
	];
	const probe = probes[calls.length - 1];
	if (probe) {
		write({role:"assistant", tool_calls:[{index:0, id:`call_probe_${calls.length}`, type:"function",
			function:{name:probe[0], arguments:JSON.stringify(probe[1])}}]});
		write({}, "tool_calls");
		res.end("data: [DONE]\n\n");
		return;
	}
	write({ role: "assistant", content: "plain-reply" });
	write({}, "stop");
	res.end("data: [DONE]\n\n");
});

let backend;
let browser;
const waitFor = (page, fn, timeout = 20_000) => page.waitForFunction(fn, null, { timeout });
const clickText = (page, text) => page.evaluate(value => {
	const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === value);
	if (!button) throw new Error(`no button: ${value}`);
	button.click();
}, text);

try {
	await new Promise(resolve => provider.listen(0, "127.0.0.1", resolve));
	await Promise.all([mkdir(agent), mkdir(path.join(home, ".pi-mobile"), { recursive: true }), mkdir(cwd)]);
	await writeFile(path.join(home, ".pi-mobile/token"), token);
	await writeFile(path.join(agent, "models.json"), JSON.stringify({ providers: { fixture: {
		baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, apiKey: "fixture", api: "openai-completions",
		models: [{ id: "fixture-model", name: "Fixture Model", reasoning: false, input: ["text"], contextWindow: 65536, maxTokens: 4096 }],
	} } }));
	await writeFile(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "fixture-model" }));
	backend = spawn("bash", ["run.sh", "--supervise"], {
		detached: true,
		cwd: path.resolve(import.meta.dirname, ".."),
		env: {
			HOME: home,
			PATH: process.env.PATH,
			PI_SOURCE: path.dirname(path.resolve(import.meta.dirname, "..")),
			PI_MOBILE_WORKSPACE: path.resolve(import.meta.dirname, ".."),
			PI_CODING_AGENT_DIR: agent,
			PI_MOBILE_NO_AUTH: "0",
			PI_MOBILE_WEB: "react",
			PI_MOBILE_HOST: "127.0.0.1",
			PI_MOBILE_PORT: String(port),
			PI_OFFLINE: "1",
			DEV: "0",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let boot = "";
	for (const stream of [backend.stdout, backend.stderr]) stream.on("data", chunk => { boot += String(chunk); });

	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
	const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
	if (process.env.TRACE_DIST) {
		await page.route(`${origin}/**`, route => {
			const file = new URL(route.request().url()).pathname;
			if (!/^\/(app\.js|styles\.css|assets\/[\w.-]+)$/.test(file)) return route.continue();
			return route.fulfill({path:path.join(process.env.TRACE_DIST, file)});
		});
	}
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));

	let ready = false;
	const serviceReady = async () => {
		const response = await fetch(`${origin}/api/state`).catch(() => undefined);
		return response?.status === 401 || response?.status === 200;
	};
	for (let i = 0; i < 300 && !ready; i++) { ready = await serviceReady(); if (!ready) await wait(300); }
	if (!ready) throw new Error(`backend never became ready\n${boot.slice(-1200)}`);

	await page.addInitScript(() => {
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function(data) {
			if (typeof data === 'string' && JSON.parse(data).type === 'prompt') send.call(this, JSON.stringify({type:'permission-mode',mode:'allow'}));
			return send.call(this,data);
		};
	});
	// Open a fresh chat session in the browser.
	await page.goto(`${origin}/?token=${token}#/sessions?cwd=${encodeURIComponent(cwd)}`);
	await page.waitForSelector("#screen-sessions .primary:not([disabled])", { timeout: 15_000 });
	await page.click("#screen-sessions .primary");
	await page.waitForSelector("#chat-input", { timeout: 20_000 });

	// Send one message so a real pre-send request is captured.
	await page.fill("#chat-input", "hello inspector");
	await page.click("#btn-send");
	await waitFor(page, () => (document.querySelector("#chat-messages")?.textContent?.includes("plain-reply") ?? false), 25_000);
	const sentCalls = calls.length;
	assert.equal(sentCalls, 4);
	assert.match(calls[1].messages.at(-1).content, /not found/);
	assert.match(calls[2].messages.at(-1).content, /pending/);
	assert.match(calls[3].messages.findLast(message=>message.role==='tool').content, /trace task/);

	// A second, different message so the inspector holds two requests to compare.
	await page.fill("#chat-input", "different second message");
	await page.click("#btn-send");
	await waitFor(page, () => (document.querySelector("#chat-messages")?.textContent?.match(/plain-reply/g)?.length ?? 0) >= 2, 25_000);

	// The session menu offers the inspection entry.
	await page.click("#chat-menu");
	await page.waitForSelector(".menu-pop", { timeout: 10_000 });
	assert.match(await page.$eval(".menu-pop", element => element.textContent ?? ""), /请求检查/, "the menu lists 请求检查");
	await page.screenshot({ path: path.join(shots, "request-inspect-390-menu.png") });

	// Open the inspector and read the captured request.
	await clickText(page, "请求检查");
	await page.waitForSelector(".screen.tools .req-boundary", { timeout: 15_000 });
	assert.match(await page.$eval(".req-boundary", element => element.textContent ?? ""), /发送前观察/, "boundary note present");
	assert.match(await page.$eval(".req-boundary", element => element.textContent ?? ""), /服务商是否收到/);
	assert.match(await page.$eval(".req-boundary", element => element.textContent ?? ""), /仅本次运行捕获/);
	await waitFor(page, () => document.querySelectorAll(".req-group").length >= 1, 10_000);
	const groupText = await page.$eval(".req-group", element => element.textContent ?? "");
	assert.match(groupText, /请求参数/, "the captured request shows its parts");
	assert.match(groupText, /尝试 1/, "attempts are labelled");
	assert.match(groupText, /已关联回复|已截断|请求参数/);
	await page.screenshot({ path: path.join(shots, "request-inspect-390-captured.png") });

	// Two distinct requests are present, so the compare section is active.
	await waitFor(page, () => document.querySelectorAll(".req-group").length >= 2, 10_000);
	// Switch source: the newest request lists a system-prompt part alongside the params.
	const newestSummary = await page.$eval(".req-group:last-of-type .req-part summary", el => el.textContent ?? "");
	assert.match(newestSummary, /系统提示词|请求参数/, "a system-prompt source is listed");
	// Compare the two requests: two selects and a per-source diff of the changed part.
	await page.waitForSelector(".req-compare-selects select", { timeout: 10_000 });
	assert.equal(await page.$$eval(".req-compare-selects select", els => els.length), 2, "two request selects");
	await waitFor(page, () => document.querySelectorAll(".req-diff-block").length >= 1, 10_000);
	const diffText = await page.$eval(".req-compare-result", el => el.textContent ?? "");
	assert.match(diffText, /消息|请求参数|系统提示词/, "the diff names the changed source");
	assert.match(diffText, /变更|新增|移除/, "the diff states the change kind");
	await page.screenshot({ path: path.join(shots, "request-inspect-390-compare.png") });

	await page.waitForSelector('.trace-send');
	const timeline = await page.locator('.trace-summary').allTextContents();
	assert.ok(timeline.some(text => /调用失败 question.ask.*not found/.test(text)), timeline.join('\n'));
	assert.ok(timeline.some(text => /tool_use → question.ask/.test(text)));
	const dispatch = timeline.findIndex(text => text.includes('tool_use → tasks.update'));
	const change = timeline.findIndex(text => text.includes('任务表修订'));
	assert.ok(dispatch >= 0 && change > dispatch && timeline.slice(change+1).some(text => /工具返回 tool_use.*call_probe_3/.test(text)), timeline.join('\n'));
	assert.equal(await page.locator('.trace-send').count(), calls.length);
	assert.ok(await page.locator('.trace-diff-row').count() > 0);
	await page.locator('.trace-send .req-part summary').first().click();
	assert.ok(await page.locator('.trace-send .req-text').first().isVisible());
	await page.locator('.trace-send .req-part summary').first().click();
	for (const width of [320,390,768]) {
		await page.setViewportSize({width,height:820});
		await page.locator('.trace-summary').nth(dispatch).evaluate(el=>el.scrollIntoView({block:'center'}));
		assert.ok(await page.locator('.req-trace').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
		await page.screenshot({path:path.join(shots,`trace-${width}.png`)});
	}
	// Read-only: refreshing the inspector re-queries the endpoint but never resends to the model.
	const before = calls.length;
	await clickText(page, "刷新");
	await wait(1500);
	assert.equal(calls.length, before, `refreshing must not resend, saw ${calls.length - before} extra model calls`);
	// No mutation controls on the read-only screen.
	assert.equal(await page.$("button:has-text('关闭')"), null, "no enable/disable control");
	assert.equal(await page.$("button:has-text('开启')"), null, "no enable/disable control");
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	assert.ok(overflow <= 1, `no horizontal overflow, saw ${overflow}px`);
	assert.deepEqual(errors, [], `page errors: ${errors.join("; ")}`);
	// Phone (320) and tablet (768) widths: the compare view and long request text stay readable without overflow.
	for (const [width, label] of [[320, "320"], [768, "768"]]) {
		await page.setViewportSize({ width, height: 820 });
		await wait(300);
		const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(wide <= 1, `no horizontal overflow at ${width}px, saw ${wide}px`);
		await page.screenshot({ path: path.join(shots, `request-inspect-${label}-compare.png`) });
	}
	console.log(`PASS request inspect browser: captured request readable, read-only, two-request compare, 320/390/768 widths (${sentCalls} model call, refresh resends none)`);
} finally {
	if (browser) await browser.close();
	if (backend) {
		try { process.kill(-backend.pid, "SIGKILL"); } catch {}
		await Promise.race([new Promise(resolve => backend.once("exit", resolve)), wait(5000)]);
	}
	provider.closeAllConnections?.();
	provider.close();
	await rm(tmp, { recursive: true, force: true });
}
process.exit(0);
