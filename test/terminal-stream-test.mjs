// 后台终端弹层的服务端契约测试(真 PTY, 需要 run-test.sh 起好的测试服务)。
// 覆盖: terminal-start → terminal-subscribe(首帧全量) → terminal-input(输入生效)
//      → terminal-signal(SIGINT 生效) → terminal-unsubscribe(停流)。
// 运行: PI_MOBILE_TEST_PORT=4785 node test/terminal-stream-test.mjs
import WebSocket from "ws";
import fs from "node:fs";

const TOKEN = fs.readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const PORT = process.env.PI_MOBILE_TEST_PORT || 4781;
const CWD = "/tmp/pi-term-stream-test";

const results = [];
const check = (name, ok, extra) => { results.push([name, !!ok]); console.log((ok ? "PASS" : "FAIL"), name, extra ?? ""); };

fs.rmSync(CWD, { recursive: true, force: true });
fs.mkdirSync(CWD, { recursive: true });

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);
const got = [];
let step = "connect";
const waitFor = (pred, label, ms = 40000) => new Promise((res, rej) => {
	const t0 = Date.now();
	const iv = setInterval(() => {
		const hit = got.find(pred);
		if (hit) { clearInterval(iv); res(hit); }
		else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error("timeout waiting for " + label)); }
	}, 60);
});

ws.on("message", (raw) => {
	const p = JSON.parse(String(raw));
	got.push(p);
	if (step === "connect" && p.type === "hello") {
		step = "opening";
		ws.send(JSON.stringify({ type: "open", cwd: CWD }));
	} else if (step === "opening" && p.type === "hello") {
		step = "start";
		ws.send(JSON.stringify({ type: "terminal-start", name: "e2e", description: "端到端验证", command: "echo TERM_E2E_OK" }));
	}
});
const guard = setTimeout(() => { console.log("FAIL 超时: " + step); process.exit(1); }, 180000);

await new Promise((r) => ws.on("open", r));

const started = await waitFor((m) => m.type === "terminal-start-result", "terminal-start-result");
check("terminal-start 成功", started.ok === true, JSON.stringify({ ok: started.ok, state: started.state }));
const id = started.id;
if (!id) { clearTimeout(guard); process.exit(1); }

ws.send(JSON.stringify({ type: "terminal-subscribe", id }));
const first = await waitFor((m) => m.type === "terminal-data" && m.id === id, "terminal-data 首帧", 20000);
check("订阅后收到首帧全量(reset)", typeof first.text === "string" && first.reset === true, `${(first.text || "").length} bytes`);
check("首帧带终端状态", typeof first.state === "string", String(first.state));

ws.send(JSON.stringify({ type: "terminal-input", id, data: "echo INPUT_MARK_42\n" }));
const echoed = await waitFor((m) => m.type === "terminal-data" && m.id === id && String(m.text || "").includes("INPUT_MARK_42"), "输入回显");
check("terminal-input 写入并回显", !!echoed);

// 颜色码必须能穿过宿主进程到达客户端；带色文字被拆帧时，拼起来才能判定。
ws.send(JSON.stringify({ type: "terminal-input", id, data: "printf '\\033[31mRED\\033[0m__COLOR__\\n'\n" }));
await waitFor((m) => m.type === "terminal-data" && m.id === id && String(m.text || "").includes("__COLOR__"), "颜色输出");
const coloredText = got.filter((m) => m.type === "terminal-data" && m.id === id).map((m) => String(m.text || "")).join("");
check("终端输出保留颜色码", coloredText.includes("\u001b[31mRED\u001b[0m"), JSON.stringify(coloredText.slice(-40)));

ws.send(JSON.stringify({ type: "terminal-input", id, data: "sleep 20\n" }));
await new Promise((r) => setTimeout(r, 700));
ws.send(JSON.stringify({ type: "terminal-signal", id, signal: "SIGINT" }));
const sig = await waitFor((m) => m.type === "terminal-data" && m.id === id && /Interrupt|\^C/.test(String(m.text || "")), "SIGINT 回显");
check("terminal-signal(SIGINT) 生效", !!sig);

// 自然退出：终端一退出就从列表移除，不再在前端占位（列表里不该出现已退出的壳）。
ws.send(JSON.stringify({ type: "terminal-start", name: "exit-e2e", description: "自然退出", command: "echo READY" }));
const secondStarted = await waitFor((m) => m.type === "terminal-start-result" && m.id && m.id !== id, "第二个终端", 20000);
ws.send(JSON.stringify({ type: "terminal-input", id: secondStarted.id, data: "exit 3\n" }));
const removed = await waitFor((m) => m.type === "terminals" && Array.isArray(m.terminals) && !m.terminals.some((item) => item.id === secondStarted.id), "terminals 移除", 20000);
check("终端自然退出后从列表移除", !!removed);

ws.send(JSON.stringify({ type: "terminal-unsubscribe", id }));
await new Promise((r) => setTimeout(r, 400));
const before = got.filter((m) => m.type === "terminal-data").length;
ws.send(JSON.stringify({ type: "terminal-close", id }));
await new Promise((r) => setTimeout(r, 1500));
const after = got.filter((m) => m.type === "terminal-data").length;
check("取消订阅后停止推流", before === after, `${before} -> ${after}`);

ws.send(JSON.stringify({ type: "close" }));
clearTimeout(guard);
await new Promise((r) => setTimeout(r, 300));
ws.close();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);