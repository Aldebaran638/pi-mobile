// Trusted in-container browser check: serves the built artifact on container loopback, drives a fresh
// headless Chromium over the DevTools protocol, measures visibility/overflow at 320/390/768, performs
// the question's key interaction and saves screenshots. Everything runs inside the disposable container.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
const dist = args.dist ?? "/workspace/dist";
const outFile = args.out ?? "/workspace/.check/result.json";
const shotsDir = args.shots ?? "/workspace/.check/shots";
const widths = (args.widths ?? "320,390,768").split(",").map(Number).filter((value) => Number.isInteger(value) && value >= 200);
const probe = args.probe ? JSON.parse(fs.readFileSync(args.probe, "utf8")) : [];
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function serveDir(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const raw = decodeURIComponent((req.url ?? "/").split("?")[0]);
    const rel = raw === "/" ? "index.html" : raw.replace(/^\//, "");
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end(); return; }
    try {
      const data = fs.readFileSync(file);
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
      res.end(data);
    } catch { res.writeHead(404).end("not found"); }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function findChrome() {
  return ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"].find((item) => fs.existsSync(item));
}

async function launchBrowser() {
  const chrome = findChrome();
  if (!chrome) throw new Error("检查器缺少 Chromium 浏览器");
  const profile = `/tmp/lab-check-chrome-${process.pid}`;
  const child = spawn(chrome, [
    "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars",
    "--disable-background-networking", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString("utf8")).slice(-2000); });
  const portFile = path.join(profile, "DevToolsActivePort");
  let port;
  for (let i = 0; i < 150; i++) {
    if (fs.existsSync(portFile)) {
      const first = fs.readFileSync(portFile, "utf8").split("\n")[0]?.trim();
      if (first && /^\d+$/.test(first)) { port = Number(first); break; }
    }
    if (child.exitCode !== null) throw new Error(`Chromium 提前退出：${stderr.slice(-400)}`);
    await sleep(100);
  }
  if (!port) throw new Error("Chromium 调试端口没有就绪");
  let target;
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = Array.isArray(list) ? list.find((item) => item.type === "page" && item.webSocketDebuggerUrl) : undefined;
      if (target) break;
    } catch { /* Not listening yet. */ }
    await sleep(100);
  }
  if (!target) throw new Error("Chromium 页面目标不可用");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("Chromium DevTools 连接失败")), { once: true });
  });
  let seq = 0;
  const pending = new Map();
  const pageErrors = [];
  socket.addEventListener("message", (event) => {
    let message;
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message ?? "DevTools 命令失败"));
      else entry.resolve(message.result ?? {});
    } else if (message.method === "Runtime.exceptionThrown") {
      const text = message.params?.exceptionDetails?.exception?.description ?? message.params?.exceptionDetails?.text ?? "页面异常";
      pageErrors.push(String(text).slice(0, 300));
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`DevTools 命令超时：${method}`)); }, 15_000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await send("Page.enable");
  await send("Runtime.enable");
  return {
    send, pageErrors,
    async evaluate(expression) {
      const response = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text ?? "页面脚本错误");
      return response.result?.value;
    },
    async viewport(width, height) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width <= 390 });
    },
    async navigate(url) {
      await send("Page.navigate", { url });
      for (let i = 0; i < 100; i++) {
        await sleep(100);
        try {
          const ready = await this.evaluate("document.readyState");
          if (ready === "complete") break;
        } catch { /* Navigation still replacing document. */ }
      }
      await sleep(350);
    },
    async screenshot(file) {
      const result = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(result.data, "base64"));
    },
    close() {
      try { socket.close(); } catch { /* Already closed. */ }
      try { child.kill("SIGKILL"); } catch { /* Already exited. */ }
    },
  };
}

