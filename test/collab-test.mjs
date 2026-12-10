// 验证 MobileCollaboration 的 WS 消息流(不需要真模型):
// 1. 开会话后收到 plan-state + permission-mode 广播
// 2. 发 plan-mode → 计划状态翻转
// 3. ui-select-answer 对不存在的对话框 → 报错
import WebSocket from "ws";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const TOKEN = readFileSync(join(homedir(), ".pi-mobile/token"), "utf8").trim();
const PORT = Number(process.env.PI_MOBILE_TEST_PORT || 4790);
const CWD = "/home/aldebaran/workspace/mobile-app";
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${encodeURIComponent(TOKEN)}`);

const got = { planState: 0, permMode: 0, shellTasks: 0, errors: [], tested: false };
const log = (line) => console.log(new Date().toISOString().slice(11, 19), line);

ws.on("open", () => {
  log("WS open, sending open");
  ws.send(JSON.stringify({ type: "open", cwd: CWD }));
});

ws.on("message", (raw) => {
  const msg = JSON.parse(String(raw));
  if (msg.type === "plan-state") { got.planState++; log(`plan-state #${got.planState}: active=${msg.active}`); }
  else if (msg.type === "permission-mode") { got.permMode++; log(`permission-mode: ${msg.mode}`); }
  else if (msg.type === "shell-tasks") { got.shellTasks++; log(`shell-tasks: ${msg.tasks.length} tasks`); }
  else if (msg.type === "error") { got.errors.push(msg.message); log("ERROR: " + msg.message); }
  else if (msg.type === "hello" && msg.state?.open === true && !got.tested) {
    // 只有 state.open===true 的 hello(会话已开)才触发测试; auto-hello(open:false)忽略。
    got.tested = true;
    log("session open confirmed, testing plan-mode toggle (state.open=" + msg.state.open + ")");
    ws.send(JSON.stringify({ type: "plan-mode" }));
    setTimeout(() => {
      log("sending bad ui-select-answer");
      ws.send(JSON.stringify({ type: "ui-select-answer", id: "no-such-id", value: "x" }));
      setTimeout(finish, 800);
    }, 800);
  }
});

function finish() {
  log("=== RESULT ===");
  log(`planState broadcasts: ${got.planState} (expect >= 2: initial + after toggle)`);
  log(`permMode broadcasts: ${got.permMode} (expect >= 1)`);
  log(`shellTasks broadcasts: ${got.shellTasks} (expect >= 1)`);
  log(`errors: ${JSON.stringify(got.errors)}`);
  const ok = got.planState >= 2 && got.permMode >= 1 && got.shellTasks >= 1 && got.errors.some((e) => e.includes("对话框"));
  log(ok ? "PASS ✓" : "FAIL ✗");
  ws.close();
  process.exit(ok ? 0 : 1);
}

ws.on("error", (e) => { log("WS error: " + e.message); process.exit(1); });
setTimeout(() => { log("TIMEOUT"); finish(); }, 15000);
