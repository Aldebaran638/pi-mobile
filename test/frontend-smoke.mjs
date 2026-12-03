// headless 冒烟: 加载 PWA 页面, 确认无 JS 报错 + 新协作 UI 元素就位。
// (计划模式 toggle 的端到端由 test/collab-test.mjs 单独验证过。)
import { chromium } from "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright/index.mjs";

const TOKEN = "5dac13c8ec65e71992fb4285f80221d2";
const URL = `http://127.0.0.1:4781/?token=${TOKEN}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 420, height: 800 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(600);

const r = await page.evaluate(() => ({
  dialogOverlay: !!document.querySelector("#dialog-overlay"),
  shellBar: !!document.querySelector("#shell-bar"),
  planBadge: !!document.querySelector("#plan-badge"),
  menuPlan: !!document.querySelector("#menu-plan"),
  appV109: (document.querySelector('script[src*="app.js"]')?.src || "").includes("v=109"),
  cssV73: (document.querySelector('link[href*="styles.css"]')?.href || "").includes("v=73"),
}));
const ok = r.dialogOverlay && r.shellBar && r.planBadge && r.menuPlan && r.appV109 && r.cssV73 && errors.length === 0;
console.log("elements:", JSON.stringify(r));
console.log("errors:", errors.length ? errors : "无");
console.log(ok ? "PASS ✓" : "FAIL ✗");
await browser.close();
process.exit(ok ? 0 : 1);
