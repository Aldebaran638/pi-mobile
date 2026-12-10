// 过程展示框：真实浏览器（Chromium）视觉 + 动画验证。
// 不连 pi / 不连服务端：用极简静态服务器提供 web/，再用 __hTest.onEvent 驱动合成事件流。
// 产物: /tmp/pi-shots/*.png （流式窗口 / 框内节点独立展开 / 回合末收起 / 全展开 × 日间夜间）
// 运行: node test/process-box-visual.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = path.join(import.meta.dirname, "..");
const web = path.join(root, "web");
const outDir = "/tmp/pi-shots";
fs.mkdirSync(outDir, { recursive: true });

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
const server = http.createServer((req, res) => {
	const url = new URL(req.url, "http://x");
	let p = decodeURIComponent(url.pathname);
	if (p === "/") p = "/index.html";
	const file = path.join(web, p);
	if (!file.startsWith(web) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("nf"); return; }
	res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
	fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const chrome = process.env.HOME + "/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome";
const browser = await puppeteer.launch({ executablePath: chrome, args: ["--no-sandbox", "--force-device-scale-factor=2"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|404/.test(m.text())) errors.push(m.text()); });

const results = [];
const check = (name, ok, extra) => { results.push([name, !!ok]); console.log((ok ? "PASS" : "FAIL"), name, extra ?? ""); };
const shot = async (name) => { const f = path.join(outDir, name + ".png"); await page.screenshot({ path: f }); return f; };

// 合成一个回合: 思考/工具交替 5 轮 → 一段正文 → 2 个工具 → 收尾正文
const SCRIPT = `
(async () => {
  const h = window.__hTest;
  const emit = (e) => h.onEvent(e);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "帮我把前端架构宪章第四节补完" }] } });
  for (let i = 1; i <= 5; i++) {
    emit({ type: "message_start", message: { role: "assistant" } });
    emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "先确认第 " + i + " 处结构：" + "要考虑回合边界、滑动窗口与展开独立性。".repeat(2) } });
    emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "v" + i, name: i % 2 ? "read" : "bash", arguments: { path: "docs/FRONTEND_ARCHITECTURE.md" } } } });
    emit({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [
      { type: "thinking", thinking: "先确认第 " + i + " 处结构" },
      { type: "toolCall", id: "v" + i, name: i % 2 ? "read" : "bash", arguments: { path: "docs/FRONTEND_ARCHITECTURE.md" } } ] } });
    emit({ type: "tool_execution_start", toolCallId: "v" + i, toolName: i % 2 ? "read" : "bash", args: {} });
    emit({ type: "tool_execution_end", toolCallId: "v" + i, result: { content: [{ type: "text", text: "第 " + i + " 段工具输出，用于验证长输出的折叠与展开行为。" }] }, isError: i === 2 });
    await sleep(60);
  }
  window.__stage1 = true;
})();
`;

const SCRIPT2 = `
(async () => {
  const h = window.__hTest;
  const emit = (e) => h.onEvent(e);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const startLen = document.querySelectorAll(".turn .process-box").length;
  emit({ type: "message_start", message: { role: "assistant" } });
  emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "结构确认完毕，我现在把 §四 的过程展示框小节补上——过程块只承载过程节点，正文按时序单独成段。" } });
  emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "w1", name: "edit", arguments: { path: "docs/FRONTEND_ARCHITECTURE.md" } } } });
  emit({ type: "tool_execution_start", toolCallId: "w1", toolName: "edit", args: {} });
  emit({ type: "tool_execution_end", toolCallId: "w1", result: { content: [{ type: "text", text: "已写入" }] }, isError: false });
  emit({ type: "message_start", message: { role: "assistant" } });
  emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "写完了。回合内部按时序交替：过程块 → 正文 → 过程块 → 正文，重进会话也按同一规则重建。" } });
  emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "写完了。" }] } });
  emit({ type: "agent_settled" });
  await sleep(400);
})();
`;

await page.goto(`http://127.0.0.1:${port}/?token=TEST`, { waitUntil: "load" });
await page.evaluate(() => { try { localStorage.setItem("pi-theme", "dark"); } catch {} });
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__hTest, { timeout: 15000 });
await page.evaluate(() => window.__hTest.showScreen("chat")); // 进聊天页(否则全部元素 display:none, 量到的都是 0)
await new Promise((r) => setTimeout(r, 120));

// ── 阶段 1: 流式窗口(5 个思考 + 5 个工具 = 10 个节点, 只露最近 3 个) ──
await page.evaluate(SCRIPT);
await page.waitForFunction(() => window.__stage1 === true, { timeout: 15000 });
await new Promise((r) => setTimeout(r, 450)); // 等槽位过渡跑完再截图, 否则拍到动画中间帧
const s1 = await page.evaluate(() => {
	const box = document.querySelector(".process-box");
	const slots = [...box.querySelectorAll(".node-slot")];
	const vis = slots.filter((s) => !s.classList.contains("evicted"));
	const cs = getComputedStyle(slots[slots.length - 1]);
	return {
		total: slots.length,
		visible: vis.length,
		evicted: slots.length - vis.length,
		done: box.classList.contains("done"),
		transition: cs.transitionProperty,
		row: cs.gridTemplateRows,
		countText: box.querySelector(".pt-count").textContent,
		hasLabel: !!box.querySelector(".pt-label"),
		hasChevron: !!box.querySelector(".pt-chev"),
		bg: getComputedStyle(box).backgroundColor,
		border: getComputedStyle(box).borderTopWidth,
	};
});
check("流式窗口只露最近 3 个节点", s1.visible === 3 && s1.total === 10, JSON.stringify(s1));
check("旧节点以 .evicted 收起(上移淡出)", s1.evicted === 7);
check("槽位带 grid-template-rows 过渡(动画在场)", /grid-template-rows/.test(s1.transition), s1.transition);
check("toggle 只有图标+计数(无文字/无箭头)", !s1.hasLabel && !s1.hasChevron && s1.countText === "×10");
check("过程块无背景无边框(裸板块)", s1.bg === "rgba(0, 0, 0, 0)" && parseFloat(s1.border) === 0);
await shot("1-流式窗口-夜间");

// 动画实测: 新插一个节点, 采样其行高是否在过渡中变化
const anim = await page.evaluate(async () => {
	const h = window.__hTest;
	h.onEvent({ type: "message_start", message: { role: "assistant" } });
	h.onEvent({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "anim1", name: "read", arguments: {} } } });
	const box = document.querySelector(".process-box");
	const slot = [...box.querySelectorAll(".node-slot")].pop();
	const rows = [];
	for (let i = 0; i < 14; i++) {
		rows.push(getComputedStyle(slot).gridTemplateRows);
		await new Promise((r) => requestAnimationFrame(r));
	}
	const uniq = [...new Set(rows)];
	return { first: rows[0], last: rows[rows.length - 1], distinct: uniq.length, sample: uniq.slice(0, 5) };
});
check("入场动画真实运行(行高在过渡中变化)", anim.distinct > 2, JSON.stringify(anim));

