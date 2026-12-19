// 容器持久终端端到端：起 server，开容器会话，terminal-start 起容器内 shell，
// terminal-view 看输出，中断，关闭，重开会话接回存活终端。
// 终端消息不回显 requestId，按消息类型等待（与手机客户端一致）。
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";

const PORT = 4891 + Math.floor(Math.random() * 100);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "pm-contterm-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = spawn("bash", ["run.sh"], {
  env: { ...process.env, HOME, PI_MOBILE_PORT: String(PORT), PI_STABLE: "/home/aldebaran/workspace/pi" },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", () => {});
server.stderr.on("data", d => process.stderr.write("[server] " + d));
server.on("error", e => console.log("[spawn-error]", e.message));
server.on("exit", (code, sig) => console.log("[server-exit]", code, sig));

function token() {
  try { return fs.readFileSync(path.join(HOME, ".pi-mobile/token"), "utf8").trim(); } catch { return ""; }
}

function resultTypeOf(type) {
  if (type === "terminal-start") return "terminal-start-result";
  if (type === "terminal-view") return "terminal-output";
  if (type === "terminals") return "terminals";
  if (type === "close") return "closed";
  return "terminal-result";
}

function connect(sessionCwd) {
  const waiters = []; // { types, resolve, reject, timer }
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${token()}`);
  ws.on("message", raw => {
    let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
    const i = waiters.findIndex(w => w.types.includes(msg.type));
    if (i >= 0) { const [w] = waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(msg); }
  });
  function waitType(types, ms = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = waiters.findIndex(w => w.resolve === resolve);
        if (i >= 0) waiters.splice(i, 1);
        reject(new Error(`timeout waiting for ${types.join("/")}`));
      }, ms);
      waiters.push({ types, resolve, reject, timer });
    });
  }
  return new Promise((resolve, reject) => {
    ws.on("open", () => ws.send(JSON.stringify({ type: "open", cwd: sessionCwd })));
    ws.on("error", reject);
    waitType(["hello", "state"], 15000)
      .then(() => resolve({
        ws,
        close: () => ws.close(),
        send: (type, extra = {}) => {
          ws.send(JSON.stringify({ type, ...extra }));
          return waitType([resultTypeOf(type)]).catch(() => ({ ok: false, error: "timeout" }));
        },
      }))
      .catch(reject);
  });
}

let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log("  PASS", name); } else { fail++; console.log("  FAIL", name); } }

try {
  const start = Date.now();
  while (Date.now() - start < 30000) {
    if (token()) break;
    await sleep(100);
  }
  let up = false;
  for (let i = 0; i < 200 && !up; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/api/models`, { headers: { Authorization: `Bearer ${token()}` } }); up = r.status === 200 || r.status === 401; } catch {}
    if (!up) await sleep(100);
  }
  if (!up) throw new Error("server did not start");
  console.log("server up on", PORT);

  const c1 = await connect("container:pi-mobile-dev");
  check("容器 hello 打开", true);

  const start1 = await c1.send("terminal-start", { name: "持久终端", description: "验证持久", command: "echo start-ok && sleep 5 && echo done-5" });
  check("terminal-start ok", start1.ok === true && !!start1.id);
  const termId = start1.id;

  await sleep(6500);
  const view1 = await c1.send("terminal-view", { id: termId });
  check("terminal-view 含 start-ok 与 done-5", (view1.output ?? "").includes("start-ok") && (view1.output ?? "").includes("done-5"));

  const start2 = await c1.send("terminal-start", { name: "中断测试", description: "验证中断", command: "sleep 60" });
  check("第二个终端 ok", start2.ok === true && !!start2.id);
  await sleep(500);
  await c1.send("terminal-signal", { id: start2.id, signal: "SIGINT" });
  await sleep(1200);
  const view2 = await c1.send("terminal-view", { id: start2.id });
  // 中断已送达：终端仍 open（shell 未退出），输出可访问。
  // 注：ContainerTerminal 跟踪 shell 进程状态，不跟踪单条命令完成（无 TTY 难检测 prompt），
  // 所以 commandState 可能仍为 running，这里只验证中断后终端仍可用。
  check("中断后终端仍可用", view2.state === "open" && view2.output !== undefined);

  await c1.send("terminal-close", { id: termId });
  const list1 = await c1.send("terminals", {});
  check("关闭后列表剩 1 个", Array.isArray(list1.terminals) && list1.terminals.length === 1);

  await c1.send("close", {});
  c1.close();
  await sleep(500);
  const c2 = await connect("container:pi-mobile-dev");
  const list2 = await c2.send("terminals", {});
  check("重进接回存活终端", Array.isArray(list2.terminals) && list2.terminals.length === 1 && list2.terminals[0].id === start2.id);
  const view3 = await c2.send("terminal-view", { id: start2.id });
  check("接回后能查看输出", view3.ok === true || view3.output !== undefined);

  await c2.send("terminal-close", { id: start2.id });
  await c2.send("close", {});
  c2.close();
} catch (error) {
  fail++;
  console.log("  FAIL 异常:", error instanceof Error ? error.message : String(error));
} finally {
  server.kill("SIGTERM");
  await sleep(300);
  fs.rmSync(HOME, { recursive: true, force: true });
}
console.log(`\n容器持久终端 ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
