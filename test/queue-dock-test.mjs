// 排队 dock 交互回归(真浏览器):
//  1) 运行中排队(转向/跟进)的消息**不进聊天区**, 也不插"已排入××队列"提示, 只在 dock 里;
//  2) 点胶囊展开是"缓缓拉出"(高度有中间帧), 不是瞬间弹窗;
//  3) 再点/点外面会收起。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const ROOT = path.join(import.meta.dirname, "..");
const MIME = { ".html": "text/html;charset=utf-8", ".js": "text/javascript;charset=utf-8", ".css": "text/css;charset=utf-8", ".png": "image/png" };

const srv = http.createServer((q, s) => {
	let p = decodeURIComponent(new URL(q.url, "http://x").pathname);
	if (p === "/") p = "/index.html";
	const file = path.join(ROOT, p.startsWith("/themes/") ? p : path.join("web", p));
	if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { s.writeHead(404); s.end("nf"); return; }
	s.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
	fs.createReadStream(file).pipe(s);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));

const browser = await puppeteer.launch({ executablePath: process.env.HOME + "/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome", args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?token=T`, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__hTest, { timeout: 20000 });
await page.evaluate(() => { try { localStorage.setItem("pi-theme", "dark"); } catch {} });
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__hTest);

const results = [];
const check = (n, ok, extra) => { results.push([n, !!ok]); console.log((ok ? "PASS" : "FAIL"), n, extra ?? ""); };

const r = await page.evaluate(async () => {
	const h = window.__hTest;
	h.showScreen("chat");
	h.applyHello({ state: { open: true, streaming: false, sessionFile: "s", model: { provider: "qwen", id: "qwen3.8" }, thinkingLevel: "high" }, history: [], historyVersion: null, models: [] });
	h.setStreaming(true);
	h.fakeWs();
	h.onEvent({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "先跑一个长任务" }] } });
	h.onEvent({ type: "message_start", message: { role: "assistant" } });
	h.onEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "我正在处理。" } });
	const bubblesBefore = document.querySelectorAll(".msg-user").length;
	// 运行中发 ⚡ 转向(走真实入口: 填输入框 + 点按钮)
	const input = document.querySelector("#chat-input");
	input.value = "尝试闪电";
	input.dispatchEvent(new Event("input", { bubbles: true }));
	document.querySelector("#btn-steer").click();
	h.onEvent({ type: "user_prompt", queued: "steer" });
	h.onEvent({ type: "queue_update", steering: ["尝试闪电"], followUp: ["然后再跑一遍门禁"] });
	await new Promise((r) => setTimeout(r, 220));
	const queued = {
		bubblesBefore,
		bubblesAfter: document.querySelectorAll(".msg-user").length,
		notice: /已排入(转向|跟进)队列/.test(document.body.textContent),
		dockVisible: !document.querySelector("#queue-dock").classList.contains("hidden"),
		dockRows: document.querySelectorAll("#queue-list .qp-item").length,
		steerRows: document.querySelectorAll("#queue-list .qp-item.is-steer").length,
	};
	// 展开动画采样
	const pop = document.querySelector("#queue-pop");
	document.querySelector("#queue-pill").click();
	const hs = [];
	for (let i = 0; i < 10; i++) { hs.push(Math.round(pop.getBoundingClientRect().height)); await new Promise((r) => setTimeout(r, 40)); }
	const opened = { hs, distinct: new Set(hs).size, open: pop.classList.contains("open"), aria: document.querySelector("#queue-pill").getAttribute("aria-expanded"), finalH: hs[hs.length - 1] };
	// 再点收起
	document.querySelector("#queue-pill").click();
	await new Promise((r) => setTimeout(r, 400));
	const closed = { open: pop.classList.contains("open"), h: Math.round(pop.getBoundingClientRect().height) };
	return { queued, opened, closed };
});

check("排队消息不渲染成聊天区用户气泡", r.queued.bubblesAfter === r.queued.bubblesBefore, JSON.stringify(r.queued));
check("不再出现「已排入××队列」提示", r.queued.notice === false);
check("消息只出现在 queue dock 里", r.queued.dockVisible && r.queued.dockRows === 2 && r.queued.steerRows === 1, JSON.stringify(r.queued));
check("展开是渐进拉出(有中间高度帧)", r.opened.distinct >= 3 && r.opened.hs[0] < r.opened.finalH, r.opened.hs.join(","));
check("展开后 aria-expanded 为 true", r.opened.open === true && r.opened.aria === "true");
check("再点胶囊能收起", r.closed.open === false && r.closed.h === 0, JSON.stringify(r.closed));
// 真投递前不出现卡片, 投递后恰好出现一张(转向)
const delivery = await page.evaluate(async () => {
	const h = window.__hTest;
	const before = document.querySelectorAll(".msg-user").length;
	// pi 交付转向消息时的顺序: 先从队列移除(queue_update), 再 message_start(user)
	h.onEvent({ type: "queue_update", steering: [], followUp: ["然后再跑一遍门禁"] });
	const afterDequeue = document.querySelectorAll(".msg-user").length;
	h.onEvent({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "尝试闪电" }] } });
	await new Promise((r) => setTimeout(r, 120));
	const afterDeliver = document.querySelectorAll(".msg-user").length;
	const texts = [...document.querySelectorAll(".msg-user")].map((e) => e.textContent.trim());
	return { before, afterDequeue, afterDeliver, texts, dockRows: document.querySelectorAll("#queue-list .qp-item").length };
});
check("出队瞬间仍不出卡片", delivery.afterDequeue === delivery.before, JSON.stringify(delivery));
check("真实投递后才出现用户卡片(恰好一张)", delivery.afterDeliver === delivery.before + 1 && delivery.texts.includes("尝试闪电"), JSON.stringify(delivery));
check("投递后队列里少了一条", delivery.dockRows === 1, String(delivery.dockRows));

// 跟进消息同样: 投递才出卡片
const followUp = await page.evaluate(async () => {
	const h = window.__hTest;
	h.onEvent({ type: "queue_update", steering: [], followUp: [] });
	const before = document.querySelectorAll(".msg-user").length;
	h.onEvent({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "然后再跑一遍门禁" }] } });
	await new Promise((r) => setTimeout(r, 100));
	return { before, after: document.querySelectorAll(".msg-user").length };
});
check("跟进消息投递后才出现卡片", followUp.after === followUp.before + 1, JSON.stringify(followUp));

// 普通发送的乐观气泡仍要去重(带附注的回显也算同一条, 不能重复)
const dedupe = await page.evaluate(async () => {
	const h = window.__hTest;
	h.setStreaming(false);
	h.fakeWs(); // 页面自带的真实 socket 早已断开(静态测试页), 发送前重新装上假连接
	h.syncSend(); // 让发送键从"停止生成"切回"发送", 否则点的是中断
	const input = document.querySelector("#chat-input");
	input.value = "普通发送一条";
	input.dispatchEvent(new Event("input", { bubbles: true }));
	document.querySelector("#btn-send").click();
	await new Promise((r) => setTimeout(r, 80));
	const afterSend = document.querySelectorAll(".msg-user").length;
	const flag = h.echoFlag();
	h.onEvent({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "普通发送一条" }] } });
	await new Promise((r) => setTimeout(r, 80));
	const afterEcho = document.querySelectorAll(".msg-user").length;
	return { afterSend, afterEcho, flag, inputValue: document.querySelector("#chat-input").value, sendLabel: document.querySelector("#btn-send").getAttribute("aria-label") };
});
check("普通发送的回显不重复", dedupe.afterSend === dedupe.afterEcho, JSON.stringify(dedupe));

check("页面无 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await browser.close();
srv.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);