// ── 阶段 2: 框内节点独立展开(框仍在窗口态) ──
await page.evaluate(() => {
	const box = document.querySelector(".process-box");
	const det = [...box.querySelectorAll("details.thinking")].pop();
	det.open = true;
});
await new Promise((r) => setTimeout(r, 350));
const s2 = await page.evaluate(() => {
	const box = document.querySelector(".process-box");
	const vis = [...box.querySelectorAll(".node-slot")].filter((s) => !s.classList.contains("evicted"));
	const opened = [...box.querySelectorAll("details[open]")].length;
	return { visible: vis.length, expandedBox: box.classList.contains("expanded"), opened };
});
check("框内节点可独立展开(框不展开)", s2.opened >= 1 && !s2.expandedBox && s2.visible === 3, JSON.stringify(s2));
await shot("2-框内节点展开-夜间");

// ── 阶段 3: 回合末自动收起 ──
await page.evaluate(SCRIPT2);
await page.waitForFunction(() => document.querySelectorAll(".process-box.done").length > 0, { timeout: 15000 });
await new Promise((r) => setTimeout(r, 500));
const s3 = await page.evaluate(() => {
	const boxes = [...document.querySelectorAll(".process-box")];
	return {
		boxes: boxes.length,
		allDone: boxes.every((b) => b.classList.contains("done")),
		kids: [...document.querySelector(".turn").children].map((c) => c.className.split(" ")[0]),
		visibleInFirst: [...boxes[0].querySelectorAll(".node-slot")].filter((s) => !s.classList.contains("evicted")).length,
		meta: document.querySelectorAll(".msg-meta").length,
	};
});
check("回合末所有过程块收起为一行", s3.allDone && s3.visibleInFirst === 0, JSON.stringify(s3));
check("回合内部按时序交替", s3.kids.join(",") === "process-box,assistant-bubble,process-box,assistant-bubble", s3.kids.join(","));
check("无 .msg-meta", s3.meta === 0);
await shot("3-回合末收起-夜间");

