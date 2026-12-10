// bang 指令卡(! / !!)回归(真浏览器):
//  用户自己下发的指令 = 正文级内容(flowNode), 不进会自动折叠的过程框;
//  卡片默认展开, 命令执行中的输出实时可见, 跑完结果仍然可见(实时与回放同一形态)。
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

const EMPTY = { state: { open: true, streaming: false, sessionFile: "s", model: { provider: "q", id: "q" }, thinkingLevel: "high" }, history: [], historyVersion: null, models: [] };

// ---- 实时路径: 短命令 ----
const live = await page.evaluate(async (hello) => {
	const h = window.__hTest; const emit = (e) => h.onServerMsg(e);
	h.showScreen("chat");
	h.applyHello(hello);
	await new Promise((r) => setTimeout(r, 250));
	emit({ type: "bash_start", command: "git branch", excluded: false });
	emit({ type: "bash_chunk", chunk: "  main\n" });
	const runningCard = document.querySelector("details.tool-exec.bash");
	const running = {
		open: runningCard.open,
		boxCount: document.querySelectorAll(".process-box").length,
		inTurn: runningCard.parentElement?.closest(".turn") !== null,
		head: runningCard.querySelector(".tool-args").textContent,
		bodyNow: runningCard.querySelector(".tool-body").textContent,
		hasCmdBlock: !!runningCard.querySelector(".tool-cmd"),
	};
	emit({ type: "bash_result", output: "  main\n* dev\n", exitCode: 0, cancelled: false });
	await new Promise((r) => setTimeout(r, 700));
	const card = document.querySelector("details.tool-exec.bash");
	const done = {
		open: card.open,
		cls: card.className,
		boxCount: document.querySelectorAll(".process-box").length,
		body: card.querySelector(".tool-body").textContent,
	};
	return { running, done };
}, EMPTY);

check("执行中: 默认展开(输出实时可见)", live.running.open === true);
check("执行中: 输出已出现在正文里", live.running.bodyNow.includes("main"));
check("bang 卡不进过程框", live.running.boxCount === 0 && live.done.boxCount === 0);
check("bang 卡是正文级(在回合内、不是过程节点)", live.running.inTurn === true);
check("标题单行回显命令", live.running.head === "git branch");
check("短命令不重复塞命令块", live.running.hasCmdBlock === false);
check("执行完毕: 仍然展开, 结果可见", live.done.open === true && live.done.body.includes("dev"));
check("执行完毕: 成功态", /\bok\b/.test(live.done.cls), live.done.cls);

// ---- 实时路径: 多行长命令 ----
const RA = await page.evaluate(async (hello) => {
	const h = window.__hTest; const emit = (e) => h.onServerMsg(e);
	h.showScreen("chat");
	h.applyHello(hello);
	await new Promise((r) => setTimeout(r, 250));
	const CMD = "cd /tmp && cat > a.sh <<'EOF'\necho one\necho two\nEOF";
	emit({ type: "bash_start", command: CMD, excluded: true });
	emit({ type: "bash_result", output: "done", exitCode: 1, cancelled: false });
	await new Promise((r) => setTimeout(r, 700));
	const card = document.querySelector("details.tool-exec.bash");
	return {
		cmd: CMD,
		label: card.querySelector(".tool-label").textContent,
		head: card.querySelector(".tool-args").textContent,
		cmdBlock: card.querySelector(".tool-cmd")?.textContent || "",
		cls: card.className,
		open: card.open,
	};
}, EMPTY);

check("!! 模式标签", RA.label === "!! bash", RA.label);
check("长命令: 正文顶部有完整命令(逐字一致)", RA.cmdBlock === RA.cmd);
check("长命令: 标题压成单行(无换行)", !/[\n\r]/.test(RA.head) && RA.head.length > 0, RA.head);
check("非零退出码: 错误态", /\berror\b/.test(RA.cls), RA.cls);
check("非零退出码: 输出仍可见", RA.open === true);

// ---- 回放路径 ----
const replay = await page.evaluate(async () => {
	const h = window.__hTest;
	h.showScreen("chat");
	h.applyHello({
		state: { open: true, streaming: false, sessionFile: "s", model: { provider: "q", id: "q" }, thinkingLevel: "high" },
		historyVersion: null,
		models: [],
		history: [
			{ kind: "user", text: "跑个命令", timestamp: Date.now() - 3000 },
			{ kind: "bash", command: "git branch", output: "  main\n* dev\n", exitCode: 0, cancelled: false, excluded: false, timestamp: Date.now() - 2000 },
			{ kind: "assistant", text: "分支看完了。", stopReason: "stop", timestamp: Date.now() - 1000 },
			{ kind: "system", tone: "settled", text: "", timestamp: Date.now() },
		],
	});
	await new Promise((r) => setTimeout(r, 600));
	const card = document.querySelector("details.tool-exec.bash");
	if (!card) return { missing: true, boxes: document.querySelectorAll(".process-box").length };
	return {
		boxCount: document.querySelectorAll(".process-box").length,
		open: card.open,
		body: card.querySelector(".tool-body").textContent,
		head: card.querySelector(".tool-args").textContent,
		inTurn: card.closest(".turn") !== null,
	};
});

check("回放: bang 卡存在", !replay.missing);
check("回放: 也不进过程框", replay.boxCount === 0, String(replay.boxCount));
check("回放: 默认展开, 输出可见", replay.open === true && String(replay.body).includes("dev"));
check("回放: 标题与实时一致(命令回显)", replay.head === "git branch", String(replay.head));
check("回放: 落在回合内", replay.inTurn === true);
check("页面无 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await browser.close();
srv.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);