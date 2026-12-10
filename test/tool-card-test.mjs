// bash 工具卡片回归(真浏览器):
//  1) 执行中的折叠态标题 = 执行完毕后的样式(目的摘要), 不再塞压扁截断的原始命令;
//  2) 执行中展开就能看到**完整命令**, 形式与执行完毕后一致;
//  3) 执行中的实时输出进 .tool-out, 不会覆盖命令块;
//  4) 执行中/完毕的展开高度一致(同一形态)。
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

const CMD = [
	"cd /home/aldebaran/workspace/mobile-app && cat > theme-card.mjs <<'EOF'",
	'import http from "node:http";',
	'import fs from "node:fs";',
	"const ROOT = import.meta.dirname;",
	'const srv = http.createServer((q, s) => { s.end("ok"); });',
	"EOF",
].join("\n");

const r = await page.evaluate(async (cmd) => {
	const h = window.__hTest;
	const emit = (e) => h.onEvent(e);
	h.showScreen("chat");
	h.applyHello({ state: { open: true, streaming: false, sessionFile: "s", model: { provider: "qwen", id: "q" }, thinkingLevel: "high" }, history: [], historyVersion: null, models: [] });
	h.setStreaming(true);
	emit({ type: "message_start", message: { role: "assistant" } });
	emit({ type: "tool_execution_start", toolCallId: "b1", toolName: "bash", args: { command: cmd } });
	emit({ type: "tool_execution_update", toolCallId: "b1", toolName: "bash", partialResult: { content: [{ type: "text", text: "正在写文件…\n第二行" }] } });
	await new Promise((r) => setTimeout(r, 120));
	const card = document.querySelector("details.tool-exec");
	const running = {
		head: card.querySelector(".tool-args").textContent,
		showCmd: card.classList.contains("show-cmd"),
		cls: card.className,
		cmd: card.querySelector(".tool-cmd")?.textContent || "",
		out: card.querySelector(".tool-out")?.textContent || "",
	};
	card.open = true;
	await new Promise((r) => setTimeout(r, 120));
	running.expandedHeight = Math.round(card.getBoundingClientRect().height);
	card.open = false;

	// 用与执行中相同的输出文本收尾, 这样"形态是否一致"只看样式差异(高度应完全相等)
	emit({ type: "tool_execution_end", toolCallId: "b1", result: { content: [{ type: "text", text: "正在写文件…\n第二行" }] }, isError: false });
	await new Promise((r) => setTimeout(r, 1300)); // 等"至少动完一轮"再落定
	const done = document.querySelector("details.tool-exec");
	const finished = { head: done.querySelector(".tool-args").textContent, cls: done.className, cmd: done.querySelector(".tool-cmd")?.textContent || "" };
	done.open = true;
	await new Promise((r) => setTimeout(r, 120));
	finished.expandedHeight = Math.round(done.getBoundingClientRect().height);
	done.open = false;
	await new Promise((r) => setTimeout(r, 150));
	return { running, finished, cmd };
}, CMD);

check("执行中标题是目的摘要(不是压扁的命令)", r.running.head.includes("运行 Node 脚本") && !r.running.showCmd, r.running.head);
check("执行中与完毕后的标题完全一致", r.running.head === r.finished.head, `${r.running.head} | ${r.finished.head}`);
check("执行中不带 show-cmd(不再多行塞命令)", r.running.showCmd === false);
check("执行中展开可见完整命令(逐字一致)", r.running.cmd === r.cmd, JSON.stringify(r.running.cmd.slice(0, 40)));
check("执行完毕展开也可见同一份完整命令", r.finished.cmd === r.cmd);
check("执行中的实时输出不覆盖命令块", r.running.out.includes("正在写文件") && r.running.cmd.length > 40, JSON.stringify(r.running.out));
check("执行中/完毕的展开形态一致(高度相同)", Math.abs(r.running.expandedHeight - r.finished.expandedHeight) <= 2, `${r.running.expandedHeight} vs ${r.finished.expandedHeight}`);
check("状态类名按 run→ok 切换", /running/.test(r.running.cls) && /\bok\b/.test(r.finished.cls), `${r.running.cls} → ${r.finished.cls}`);
check("页面无 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await browser.close();
srv.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);