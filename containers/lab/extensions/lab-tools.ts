// Lab-only model tools: build the practice project, run its checks, take a mobile-width screenshot
// of the built page and let the model inspect that screenshot with the normal read tool. Everything
// runs inside the trial container on /workspace; no host path is reachable.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const WORKSPACE = "/workspace";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".txt": "text/plain" };

function postTraceEvent(payload: Record<string, unknown>): Promise<void> {
  return new Promise((resolve) => {
    try {
      const body = JSON.stringify(payload);
      const request = http.request({ host: "127.0.0.1", port: 18992, path: "/__lab_trace", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, timeout: 250 }, (response) => {
        response.resume();
        response.on("end", () => resolve());
      });
      request.on("timeout", () => { request.destroy(); resolve(); });
      request.on("error", () => resolve());
      request.end(body);
    } catch { resolve(); }
  });
}

function clip(text: string, max = 6000) {
  return text.length > max ? `${text.slice(0, max)}\n…（截断，全文 ${text.length} 字符）` : text;
}

function run(command: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const collect = (chunk: Buffer) => { output += chunk.toString("utf8"); if (output.length > 120_000) output = output.slice(-120_000); };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: null, output: `${output}\n${error.message}` }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, output }); });
  });
}

function findChrome(): string | undefined {
  const candidates = [process.env.PI_LAB_CHROME, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/chrome"].filter((item): item is string => !!item);
  return candidates.find((item) => existsSync(item));
}

function serveDist(dir: string): Promise<http.Server> {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const raw = decodeURIComponent((req.url ?? "/").split("?")[0]);
    const rel = raw === "/" ? "index.html" : raw.replace(/^\//, "");
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end(); return; }
    try {
      const data = readFileSync(file) as Buffer;
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "lab_build",
    description: "Build the frontend practice project in /workspace (npm run build). Returns the exit code and the build output tail.",
    parameters: { type: "object", properties: {}, required: [] },
    execute: async () => {
      const result = await run("npm", ["run", "build"], WORKSPACE, 90_000);
      const ok = result.code === 0 && existsSync(path.join(WORKSPACE, "dist/index.html"));
      return {
        content: [{ type: "text", text: `${ok ? "构建成功" : "构建失败"}（退出码 ${result.code}）\n${clip(result.output)}` }],
        details: { ok, exitCode: result.code },
      };
    },
  });

  pi.registerTool({
    name: "lab_check",
    description: "Run the frontend practice project's tests in /workspace (npm test). Returns pass/fail, exit code and the failure output.",
    parameters: { type: "object", properties: {}, required: [] },
    execute: async () => {
      const result = await run("npm", ["test"], WORKSPACE, 60_000);
      const ok = result.code === 0;
      return {
        content: [{ type: "text", text: `${ok ? "检查通过" : "检查失败"}（退出码 ${result.code}）\n${clip(result.output)}` }],
        details: { ok, exitCode: result.code },
      };
    },
  });

  pi.registerTool({
    name: "lab_screenshot",
    description: "Take a screenshot of the built page in /workspace/dist at the given viewport width, saving a PNG under /workspace/.lab/screenshots. Use read on the returned path to look at it.",
    parameters: {
      type: "object",
      properties: {
        width: { type: "number", description: "Viewport width in pixels (default 390)" },
        height: { type: "number", description: "Viewport height in pixels (default 820)" },
        page: { type: "string", description: "Page under dist to open (default index.html)" },
        name: { type: "string", description: "Output file name without extension (default screen)" },
      },
      required: [],
    },
    execute: async (_id: string, params: { width?: number; height?: number; page?: string; name?: string }) => {
      const width = Math.max(200, Math.min(1600, Math.round(Number(params.width ?? 390))));
      const height = Math.max(200, Math.min(2000, Math.round(Number(params.height ?? 820))));
      const page = String(params.page ?? "index.html").replace(/^\/+/, "");
      if (page.includes("..")) throw new Error("截图页面路径不能越界");
      const name = String(params.name ?? "screen").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "screen";
      const dist = path.join(WORKSPACE, "dist");
      if (!existsSync(path.join(dist, "index.html"))) throw new Error("还没有构建产物，请先运行 lab_build");
      const chrome = findChrome();
      if (!chrome) throw new Error("容器内没有可用的 Chromium 浏览器，无法截图");
      const outDir = path.join(WORKSPACE, ".lab", "screenshots");
      mkdirSync(outDir, { recursive: true });
      const out = path.join(outDir, `${name}.png`);
      const server = await serveDist(dist);
      const address = server.address();
      const port = typeof address === "string" || !address ? 0 : address.port;
      const child = spawn(chrome, [
        "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars",
        "--disable-background-networking", "--no-first-run", "--no-default-browser-check",
        `--user-data-dir=/tmp/lab-chrome-${Date.now()}`, `--window-size=${width},${height}`,
        `--screenshot=${out}`, `http://127.0.0.1:${port}/${page}`,
      ], { cwd: WORKSPACE, stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-4000); });
      child.stderr.on("data", (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-4000); });
      let exited = false;
      child.on("close", () => { exited = true; });
      try {
        let ok = false;
        for (let i = 0; i < 150; i++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (existsSync(out)) {
            const data = readFileSync(out);
            if (data.length > 100 && data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && data.subarray(-8).includes(Buffer.from("IEND"))) {
              await new Promise((resolve) => setTimeout(resolve, 150));
              ok = true;
              break;
            }
          }
          if (exited) break;
        }
        if (!ok) {
          const detail = output.trim().split("\n").slice(-8).join("\n");
          throw new Error(`截图失败（退出码 ${String((child as unknown as { exitCode?: number | null }).exitCode)}）：${clip(detail, 1200)}`);
        }
        child.kill("SIGKILL");
        const size = statSync(out).size;
        return {
          content: [{ type: "text", text: `已截图 ${width}×${height}：${out}（${size} 字节）。可用 read 工具查看这张图片。` }],
          details: { ok: true, path: out, width, height, size },
        };
      } finally {
        if (!exited) child.kill("SIGKILL");
        server.close();
      }
    },
  });

  pi.registerTool({
    name: "lab_read_image",
    description: "Read a screenshot PNG produced by lab_screenshot so you can look at it. Pass the path returned by lab_screenshot.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "Path of the screenshot under /workspace/.lab/screenshots" } },
      required: ["path"],
    },
    execute: async (_id: string, params: { path?: string }) => {
      const raw = String(params.path ?? "");
      const resolved = path.resolve(WORKSPACE, raw);
      const root = path.resolve(WORKSPACE, ".lab", "screenshots");
      if (!resolved.startsWith(root + path.sep)) throw new Error("只能读取 .lab/screenshots 里的截图");
      if (!existsSync(resolved)) throw new Error(`找不到图片：${raw}`);
      const data = readFileSync(resolved);
      if (data.length > 5 * 1024 * 1024) throw new Error("图片太大，无法直接查看");
      const mime = resolved.endsWith(".jpg") || resolved.endsWith(".jpeg") ? "image/jpeg" : "image/png";
      if (mime === "image/png" && data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("不是有效的 PNG 图片");
      return {
        content: [{ type: "text", text: `读取截图 ${resolved}（${data.length} 字节）` }, { type: "image", data: data.toString("base64"), mimeType: mime }],
        details: { ok: true, path: resolved, size: data.length, mimeType: mime },
      };
    },
  });

  pi.registerTool({
    name: "lab_ask_help",
    description: "Ask the human for help or approval. In an independent trial this is not answered and counts as not independently completed.",
    parameters: {
      type: "object",
      properties: { question: { type: "string", description: "What you need from the human" } },
      required: ["question"],
    },
    execute: async (_id: string, params: { question?: string }, _signal: unknown, _onUpdate: unknown, ctx: ExtensionContext) => {
      await postTraceEvent({ type: "waiting", reason: "ui-confirm", questionChars: String(params.question ?? "").length });
      const approved = await ctx.ui.confirm("实验求助", String(params.question ?? "需要人工协助"));
      return { content: [{ type: "text", text: approved ? "已获外援" : "未获外援" }], details: { helpRequested: true } };
    },
  });
}