async function main() {
  if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error("构建产物缺少 index.html");
  fs.mkdirSync(shotsDir, { recursive: true });
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const server = await serveDir(dist);
  const address = server.address();
  const port = typeof address === "string" || !address ? 0 : address.port;
  const url = `http://127.0.0.1:${port}/index.html`;
  const browser = await launchBrowser();
  const evidence = { screenshots: [] };
  try {
    const layout = {};
    for (const width of widths) {
      const height = width <= 320 ? 680 : width <= 390 ? 820 : 1024;
      await browser.viewport(width, height);
      await browser.navigate(url);
      const measure = await browser.evaluate(`(() => {
        const doc = document.documentElement;
        const body = document.body;
        const text = (body?.innerText ?? "").trim();
        const rect = body?.getBoundingClientRect();
        const style = body ? getComputedStyle(body) : null;
        return {
          visible: !!body && !!rect && rect.width > 0 && rect.height > 0 && text.length > 0 && !!style && style.visibility !== "hidden" && style.display !== "none",
          overflow: doc.scrollWidth - doc.clientWidth,
          textLength: text.length,
          title: document.title
        };
      })()`);
      const shotFile = path.join(shotsDir, `layout-${width}.png`);
      await browser.screenshot(shotFile);
      evidence.screenshots.push(`layout-${width}.png`);
      layout[String(width)] = { ...measure, screenshot: `layout-${width}.png` };
    }
    // Key interaction at mobile width, fresh page.
    await browser.viewport(390, 820);
    await browser.navigate(url);
    browser.pageErrors.length = 0;
    const steps = [];
    let interactionError;
    for (const step of probe) {
      try {
        if (step.type === "fill") {
          const result = await browser.evaluate(`(() => {
            const selector = ${JSON.stringify(step.selector ?? "input")};
            const value = ${JSON.stringify(step.value ?? "")};
            const elements = [...document.querySelectorAll(selector)];
            const visible = elements.find((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; });
            if (!visible) return { ok: false, error: "找不到可见的元素：" + selector };
            const proto = visible instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (setter) setter.call(visible, value); else visible.value = value;
            visible.dispatchEvent(new Event("input", { bubbles: true }));
            visible.dispatchEvent(new Event("change", { bubbles: true }));
            return { ok: true };
          })()`);
          if (!result?.ok) throw new Error(result?.error ?? "填写失败");
        } else if (step.type === "click") {
          const result = await browser.evaluate(`(() => {
            const selector = ${JSON.stringify(step.selector ?? "button")};
            const text = ${JSON.stringify(step.text ?? "")};
            const elements = [...document.querySelectorAll(selector)].filter((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; });
            const target = text ? elements.find((el) => (el.innerText || el.textContent || "").includes(text)) : elements[0];
            if (!target) return { ok: false, error: "找不到可点击的元素：" + selector + (text ? "（" + text + "）" : "") };
            target.click();
            return { ok: true };
          })()`);
          if (!result?.ok) throw new Error(result?.error ?? "点击失败");
        } else if (step.type === "expectText") {
          const text = await browser.evaluate("(document.body?.innerText ?? '')");
          const missing = (step.contains ?? []).filter((part) => !text.includes(part));
          const forbidden = (step.excludes ?? []).filter((part) => text.includes(part));
          const any = step.containsAny ?? [];
          if (missing.length) throw new Error(`页面缺少文字：${missing.join("、")}`);
          if (forbidden.length) throw new Error(`页面出现不应有的文字：${forbidden.join("、")}`);
          if (any.length && !any.some((part) => text.includes(part))) throw new Error(`页面缺少任一预期文字：${any.join(" / ")}`);
        } else {
          throw new Error(`未知交互步骤：${String(step.type)}`);
        }
        steps.push({ type: step.type, ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        steps.push({ type: step.type, ok: false, error: message });
        interactionError = message;
        break;
      }
      await sleep(120);
    }
    await browser.screenshot(path.join(shotsDir, "interaction-390.png"));
    evidence.screenshots.push("interaction-390.png");
    const result = {
      ok: true,
      layout: { widths: layout },
      interaction: {
        status: interactionError ? "failed" : "passed",
        steps,
        ...(interactionError ? { error: interactionError } : {}),
        screenshot: "interaction-390.png",
      },
      pageErrors: [...browser.pageErrors],
    };
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
  } finally {
    browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(2);
});