// ── 阶段 4: 展开(竖线只包节点区, 按钮零位移) ──
const geom = await page.evaluate(() => {
	const box = document.querySelector(".process-box");
	const before = box.querySelector(".process-toggle").getBoundingClientRect();
	const nodesBefore = box.querySelector(".node-inner").getBoundingClientRect();
	box.querySelector(".process-toggle").click();
	return new Promise((res) => setTimeout(() => {
		const after = box.querySelector(".process-toggle").getBoundingClientRect();
		const nodesAfter = box.querySelector(".node-inner").getBoundingClientRect();
		const win = box.querySelector(".process-window");
		const cs = getComputedStyle(win);
		res({
			toggleDx: Math.round(after.left - before.left),
			toggleDy: Math.round(after.top - before.top),
			nodeDx: Math.round(nodesAfter.left - nodesBefore.left),
			expanded: box.classList.contains("expanded"),
			winBorderLeft: cs.borderLeftWidth + " " + cs.borderLeftColor,
			accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
			visible: [...box.querySelectorAll(".node-slot")].filter((s) => !s.classList.contains("evicted")).length,
		});
	}, 900));
});
check("展开后按钮零位移", geom.toggleDx === 0 && geom.toggleDy === 0, JSON.stringify(geom));
check("展开后节点零位移(不右跳)", geom.nodeDx === 0);
check("展开后竖线为主题色, 只包节点区", geom.expanded && geom.visible > 3 && geom.winBorderLeft.startsWith("2px"), geom.winBorderLeft);
await shot("4-展开-夜间");

// ── 阶段 5: 日间模式 ──
await page.evaluate(() => { try { localStorage.setItem("pi-theme", "light"); } catch {} });
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__hTest, { timeout: 15000 });
await page.evaluate(() => window.__hTest.showScreen("chat"));
await new Promise((r) => setTimeout(r, 120));
await page.evaluate(SCRIPT);
await page.waitForFunction(() => window.__stage1 === true, { timeout: 15000 });
await page.evaluate(SCRIPT2);
await new Promise((r) => setTimeout(r, 900));
await page.evaluate(() => document.querySelector(".process-toggle").click());
await new Promise((r) => setTimeout(r, 900));
await shot("5-日间-展开");
const light = await page.evaluate(() => ({
	mode: document.documentElement.className || document.body.className,
	boxes: document.querySelectorAll(".process-box").length,
	bg: getComputedStyle(document.querySelector(".process-box")).backgroundColor,
}));
check("日间模式渲染正常", light.boxes >= 1 && light.bg === "rgba(0, 0, 0, 0)", JSON.stringify(light));

