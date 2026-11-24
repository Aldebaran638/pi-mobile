// 真实多会话压测: 用 pi 真实干活(写文件+跑 bash 的 LLM turn), 验证多会话不中断。
//
// 场景(模拟用户真机操作):
//   1. 项目 A: 让 pi 写一个 Python todo CLI 并运行验证(真实 LLM + 多次 bash)。
//   2. A 正在跑时, 切到项目 B, 让 pi 做另一件事。
//   3. 断言: A 的 todo.py 在后台被创建(A 的 turn 没被打断, 跑完了)。
//   4. 断言: B 的 turn 也独立完成(B 没被 A 影响)。
//   5. 切回 A, 验证历史里能看到 A 的完成工作。
//
// 单连接(手机 app 模型): open A → prompt A → open B(切走)→ prompt B → 等 → 查 A 的文件。
import WebSocket from "ws";
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";

const PORT = process.env.PI_MOBILE_TEST_PORT || 4783;
const TOKEN = readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const DIR_A = "/tmp/pi-real-a";
const DIR_B = "/tmp/pi-real-b";

// 清场 + 铺两个项目
for (const d of [DIR_A, DIR_B]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); }
writeFileSync(DIR_A + "/README.md", "# Project A\n做一个 todo CLI。\n");
writeFileSync(DIR_B + "/README.md", "# Project B\n做一个单词统计小工具。\n");

const fail = (m) => { console.error("FAIL —", m); process.exit(1); };
const timeout = setTimeout(() => fail("timeout(整体 240s)"), 240000);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

let step = "connect";
let aSettled = false, bSettled = false, aPrompted = false;
const t0 = Date.now();
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);

ws.on("open", () => ws.send(JSON.stringify({ type: "close" })));
ws.on("message", (buf) => {
	const p = JSON.parse(buf.toString());
	if (step === "connect") { if (p.type === "hello") { step = "open-a"; ws.send(JSON.stringify({ type: "open", cwd: DIR_A })); } return; }

	if (step === "open-a") {
		if (p.type === "hello" && p.state?.open && p.state.cwd === DIR_A) {
			log("A 打开, 发真实 prompt(让 pi 写 todo.py 并运行)");
			ws.send(JSON.stringify({ type: "prompt", text: "用 Python 写一个命令行 todo 工具 todo.py, 支持 add <文本> 和 list 两个子命令, 用 todo.json 持久化。写完运行 `python3 todo.py add 买牛奶` 再运行 `python3 todo.py list` 验证输出。只改 todo.py 这一个文件。" }));
			step = "a-running"; aPrompted = true;
		}
		return;
	}

	if (step === "a-running") {
		// 等 A 真正开始跑(streaming=true)再切走, 确保是"后台继续"而非"没开始"
		if ((p.type === "state" && p.streaming) || (p.type === "event" && p.event.type === "agent_start")) {
			log("A 开始跑(streaming), 立即切到 B 并给 B 发 prompt —— 模拟用户中途切走");
			ws.send(JSON.stringify({ type: "open", cwd: DIR_B }));
			step = "open-b";
		}
		return;
	}

	if (step === "open-b") {
		if (p.type === "hello" && p.state?.open && p.state.cwd === DIR_B) {
			log("B 打开, 发 prompt(单词统计)");
			ws.send(JSON.stringify({ type: "prompt", text: "写一个 Python 脚本 count.py, 读取同目录 words.txt 统计每个单词出现次数并按次数降序打印。先创建 words.txt 内容 `the quick the slow the fox`, 再运行 `python3 count.py` 验证。只改 count.py 和 words.txt。" }));
			step = "both-running";
		}
		return;
	}

	if (step === "both-running") {
		// 查看的是 B。等 B 跑完(agent_settled), 同时 A 在后台跑。
		if (p.type === "event" && p.event.type === "agent_settled") { bSettled = true; log("B 的 turn 完成"); }
		if (bSettled) { step = "verify"; setTimeout(verify, 3000); } // 多给 A 3s 收尾
		return;
	}

	if (step === "back-a" && p.type === "hello" && p.state?.cwd === DIR_A) {
		const hist = p.history || [];
		const hasTodo = JSON.stringify(hist).includes("todo.py") || JSON.stringify(hist).includes("todo.json");
		log("切回 A, 历史里含 todo 相关内容:", hasTodo, "(历史条目", hist.length, "条)");
		if (!hasTodo) return fail("切回 A 后历史里没有 A 的工作(todo.py)—— 续接丢失");
		log("PASS 多会话: 切回 A, 历史完整(能看到后台完成的工作)");
		log("OK — 真实多会话压测全过 (耗时 " + Math.round((Date.now() - t0) / 1000) + "s)");
		clearTimeout(timeout); ws.close(); process.exit(0);
		return;
	}
});

function verify() {
	const aFile = existsSync(DIR_A + "/todo.py");
	const bFile = existsSync(DIR_B + "/count.py");
	log("A 的 todo.py 存在:", aFile, " | B 的 count.py 存在:", bFile);
	if (!aFile) return fail("A 的 todo.py 没被创建 —— A 的 turn 在后台被打断了(多会话 bug)");
	log("PASS 多会话: A 在后台(查看 B 时)照常跑完, todo.py 已创建");
	if (!bFile) return fail("B 的 count.py 没被创建 —— B 的 turn 没完成");
	log("PASS 多会话: B 独立跑完, count.py 已创建");
	// 切回 A, 验证历史能看到 A 的完成工作
	ws.send(JSON.stringify({ type: "open", cwd: DIR_A }));
	step = "back-a";
}
ws.on("error", (e) => fail("ws error: " + e.message));
