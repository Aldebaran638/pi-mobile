// 主题交互回归(真浏览器): 菜单里的主题卡片必须能用鼠标点选; 右划仍能露出操作轨道。
// 历史 bug: bindThemeSwipe 在 pointerdown 就 setPointerCapture, 会把随后的 click 重定向到
// 卡片外壳, 于是桌面端"点主题没反应"(触屏上因为手势语义不同没暴露)。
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
await page.setViewport({ width: 1280, height: 900 }); // 桌面: 有 hover、用鼠标
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?token=T`, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__hTest, { timeout: 20000 });

const results = [];
const check = (n, ok, extra) => { results.push([n, !!ok]); console.log((ok ? "PASS" : "FAIL"), n, extra ?? ""); };

await page.evaluate(() => { window.__hTest.showScreen("chat"); window.PiThemeEngine.use("deep-blue", true); });
await page.evaluate(() => document.querySelector("#chat-menu")?.click());
await new Promise((r) => setTimeout(r, 400));
check("主题菜单已打开且有卡片", await page.evaluate(() => document.querySelectorAll("#menu-themes .theme-choice").length >= 4));

const clickCard = async (needle) => {
	const h = await page.evaluateHandle((n) => [...document.querySelectorAll("#menu-themes .theme-choice")].find((c) => (c.querySelector(".theme-choice-name")?.textContent || "").includes(n)), needle);
	const el = h.asElement();
	if (!el) return null;
	const box = await el.boundingBox();
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await new Promise((r) => setTimeout(r, 300));
	return page.evaluate(() => ({ id: window.PiThemeEngine.getActive()?.id, plugin: document.documentElement.dataset.themePlugin }));
};

const a = await clickCard("森翠");
check("鼠标点击主题卡片能切换(森翠)", a?.id === "emerald", JSON.stringify(a));
const b2 = await clickCard("暮紫");
check("再点另一张卡片也能切换(暮紫)", b2?.id === "violet", JSON.stringify(b2));
check("切换后 documentElement 的插件标记同步", b2?.plugin === "violet", String(b2?.plugin));

// 右划仍应露出操作轨道(不能为了修点击把滑动弄丢)
const swipe = await page.evaluate(async () => {
	const face = document.querySelector("#menu-themes .theme-face");
	const r = face.getBoundingClientRect();
	const send = (type, x, y) => face.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, pointerType: "touch", button: 0 }));
	send("pointerdown", r.left + 12, r.top + 10);
	for (let i = 1; i <= 10; i++) send("pointermove", r.left + 12 + i * 9, r.top + 10);
	send("pointerup", r.left + 102, r.top + 10);
	await new Promise((res) => setTimeout(res, 300));
	return document.querySelector("#menu-themes .theme-tile").classList.contains("open");
});
check("向右划仍能露出操作轨道", swipe === true);

// 日/夜按钮(桌面鼠标)
const mode = await page.evaluate(async () => {
	document.documentElement.dataset.theme = "dark";
	window.PiThemeEngine.syncMode();
	const before = document.documentElement.dataset.theme;
	document.querySelector("#screen-chat .theme-btn").click();
	await new Promise((r) => setTimeout(r, 150));
	return { before, after: document.documentElement.dataset.theme };
});
check("日夜切换按钮在桌面可用", mode.before === "dark" && mode.after === "light", JSON.stringify(mode));
check("页面无 JS 错误", errs.length === 0, errs.slice(0, 2).join(" | "));

await browser.close();
srv.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);