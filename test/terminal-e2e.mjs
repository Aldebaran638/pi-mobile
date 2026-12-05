// 真实 e2e: 模型通过 tool_use 走 terminal.open/execute/read/close 全链路。
import { readFileSync } from "node:fs";
import WebSocket from "ws";

const TOKEN = readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const ws = new WebSocket(`ws://127.0.0.1:${process.env.TEST_PORT || 4780}/ws?token=${TOKEN}`);
let sawTool = [];
let finalText = "";
let permCount = 0;
const timer = setTimeout(() => { console.log("✗ 超时, 权限模式广播总数:", permCount, "工具:", sawTool.join(",") || "无"); process.exit(1); }, 600000);

let opened = false;
ws.onmessage = (ev) => {
	const p = JSON.parse(ev.data);
	if (p.type === "hello") {
		// 只对第一个 hello 发 open: 服务端对每个 open 都回 hello, 无条件重发会死循环。
		if (opened) return;
		opened = true;
		ws.send(JSON.stringify({ type: "open", cwd: "/tmp/pi-mobile-test" }));
		setTimeout(() => {
			ws.send(JSON.stringify({ type: "permission-mode", mode: "allow" }));
			setTimeout(() => ws.send(JSON.stringify({
				type: "prompt",
				text: "依次做四件事: 1) 用 terminal.open 打开终端, name 填 e2e-test, description 填 e2e 验证; 2) 用 terminal.execute 在该终端执行 echo e2e-ok-42; 3) 命令完成后用 terminal.read 读取输出; 4) 用 terminal.close 关闭终端。最后只回复一行: 输出是 <你读到的内容>",
			})), 500);
		}, 800);
		return;
	}
	if (p.type === "permission-mode") { permCount++; if (permCount <= 3) console.log("✓ 权限模式广播 #" + permCount + ":", p.mode); return; }
	// 工具调用事件: 模型走 tool_use 包装工具, action 在 args.action 里(如 terminal.open);
	// 也兼容未来直接把 terminal.* 暴露为独立工具的情况。
	if (p.type === "event") {
		const e = p.event;
		const action = e.args?.action;
		const toolLabel = String(e.toolName || "").startsWith("terminal") ? e.toolName : (typeof action === "string" && action.startsWith("terminal") ? action : null);
		if (e.type === "tool_execution_start" && toolLabel) {
			sawTool.push(toolLabel);
			console.log("✓ 模型调用:", toolLabel, JSON.stringify(e.args).slice(0, 80));
		}
		if (e.type === "message_end" && e.message?.role === "assistant") {
			const m = e.message;
			const text = typeof m.text === "string" ? m.text : Array.isArray(m.content) ? m.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") : "";
			if (text.trim()) finalText = text.trim();
		}
		if (e.type === "agent_settled") {
			console.log("权限模式广播总数:", permCount);
			console.log("最终回复:", finalText.slice(0, 200));
			const full = sawTool.includes("terminal.open") && sawTool.includes("terminal.execute") && sawTool.includes("terminal.read") && sawTool.includes("terminal.close") && finalText.includes("e2e-ok-42");
			console.log(full ? "✓ E2E 通过" : "✗ E2E 未完全通过 (工具: " + sawTool.join(",") + ")");
			clearTimeout(timer);
			process.exit(full ? 0 : 1);
		}
		return;
	}
	if (p.type === "error") console.log("[error]", p.message);
};
ws.onerror = (e) => { console.log("✗ WS 错误", e.message); process.exit(1); };