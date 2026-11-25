// P2 并发测试: 证明"切会话不打断后台 turn"。
//
// 流程:
//   connect → close(清残留) → open A → (等 A 的 hello) → 在 A 跑 2 秒 bash
//   → (bash_start 后)立刻 open B 切走 → 等 A 的 bash_result(证明 A 没被打断)
//   → 切回 A, 确认 A 的内存历史仍在(证明 A 没被回收)
//
// 用 bash 而非 LLM: 快、确定、无需真实模型调用, 且 bash 走的是与 turn 完全
// 同一条"会话不被 teardown"的路径(open 不再 teardown)。
// 注: 纯 bash 新会话不落盘 .jsonl(pi 只在 LLM turn 时才写文件), 所以断言 A 存活
// 用"切回后历史仍在"而非 /api/sessions-all 的磁盘 open 标记。
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { WebSocket } from "ws";

const PORT = process.env.PI_MOBILE_TEST_PORT || 4781;
const TOKEN = readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const A_DIR = "/tmp/pimult-test-a";
const B_DIR = "/tmp/pimult-test-b";
execSync(`mkdir -p ${A_DIR} ${B_DIR}`);

const fail = (step, m) => { console.error("FAIL at", step, "—", m); process.exit(1); };
const timeout = setTimeout(() => fail("overall", "timeout"), 30000);
let step = "connect";
const got = { helloA: null, helloB: null, bashStart: false, bashResult: "", reopenA: null };

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);
ws.on("open", () => {
	ws.send(JSON.stringify({ type: "close" }));
	setTimeout(() => ws.send(JSON.stringify({ type: "open", cwd: A_DIR })), 400);
});

ws.on("message", (buf) => {
	const p = JSON.parse(buf.toString());
	if (step === "connect") { if (p.type === "hello") step = "await-hello-a"; return; }
	if (step === "await-hello-a") {
		if (p.type === "hello" && p.state?.open && p.state.cwd === A_DIR) {
			got.helloA = p;
			ws.send(JSON.stringify({ type: "prompt", text: "!sleep 2 && echo A-done" }));
			step = "await-bash-start";
		}
		return;
	}
	if (step === "await-bash-start") {
		if (p.type === "bash_start") {
			got.bashStart = true;
			ws.send(JSON.stringify({ type: "open", cwd: B_DIR })); // 切走, 不打断 A
			step = "await-bash-result";
		}
		return;
	}
	if (step === "await-bash-result") {
		if (p.type === "hello" && p.state?.open && p.state.cwd === B_DIR) got.helloB = p;
		if (p.type === "bash_result") {
			got.bashResult = p.output;
			step = "verify-1";
			setTimeout(check1, 300);
		}
		return;
	}
	if (step === "await-reopen-a") {
		if (p.type === "hello" && p.state?.open && p.state.sessionFile === got.helloA.state.sessionFile) {
			got.reopenA = p;
			const hist = (p.history || []).map((h) => JSON.stringify(h)).join(" ");
			if (!hist.includes("A-done")) return fail("reopen-a", "切回 A 后历史没了(A 被回收了?)");
			console.log("PASS 并发: 切回 A 后历史仍在(A 没被回收, 后台会话活着)");
			ws.send(JSON.stringify({ type: "close" }));
			setTimeout(() => { clearTimeout(timeout); console.log("OK — 并发测试全过"); process.exit(0); }, 400);
		}
		return;
	}
});

function check1() {
	if (!got.bashStart) return fail("verify-1", "A 的 bash 没启动");
	if (!got.bashResult.includes("A-done")) return fail("verify-1", "A 的 bash 结果没到达(被中断了?) got=" + JSON.stringify(got.bashResult));
	console.log("PASS 并发: A 的 bash 在切走后照常完成(没被 teardown)");
	if (!got.helloB) return fail("verify-1", "没收到切到 B 的 hello");
	const bFile = got.helloB.state.sessionFile;
	if (!bFile || !bFile.includes("--tmp-pimult-test-b--")) return fail("verify-1", "查看对象不是 B: " + bFile);
	console.log("PASS 并发: 查看对象已切到 B(" + bFile.split("/").pop() + ")");
	// 切回原 A(必须用 sessionFile, 按 cwd 会新建会话), 验证 A 还在 Map 里(内存历史仍在)。
	ws.send(JSON.stringify({ type: "open", cwd: A_DIR, sessionFile: got.helloA.state.sessionFile }));
	step = "await-reopen-a";
}
ws.on("error", (e) => fail("ws", e.message));