// ── 重进会话(重新加载 = 从服务端历史重建; 这里用 applyHello 复放) ──
const replay = await page.evaluate(() => {
	const h = window.__hTest;
	const items = [];
	items.push({ kind: "user", text: "帮我把前端架构宪章第四节补完" });
	items.push({ kind: "assistant", timestamp: "t1", stopReason: "toolUse", parts: [
		{ type: "thinking", text: "先确认结构" }, { type: "text", text: "先看文件。" }, { type: "toolCall", toolCallId: "x1", toolName: "read", args: {} },
	] });
	items.push({ kind: "toolResult", toolCallId: "x1", toolName: "read", text: "文件内容" });
	items.push({ kind: "assistant", timestamp: "t2", stopReason: "stop", parts: [{ type: "text", text: "补完了。" }] });
	h.applyHello({ state: { open: true, streaming: false, sessionFile: "s" }, history: items, historyVersion: "v", historyPage: null, models: [] });
	const turn = document.querySelector(".turn");
	return {
		kids: [...turn.children].map((c) => c.className.split(" ")[0]),
		boxesDone: [...turn.querySelectorAll(".process-box")].every((b) => b.classList.contains("done")),
		text: turn.textContent.replace(/\s+/g, ""),
		cursor: turn.querySelectorAll(".cursor").length,
		meta: document.querySelectorAll(".msg-meta").length,
	};
});
check("重进会话: 时序结构重建正确", replay.kids.join(",") === "process-box,assistant-bubble,process-box,assistant-bubble", replay.kids.join(","));
check("重进会话: 过程块直接收起且无光标无 meta", replay.boxesDone && replay.cursor === 0 && replay.meta === 0);
check("重进会话: 两段正文齐全", replay.text.includes("先看文件。") && replay.text.includes("补完了。"), replay.text.slice(0, 40));
await shot("6-重进会话-日间");

// ── 阶段 7: 断网重试块(明细默认展开, 一眼可见) ──
await page.evaluate(() => {
	const h = window.__hTest;
	const emit = (e) => h.onEvent(e);
	emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "继续吧" }] } });
	emit({ type: "message_start", message: { role: "assistant" } });
	emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "b9", name: "bash", arguments: {} } } });
	emit({ type: "tool_execution_start", toolCallId: "b9", toolName: "bash", args: {} });
	emit({ type: "tool_execution_end", toolCallId: "b9", result: { content: [{ type: "text", text: "ok" }] }, isError: false });
	emit({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", id: "b9", name: "bash", arguments: {} }] } });
	for (let i = 1; i <= 3; i++) {
		emit({ type: "auto_retry_start", attempt: i, maxAttempts: 10, delayMs: 1000 });
		emit({ type: "message_start", message: { role: "assistant" } });
		emit({ type: "message_end", message: { role: "assistant", stopReason: "error", content: [], errorMessage: i === 3 ? "Connection error.: other side closed (UND_ERR_SOCKET)" : "Connection error.: read ECONNRESET" } });
	}
});
await new Promise((r) => setTimeout(r, 500));
const rv = await page.evaluate(() => {
	const wrap = document.querySelector(".retry-wrap");
	const bd = wrap?.querySelector(".retry-breakdown");
	return {
		has: !!wrap,
		expanded: !!bd && bd.hidden === false && bd.offsetHeight > 0,
		rows: [...(wrap?.querySelectorAll(".bd-row") || [])].map((r) => r.textContent.replace(/\s+/g, " ").trim()),
		errors: document.querySelectorAll(".msg-error").length,
		inTurn: wrap?.parentElement?.classList.contains("turn") === true,
	};
});
check("重试块默认展开(明细一眼可见)", rv.has && rv.expanded, JSON.stringify(rv));
check("重试明细含 3 条错误并合并相邻同因", rv.rows.length === 2 && rv.rows[0].includes("×2"), rv.rows.join(" | "));
check("重试块在回合内, 错误条只留一条", rv.inTurn && rv.errors === 1);
await shot("7-重试明细-展开");

check("页面无 JS 错误", errors.length === 0, errors.slice(0, 3).join(" | "));

await browser.close();
server.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过，截图: ${outDir}`);
process.exit(failed.length ? 1 : 0);