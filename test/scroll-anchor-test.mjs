// 过程块展开/收起的滚动锚定回归(真浏览器):
//  已在底部时展开再收起, 视角必须留在原处, 不能被"拽回"最底端;
//  展开/收起前后, 被点的那个按钮行在屏幕上的位置应基本不动(±3px)。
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
	const emit = (e) => h.onEvent(e);
	h.showScreen("chat");
	h.applyHello({ state: { open: true, streaming: false, sessionFile: "s", model: { provider: "q", id: "q" }, thinkingLevel: "high" }, history: [], historyVersion: null, models: [] });
	// 垫几条历史, 保证内容可滚动
	for (let k = 0; k < 4; k++) {
		emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "历史消息 " + k }] } });
		emit({ type: "message_start", message: { role: "assistant" } });
		emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "历史回复 " + k + " " + "内容".repeat(60) }] } });
		emit({ type: "agent_settled" });
	}
	// 最后一轮: 过程块(8 个节点) + 短正文
	emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "最后一轮" }] } });
	for (let i = 1; i <= 4; i++) {
		emit({ type: "message_start", message: { role: "assistant" } });
		emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "第 " + i + " 步" } });
		emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "t" + i, name: "bash", arguments: { command: "echo " + i } } } });
		emit({ type: "tool_execution_start", toolCallId: "t" + i, toolName: "bash", args: { command: "echo " + i } });
		emit({ type: "tool_execution_end", toolCallId: "t" + i, result: { content: [{ type: "text", text: "out " + i }] }, isError: false });
	}
	emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "完成。" }] } });
	emit({ type: "agent_settled" });
	await new Promise((res) => setTimeout(res, 400));

	const chat = document.getElementById("chat-messages");
	const toggle = [...document.querySelectorAll(".process-toggle")].pop();
	const snap = () => ({
		rowTop: Math.round(toggle.getBoundingClientRect().top),
		scrollTop: Math.round(chat.scrollTop),
		max: Math.round(chat.scrollHeight - chat.clientHeight),
	});
	// 明确滑到最底端: 连续几帧贴底, 直到 scrollTop 稳定(布局在收尾阶段还会微调高度)
	for (let i = 0; i < 20; i++) {
		chat.scrollTop = chat.scrollHeight;
		await new Promise((res) => requestAnimationFrame(res));
	}
	const s0 = snap();
	toggle.click();
	await new Promise((res) => setTimeout(res, 450));
	const s1 = { ...snap(), expanded: toggle.closest(".process-box").classList.contains("expanded") };
	toggle.click();
	await new Promise((res) => setTimeout(res, 480));
	const s2 = { ...snap(), expanded: toggle.closest(".process-box").classList.contains("expanded") };
	return { s0, s1, s2 };
});

check("起点: 视图贴近底部(≤40px)", Math.abs(r.s0.scrollTop - r.s0.max) <= 40, JSON.stringify(r.s0));
check("展开后有展开态", r.s1.expanded === true);
check("展开时按钮行位置基本不动(≤3px)", Math.abs(r.s1.rowTop - r.s0.rowTop) <= 3, `${r.s0.rowTop} → ${r.s1.rowTop}`);
check("收起后回到收起态", r.s2.expanded === false);
check("收起时按钮行位置基本不动(≤3px)", Math.abs(r.s2.rowTop - r.s1.rowTop) <= 3, `${r.s1.rowTop} → ${r.s2.rowTop}`);
check("收起前后 scrollTop 不变(没有跳动)", Math.abs(r.s2.scrollTop - r.s1.scrollTop) <= 2, `${r.s1.scrollTop} → ${r.s2.scrollTop}`);
check("收起后没有被拽回最底端", Math.abs(r.s2.scrollTop - r.s2.max) > 3, `scrollTop ${r.s2.scrollTop} / max ${r.s2.max}`);
check("页面无 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await browser.close();
srv.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);