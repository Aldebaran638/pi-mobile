// 终端运行时巡检器：抓架构合规但实际运行会出问题的情况
// （手机端横向溢出、WebView 高度塌陷、运行时 JS 报错）。
// 只巡非聊天路由，绝不打开会话，因此不会误杀正在运行的 Agent。
// 用法：node tools/check-ui-runtime.mjs   （PI_PORT 可覆盖端口，默认 4781）
import fs from "node:fs";
import path from "node:path";

const { chromium } = await import(
  process.env.PLAYWRIGHT_PATH ||
    "/home/aldebaran/workspace/multi-user-browser/node_modules/playwright-core/index.mjs"
);

const token = fs.readFileSync(path.join(process.env.HOME || "", ".pi-mobile/token"), "utf8").trim();
const base = `http://127.0.0.1:${process.env.PI_PORT || 4781}/?token=${token}`;

// 全部非聊天路由（都不带 session 参数，不连当前活跃会话）
const ROUTES = [
  "#/home",
  "#/browse",
  "#/sessions",
  "#/prompts",
  "#/skills",
  "#/requests",
  "#/feedback",
  "#/network",
  "#/qwen",
  "#/ports",
  "#/settings",
  "#/cockpit",
];

const VIEWPORTS = [
  { name: "mobile-390", width: 390, height: 820 },
  { name: "desktop-1280", width: 1280, height: 800 },
];

const SKINS = [
  { plugin: "tno-neural-1962", theme: "dark", label: "1962-dark" },
  { plugin: "tno-neural-1962", theme: "light", label: "1962-light" },
];

let browser;
const failures = [];

try {
  browser = await chromium.launch();

  for (const skin of SKINS) {
    for (const vp of VIEWPORTS) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));

      // 主题键与 src/theme/themeEngine.ts 的 keys 一致
      await page.addInitScript(({ plugin, theme }) => {
        localStorage.setItem("pi-theme-plugin", plugin);
        localStorage.setItem("pi-theme", theme);
      }, skin);

      for (const route of ROUTES) {
        await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(550);

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const main = document.querySelector("main, #root");
          const rect = main ? main.getBoundingClientRect() : { height: 0 };
          return {
            overflowX: doc.scrollWidth - window.innerWidth,
            mainHeight: Math.round(rect.height),
          };
        });

        if (metrics.overflowX > 1) {
          failures.push(`[${skin.label}][${vp.name}] ${route} 横向溢出 ${metrics.overflowX}px`);
        }
        if (metrics.mainHeight < 200) {
          failures.push(`[${skin.label}][${vp.name}] ${route} 主容器高度异常塌陷 (${metrics.mainHeight}px)`);
        }
      }

      if (errors.length) {
        failures.push(`[${skin.label}][${vp.name}] JS 报错: ${errors.join(" | ")}`);
      }
      await page.close();
    }
  }
} finally {
  await browser?.close().catch(() => {});
}

if (failures.length) {
  console.error("✗ 终端巡检发现异常：\n" + failures.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log("✓ 终端巡检全部通过（暗/亮 1962 × 手机/桌面，0 溢出、0 塌陷、0 报错）");
