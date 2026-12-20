// Real Chromium at 320/390/768 on the flow view: lines come only from dependencies, node state matches
// the task list, a long chain scrolls instead of overflowing, and switching views does not jump.
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwrightPath);
const { SessionManager } = await import("@earendil-works/pi-coding-agent");
const { default: WebSocket } = await import("../node_modules/ws/index.js");
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const chrome = process.env.CHROME_BIN ?? path.join(os.homedir(), ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
const workspace = path.resolve(import.meta.dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pm-task-flow-ui-"));
const home = path.join(scratch, "home");
const agent = path.join(scratch, "agent");
const cwd = path.join(scratch, "work");
for (const dir of [home, agent, cwd]) fs.mkdirSync(dir, { recursive: true });
const shots = path.join(os.homedir(), "workspace/pi/uploads/task-flow");
fs.mkdirSync(shots, { recursive: true });
fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { stub: {
	baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "stub", models: [{ id: "local" }],
} } }));
fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ defaultProvider: "stub", defaultModel: "local" }));

const manager = SessionManager.create(cwd, path.join(agent, "sessions"));
manager.appendMessage({ role: "user", content: "起点", timestamp: Date.now() });
const sessionFile = manager.getSessionFile();

const probe = http.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const worker = spawn(process.execPath, ["--import", "file:///home/aldebaran/workspace/pi/packages/coding-agent/src/experimental/source-resolver.ts", path.join(workspace, "server/server.mts")], {
	env: { HOME: home, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agent, PI_MOBILE_PORT: String(port), PI_MOBILE_HOST: "127.0.0.1", PI_MOBILE_RELEASE_WEB: path.join(workspace, "frontend", "dist"), PI_MOBILE_WORKSPACE: workspace },
});
let log = "";
worker.stdout.on("data", chunk => { log += chunk; });
worker.stderr.on("data", chunk => { log += chunk; });
let browser;
let ws;

/** One phone-side task edit; returns the board the server answered with. */
async function edit(change, revision) {
	const requestId = `e${Math.random()}`;
	ws.send(JSON.stringify({ type: "task-edit", sessionFile, requestId, revision, edit: { list: "project", change } }));
	for (let i = 0; i < 200; i++) {
		const message = await take("task-result", frame => frame.requestId === requestId);
		if (message.error) throw new Error(`${JSON.stringify(change)}: ${message.error}`);
		return message.board;
	}
	throw new Error("no board");
}
const inbox = [];
async function take(type, match = () => true) {
	for (let i = 0; i < 200; i++) {
		const index = inbox.findIndex(message => message.type === type && match(message));
		if (index >= 0) return inbox.splice(index, 1)[0];
		await sleep(100);
	}
	throw new Error(`no ${type}: ${JSON.stringify(inbox).slice(0, 200)}`);
}

try {
	for (let i = 0; i < 120 && !log.includes("local:"); i++) await sleep(200);
	assert.ok(log.includes("local:"), `worker did not start: ${log.slice(-400)}`);
	const token = fs.readFileSync(path.join(home, ".pi-mobile/token"), "utf8").trim();
	ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
	ws.on("message", raw => inbox.push(JSON.parse(String(raw))));
	await once(ws, "open");
	ws.send(JSON.stringify({ type: "open", cwd, sessionFile }));
	const hello = await take("hello");
	let board = hello.board ?? { revision: "empty" };

	// A chain of six tasks plus one unrelated task, so the graph has both depth and a lone node.
	const ids = [];
	for (let i = 1; i <= 10; i++) {
		board = await edit({ kind: "add", text: `链接任务 ${i}` }, board.revision);
		ids.push(board.project.at(-1).id);
	}
	board = await edit({ kind: "add", text: "孤立任务" }, board.revision);
	const lone = board.project.at(-1).id;
	for (let i = 1; i < ids.length; i++) {
		board = await edit({ kind: "dependencies", id: ids[i], depends: [ids[i - 1]] }, board.revision);
	}

	browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
	for (const [label, width, height] of [["320", 320, 720], ["390", 390, 820], ["tablet", 768, 1024]]) {
		const page = await browser.newPage({ viewport: { width, height } });
		const errors = [];
		page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
		page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 160)}`); });
		await page.goto(`http://127.0.0.1:${port}/?token=${token}#/chat?cwd=${encodeURIComponent(cwd)}&session=${encodeURIComponent(sessionFile)}`);
		await page.waitForSelector(".msg-user, .composer", { timeout: 20_000 });
		// 会话菜单 → 任务清单
		await page.click('#chat-menu');
		await page.waitForSelector("#menu-pop", { timeout: 10_000 });
		await page.evaluate(() => {
			const row = [...document.querySelectorAll("#menu-pop button")].find(button => (button.textContent ?? "").includes("任务清单"));
			if (!row) throw new Error("菜单里没有任务清单");
			row.click();
		});
		await page.waitForSelector(".task-panel", { timeout: 10_000 });
		const before = await page.$eval(".task-rows", element => element.getBoundingClientRect().height).catch(() => 0);
		await page.click(".task-view-toggle");
		await sleep(400);
		const flow = await page.evaluate(() => {
			const scroller = document.querySelector(".task-flow-scroll");
			const nodes = [...document.querySelectorAll(".task-flow-node")];
			const wires = [...document.querySelectorAll(".task-flow-wires path")];
			return {
				nodes: nodes.length,
				states: nodes.map(node => node.getAttribute("data-state")),
				wires: wires.length,
				scrollable: scroller ? scroller.scrollHeight > scroller.clientHeight + 1 : false,
				contentHeight: scroller?.scrollHeight ?? 0,
				boxHeight: scroller?.clientHeight ?? 0,
				overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			};
		});
		assert.equal(flow.nodes, 11, `${label}: 十一个任务都画出来`);
		assert.equal(flow.wires, 9, `${label}: 只画九条依赖（链上相邻），孤立任务没有线`);
		assert.equal(flow.states.filter(state => state === "pending").length, 11, `${label}: 状态由节点自身表达`);
		assert.ok(flow.overflow <= 1, `${label}: 无横向溢出，实际 ${flow.overflow}px`);
		// 容器高时会放得下，那就不用滚；一旦超出，必须能在容器内滚而不是把面板撑开。
		assert.ok(flow.scrollable || flow.contentHeight <= flow.boxHeight + 1,
			`${label}: 内容超出时可滚动（内容 ${flow.contentHeight}，容器 ${flow.boxHeight}）`);
		const after = await page.$eval(".task-rows", element => element.getBoundingClientRect().height).catch(() => before);
		assert.ok(Math.abs(after - before) <= 2, `${label}: 切换视图不跳高度（${Math.round(before)} → ${Math.round(after)}）`);
		assert.deepEqual(errors, [], `${label}: 控制台无错误`);
		await page.screenshot({ path: path.join(shots, `flow-${label}.png`) });
		await page.close();
	}
	console.log("task-flow-ui: 320/390/768 连线只来自依赖、节点带状态、长链可滚动、切换不跳");
} finally {
	if (browser) await browser.close();
	ws?.close();
	worker.kill("SIGTERM");
}
process.exit(0);