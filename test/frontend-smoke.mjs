// headless 冒烟: 加载 PWA 页面, 确认无 JS 报错 + 新协作 UI 元素就位 + 版本与 index.html 一致。
// (计划模式 toggle 的端到端由 test/collab-test.mjs 单独验证过。)
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright/index.mjs";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const TOKEN = readFileSync(join(homedir(), ".pi-mobile/token"), "utf8").trim();
const PORT = Number(process.env.PI_MOBILE_TEST_PORT || 4790);
const PAGE_URL = `http://127.0.0.1:${PORT}/?token=${encodeURIComponent(TOKEN)}`;
// 从 index.html 动态读版本, 避免写死后每次 bump 都要改测试。
const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const appV = (html.match(/app\.js\?v=(\d+)/) || [])[1] || "";
const cssV = (html.match(/styles\.css\?v=(\d+)/) || [])[1] || "";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 420, height: 800 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

await page.goto(PAGE_URL, { waitUntil: "networkidle" });
await page.waitForTimeout(600);

const r = await page.evaluate((vv) => ({
  dialogOverlay: !!document.querySelector("#pending-dialog"),
  shellBar: !!document.querySelector("#shell-bar"),
  planBadge: !!document.querySelector("#plan-badge"), // 已移除: 头部不再挂计划徽标
  menuPlan: !!document.querySelector("#menu-plan"),
  appV: (document.querySelector('script[src*="app.js"]')?.src || "").includes(`v=${vv.app}`),
  cssV: (document.querySelector('link[href*="styles.css"]')?.href || "").includes(`v=${vv.css}`),
}), { app: appV, css: cssV });
const ok = r.dialogOverlay && r.shellBar && !r.planBadge && r.menuPlan && r.appV && r.cssV && errors.length === 0;
console.log("elements:", JSON.stringify(r));
console.log("errors:", errors.length ? errors : "无");
console.log(ok ? "PASS ✓" : "FAIL ✗");
await browser.close();
process.exit(ok ? 0 : 1);
