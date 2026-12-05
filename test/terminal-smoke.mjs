// 终端适配冒烟测试: terminal-start/view/close + terminals 推送 + permission-mode 广播。
import { readFileSync } from "node:fs";
import WebSocket from "ws";

const TOKEN = readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const PORT = process.env.TEST_PORT || "4780";
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);
let terminalId = null;
let phase = "boot"; // boot → await-view → closing → final
const ok = (msg) => console.log("✓", msg);
const fail = (msg) => { console.log("✗", msg); process.exit(1); };
const timer = setTimeout(() => fail("超时"), 30000);

ws.onmessage = (ev) => {
	const p = JSON.parse(ev.data);
	switch (p.type) {
		case "hello":
			// 只对第一个 hello 发 open(服务端对每个 open 都回 hello, 重发会死循环)。
			if (phase === "boot") {
				phase = "started";
				ws.send(JSON.stringify({ type: "open", cwd: "/tmp/pi-mobile-test" }));
				setTimeout(() => ws.send(JSON.stringify({ type: "terminal-start", name: "smoke", description: "smoke test terminal", command: "echo hello-terminal" })), 800);
			}
			break;
		case "permission-mode":
			ok("权限模式广播: " + p.mode);
			break;
		case "terminal-start-result":
			if (!p.ok) return fail("terminal-start: " + p.error);
			terminalId = p.id;
			ok(`terminal-start: id=${p.id.slice(0, 8)}… state=${p.state}`);
			phase = "await-view";
			setTimeout(() => ws.send(JSON.stringify({ type: "terminal-view", id: terminalId })), 1500);
			break;
		case "terminal-output": {
			if (phase !== "await-view") return;
			const has = (p.output || "").includes("hello-terminal");
			if (!has) return fail("terminal-view 输出缺标记: " + JSON.stringify(p.output).slice(0, 120));
			ok(`terminal-view: state=${p.state} commandState=${p.commandState} exitCode=${p.exitCode} 输出含标记`);
			phase = "closing";
			ws.send(JSON.stringify({ type: "terminal-close", id: terminalId }));
			break;
		}
		case "terminal-result":
			if (phase !== "closing") return;
			if (!p.ok) return fail("terminal-close: " + p.error);
			ok("terminal-close: ok");
			phase = "final";
			setTimeout(() => ws.send(JSON.stringify({ type: "terminals" })), 400);
			break;
		case "terminals": {
			if (phase !== "final") return;
			const mine = (p.terminals || []).find((t) => t.id === terminalId);
			if (mine && mine.state === "exited") {
				ok(`terminals 推送: 终端已退出 state=${mine.state} exitCode=${mine.exitCode}`);
				clearTimeout(timer);
				ws.close();
				process.exit(0);
			}
			break;
		}
		case "error":
			console.log("[error 消息]", p.message);
			break;
	}
};
ws.onerror = (e) => fail("WS 错误: " + e.message);