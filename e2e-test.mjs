// Puppeteer E2E: drive the PWA like a phone user, screenshot every screen.
import puppeteer from "puppeteer";
import fs from "node:fs";

const TOKEN = fs.readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const OUT = "/tmp/shots";
fs.mkdirSync(OUT, { recursive: true });
let n = 0;
const shot = async (page, name) => { await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` }); console.log("shot:", name); };

const browser = await puppeteer.launch({ headless: true, userDataDir: "/tmp/pi-mobile-e2e-profile", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on("console", (m) => { if (m.type() === "error") console.log("PAGE ERR:", m.text()); });
page.on("pageerror", (e) => console.log("PAGE EXC:", e.message));

const clickText = async (sel, text) => {
	const ok = await page.evaluate((sel, text) => {
		const els = [...document.querySelectorAll(sel)];
		const el = els.find((e) => e.textContent.includes(text));
		if (el) { el.click(); return true; }
		return false;
	}, sel, text);
	if (!ok) throw new Error("click failed: " + text);
};

await page.goto(`http://127.0.0.1:${process.env.PI_MOBILE_TEST_PORT || 4781}/?token=${TOKEN}`, { waitUntil: "load" });
await page.waitForFunction(() => !document.querySelector("#screen-home").classList.contains("hidden"), { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1000));
await shot(page, "home");

// --- browse directories ---
await clickText("#btn-browse", "选择工作目录");
await new Promise((r) => setTimeout(r, 600));
await shot(page, "browse-home");
await clickText("#browse-list .row", "workspace");
await new Promise((r) => setTimeout(r, 400));
await clickText("#browse-list .row", "mobile-app");
await new Promise((r) => setTimeout(r, 400));
await shot(page, "browse-mobile-app");
await clickText("#browse-open", "在此目录开始");
await new Promise((r) => setTimeout(r, 1200));
await shot(page, "sessions");

// --- resume the existing session ---
const rows = await page.$$("#sessions-list .row");
console.log("session rows:", rows.length);
await rows[0].click();
await new Promise((r) => setTimeout(r, 2000));
await shot(page, "chat-history-top");
// scroll to bottom
await page.evaluate(() => { const el = document.querySelector("#chat-messages"); el.scrollTop = el.scrollHeight; });
await new Promise((r) => setTimeout(r, 500));
await shot(page, "chat-history-bottom");

// --- send a prompt that uses tools, capture mid-stream ---
await page.click("#chat-input");
await page.type("#chat-input", "用 bash 工具执行 echo 手机测试成功,然后用 read 读一下 hello.txt 不存在的文件看看报错");
await shot(page, "typing");
await page.click("#btn-send");
// wait until streaming starts and a tool card appears
await page.waitForFunction(() => document.querySelector(".tool.running") !== null, { timeout: 60000 });
await new Promise((r) => setTimeout(r, 800));
await shot(page, "streaming-tool-running");
// wait for the run to finish (send button back to 发送)
await page.waitForFunction(() => !document.querySelector("#btn-send").textContent.includes("转向"), { timeout: 120000 });
await new Promise((r) => setTimeout(r, 800));
await shot(page, "chat-final");

// --- DOM assertions ---
const asserts = await page.evaluate(() => {
	const q = (s) => document.querySelectorAll(s).length;
	return {
		userMsgs: q(".msg-user"),
		toolCards: q(".tool"),
		errorCards: q(".tool.error"),
		codeBlocks: q(".codeblock"),
		thinking: q("details.thinking"),
		sysLines: q(".sys"),
		bubbles: q(".assistant-bubble"),
		sendLabel: document.querySelector("#btn-send").textContent,
		modelLine: document.querySelector("#chat-model").textContent,
	};
});
console.log("ASSERTS:", JSON.stringify(asserts));
if (asserts.userMsgs < 5) throw new Error("too few user messages (history lost?)");
if (asserts.toolCards < 3) throw new Error("expected tool cards");
if (asserts.codeBlocks < 1) throw new Error("no code blocks rendered");
if (asserts.errorCards < 1) throw new Error("read of missing file should produce an error tool card");

// --- menu: models + thinking chips ---
await page.click("#chat-menu");
await new Promise((r) => setTimeout(r, 400));
await shot(page, "menu");
const modelCount = await page.evaluate(() => document.querySelectorAll(".model-row").length);
const chipCount = await page.evaluate(() => document.querySelectorAll(".chip").length);
console.log("models:", modelCount, "chips:", chipCount);
if (modelCount < 3 || chipCount < 6) throw new Error("menu incomplete");
await page.mouse.click(20, 60); // blank area of the overlay closes the menu
await page.waitForFunction(() => document.querySelector("#menu-overlay").classList.contains("hidden"), { timeout: 5000 });

// --- steer while streaming ---
await page.type("#chat-input", "等等,先只跑 echo 就行");
await page.click("#btn-send"); // streams? no, agent idle → normal prompt
await new Promise((r) => setTimeout(r, 2500));
// now send another while streaming
await page.type("#chat-input", "追加一个要求:顺便 ls 一下");
await page.click("#btn-queue");
await new Promise((r) => setTimeout(r, 400));
const bannerVisible = await page.evaluate(() => !document.querySelector("#queue-banner").classList.contains("hidden"));
console.log("queue banner visible:", bannerVisible);
await shot(page, "queue-banner");
// abort to stop the run
await page.click("#btn-stop");
await page.waitForFunction(() => !document.querySelector("#btn-send").textContent.includes("转向"), { timeout: 30000 });
await new Promise((r) => setTimeout(r, 500));
await shot(page, "after-abort");

console.log("E2E PASS");
await browser.close();
process.exit(0);
