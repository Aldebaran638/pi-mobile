// 会话级卡片(压缩上下文 / 分支摘要)位置回归(真浏览器):
//  压缩属于会话级事件, 不属于任何一条用户消息的回合。
//  - 没有回合时: 直接落在聊天流末尾
//  - 回合正在跑时(压缩会先中止它): 先把回合收口, 卡片仍是聊天流的独立卡片,
//    绝不能被塞进那个回合的过程框(否则会出现"工具之后冒出压缩卡"的奇怪位置)
//  - 卡片之后的后续内容另起新回合(不能续接回卡片之前的回合)
//  - 同一次压缩同时收到 compaction_end 与 entry_appended 兜底时不重复出卡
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

const results = [];
const check = (n, ok, extra) => { results.push([n, !!ok]); console.log((ok ? "PASS" : "FAIL"), n, extra ?? ""); };

const HELLO = { state: { open: true, streaming: false, sessionFile: "s", model: { provider: "q", id: "q" }, thinkingLevel: "high" }, history: [], historyVersion: null, models: [] };
const SUMMARY = "## Goal\n- 把压缩卡按时间顺序放好";

// ── 情况 1: 回合正在跑时压缩结束(压缩会先中止该回合)
const busy = await page.evaluate(async (hello, summary) => {
	const h = window.__hTest; const emit = (ev) => h.onEvent(ev);
	h.showScreen("chat");
	h.applyHello(hello);
	await new Promise((r) => setTimeout(r, 220));
	emit({ type: "agent_start" });
	emit({ type: "message_start", message: { role: "assistant" } });
	for (let i = 1; i <= 3; i++) {
		if (i > 1) emit({ type: "message_start", message: { role: "assistant" } });
		emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "想 " + i } });
		emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "t" + i, name: "bash", arguments: { command: "echo " + i } } } });
		emit({ type: "tool_execution_start", toolCallId: "t" + i, toolName: "bash", args: { command: "echo " + i } });
		emit({ type: "tool_execution_end", toolCallId: "t" + i, result: { content: [{ type: "text", text: "o" + i }] }, isError: false });
	}
	const before = { turns: document.querySelectorAll(".turn").length, boxes: document.querySelectorAll(".process-box").length };
	// 压缩结束(此时回合仍在进行)
	emit({ type: "compaction_end", result: { summary, tokensBefore: 500500 } });
	// 同一压缩又来一遍兜底事件 → 不应重复出卡
	emit({ type: "entry_appended", entry: { type: "compaction", summary, tokensBefore: 500500 } });
	await new Promise((r) => setTimeout(r, 200));
	const cards = [...document.querySelectorAll(".compaction-card")];
	return {
		before,
		cardCount: cards.length,
		cardInTurn: cards.some((c) => c.closest(".turn") !== null),
		cardInProcessBox: cards.some((c) => c.closest(".process-box") !== null),
		activeTurn: h.currentTurn() !== null,
		// 卡片必须是聊天的顶层子节点, 且在已收口的回合之后
		cardParentIsChat: cards.every((c) => c.parentElement?.id === "chat-messages"),
		cardAfterTurn: cards.length ? !!cards[0].previousElementSibling?.classList?.contains("turn") : false,
		lastBoxDone: [...document.querySelectorAll(".turn")].pop()?.querySelector(".process-box")?.classList.contains("done"),
	};
}, HELLO, SUMMARY);

check("回合在跑时压缩: 卡片出现且只有一张(兜底事件不重复)", busy.cardCount === 1, String(busy.cardCount));
check("卡片不在任何回合里", busy.cardInTurn === false);
check("卡片不在任何过程框里", busy.cardInProcessBox === false);
check("卡片是聊天流顶层节点", busy.cardParentIsChat === true);
check("卡片位于(已收口的)回合之后", busy.cardAfterTurn === true, `turns=${busy.before.turns} boxes=${busy.before.boxes}`);
check("压缩后不再有活动回合", busy.activeTurn === false);
check("被打断的回合已收口(过程框 done)", busy.lastBoxDone === true);

// ── 情况 2: 卡片之后的后续内容另起新回合, 不会插到卡片之前
const after = await page.evaluate(async () => {
	const h = window.__hTest; const emit = (ev) => h.onEvent(ev);
	emit({ type: "agent_start" });
	emit({ type: "message_start", message: { role: "assistant" } });
	emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "压缩完成后继续写。" } });
	emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "压缩完成后继续写。" }] } });
	emit({ type: "agent_settled" });
	await new Promise((r) => setTimeout(r, 250));
	const kids = [...document.getElementById("chat-messages").children];
	const cardIdx = kids.findIndex((k) => k.classList.contains("compaction-card"));
	const turnIdx = kids.map((k, i) => (k.classList.contains("turn") ? i : -1)).filter((i) => i >= 0);
	return { cardIdx, turnIdx, text: document.getElementById("chat-messages").textContent };
});
check("后续内容另起新回合(在卡片之后)", after.cardIdx >= 0 && after.turnIdx.some((i) => i > after.cardIdx), JSON.stringify(after));
check("后续正文可见", String(after.text).includes("压缩完成后继续写"));

// ── 情况 3: 空闲时压缩 → 卡片直接落在聊天流末尾(不进过程框)
const idle = await page.evaluate(async () => {
	const h = window.__hTest; const emit = (ev) => h.onEvent(ev);
	const mark = document.getElementById("chat-messages").childElementCount;
	emit({ type: "compaction_end", result: { summary: "## 第二段摘要", tokensBefore: 90000 } });
	await new Promise((r) => setTimeout(r, 150));
	const cards = [...document.querySelectorAll(".compaction-card")];
	const last = cards[cards.length - 1];
	// 聊天容器里还有 π 状态悬浮球(#chat-fab), 它不算内容: 比较"最后一个非 fab 子节点"
	const content = [...document.getElementById("chat-messages").children].filter((c) => c.id !== "chat-fab");
	return {
		grew: document.getElementById("chat-messages").childElementCount > mark,
		lastIsCard: last === content[content.length - 1],
		inTurn: last?.closest(".turn") !== null,
		meta: last?.querySelector(".cc-meta")?.textContent || "",
	};
});
check("空闲时压缩: 卡片追加在聊天末尾", idle.grew === true && idle.lastIsCard === true);
check("空闲时压缩: 不在回合里", idle.inTurn === false);
check("卡片带 token 数", /tokens/.test(idle.meta), idle.meta);

check("页面无 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await browser.close();
srv.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);