// P5 回收测试: 闲置后台会话被回收, 查看中的 / 正在跑的不被回收。
//
// 依赖服务器以小阈值启动: PI_MOBILE_REAP_IDLE_MS=4000 PI_MOBILE_REAP_INTERVAL_MS=1500。
// 流程: open A → open B(切走) → 等 ~8s(A 闲置超 4s, 回收器每 1.5s 跑) →
// 读服务器日志, 断言:
//   1. 出现 "[reap] 回收闲置后台会话: <A的文件名>"(A 被回收)。
//   2. B(查看中的)没被回收(日志里没有 B 的 reap 行)。
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { WebSocket } from "ws";

const PORT = process.env.PI_MOBILE_TEST_PORT || 4783;
const TOKEN = readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const LOG = process.env.PI_MOBILE_SRVLOG || "/tmp/pimobile-4783.log";
const A_DIR = "/tmp/pimult-reap-a";
const B_DIR = "/tmp/pimult-reap-b";
execSync(`mkdir -p ${A_DIR} ${B_DIR}`);

const fail = (m) => { console.error("FAIL —", m); process.exit(1); };
const timeout = setTimeout(() => fail("timeout"), 30000);
let step = "connect";
let aFile = null, bFile = null;

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);
ws.on("open", () => {
	ws.send(JSON.stringify({ type: "close" }));
	setTimeout(() => ws.send(JSON.stringify({ type: "open", cwd: A_DIR })), 400);
});
ws.on("message", (buf) => {
	const p = JSON.parse(buf.toString());
	if (step === "connect") { if (p.type === "hello") step = "await-a"; return; }
	if (step === "await-a") {
		if (p.type === "hello" && p.state?.open && p.state.cwd === A_DIR) {
			aFile = p.state.sessionFile;
			ws.send(JSON.stringify({ type: "open", cwd: B_DIR })); // 切走, A 变后台
			step = "await-b";
		}
		return;
	}
	if (step === "await-b") {
		if (p.type === "hello" && p.state?.open && p.state.cwd === B_DIR) {
			bFile = p.state.sessionFile;
			console.log("A 文件:", aFile.split("/").pop());
			console.log("B 文件:", bFile.split("/").pop());
			console.log("…等回收器回收闲置的 A(约 8s)…");
			step = "wait-reap";
			setTimeout(check, 8000);
		}
		return;
	}
});
function check() {
	try {
		const log = readFileSync(LOG, "utf8");
		const aBase = aFile.split("/").pop();
		const bBase = bFile.split("/").pop();
		const reapA = log.includes("回收闲置后台会话: " + aBase);
		const reapB = log.includes("回收闲置后台会话: " + bBase);
		if (!reapA) return fail("A 没被回收(闲置后台会话应被回收)。日志 reap 行:\n" + (log.split("\n").filter((l) => l.includes("reap")).join("\n") || "(无 reap 行)"));
		console.log("PASS 回收: 闲置后台会话 A 被回收");
		if (reapB) return fail("B(查看中的)被回收了(查看中的会话不该被回收)");
		console.log("PASS 回收: 查看中的 B 没被回收");
		ws.send(JSON.stringify({ type: "close" }));
		setTimeout(() => { clearTimeout(timeout); console.log("OK — 回收测试全过"); process.exit(0); }, 400);
	} catch (e) { fail(e.message); }
}
ws.on("error", (e) => fail("ws error: " + e.message));
