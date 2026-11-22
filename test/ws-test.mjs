// WS smoke test: open new session -> prompt with tool use -> resume old session.
import WebSocket from "ws";
import fs from "node:fs";

const TOKEN = fs.readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const TEST_PORT = process.env.PI_MOBILE_TEST_PORT || 4781;
const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}/ws?token=${TOKEN}`);
let step = "connect";
let agentEnds = 0;
const timeout = setTimeout(() => { console.error("TIMEOUT at step", step); process.exit(2); }, 180000);

ws.on("message", (raw) => {
	const p = JSON.parse(String(raw));
	switch (step) {
		case "connect":
			if (p.type !== "hello") return;
			console.log("[1] initial hello ok, models:", p.models?.length);
			fs.rmSync("/tmp/pi-mobile-test", { recursive: true, force: true });
			fs.mkdirSync("/tmp/pi-mobile-test");
			fs.writeFileSync("/tmp/pi-mobile-test/hello.txt", "pi-mobile test file\n");
			ws.send(JSON.stringify({ type: "open", cwd: "/tmp/pi-mobile-test" }));
			step = "opening";
			break;
		case "opening":
			if (p.type !== "hello") return;
			console.log("[2] session opened:", p.state.cwd, "model:", p.state.model?.id, "thinking:", p.state.thinkingLevel);
			ws.send(JSON.stringify({ type: "prompt", text: "用 bash 工具执行 ls -la,然后读取 hello.txt 并告诉我内容" }));
			step = "prompted";
			break;
		case "prompted":
			if (p.type === "event") {
				const t = p.event.type;
				if (t === "message_update" && p.event.assistantMessageEvent?.type === "text_delta") process.stdout.write(p.event.assistantMessageEvent.delta);
				else if (t === "message_update" && p.event.assistantMessageEvent?.type === "thinking_delta") process.stdout.write("·");
				else if (t === "tool_execution_start") console.log(`\n[tool:start ${p.event.toolName}]`);
				else if (t === "tool_execution_end") console.log(`\n[tool:end ${p.event.toolName} err=${p.event.isError}]`);
				else if (t === "queue_update") console.log("\n[queue]", JSON.stringify(p.event));
				else if (t === "entry_appended") console.log("\n[entry:", p.event.entry.type + "]");
				if (t === "agent_end") {
					agentEnds++;
					if (agentEnds === 1) {
						console.log("\n[3] agent run finished. Resuming old session…");
						ws.send(JSON.stringify({ type: "open", cwd: "/home/aldebaran/workspace/mobile-app", sessionFile: "/home/aldebaran/.pi/agent/sessions/--home-aldebaran-workspace-mobile-app--/2026-11-18T11-35-09-291Z_01a1ee70-72eb-72d7-b4b7-b6251a532d59.jsonl" }));
						step = "resuming";
					}
				}
			} else if (p.type === "error") {
				console.error("SERVER ERROR:", p.message);
				process.exit(1);
			}
			break;
		case "resuming":
			if (p.type === "hello") {
				const kinds = {};
				for (const h of p.history) kinds[h.kind] = (kinds[h.kind] || 0) + 1;
				console.log("[4] resumed. history kinds:", JSON.stringify(kinds), "total:", p.history.length, "cwd:", p.state.cwd);
				const lastUser = [...p.history].reverse().find((h) => h.kind === "user");
				console.log("    last user msg:", (lastUser?.text || "").slice(0, 60));
				console.log("OK — all steps passed");
				clearTimeout(timeout);
				// Close the session before exiting: a leftover open session on the
				// test server would make the next logic-test boot land on the chat
				// screen (hello with open=true) instead of home, timing out step 1.
				ws.close();
				fetch(`http://127.0.0.1:${TEST_PORT}/api/close?token=${TOKEN}`, { method: "POST" }).catch(() => {}).then(() => process.exit(0));
			} else if (p.type === "error") {
				console.error("SERVER ERROR:", p.message);
				process.exit(1);
			}
			break;
	}
	if (p.type === "error") { console.error("SERVER ERROR:", p.message); process.exit(1); }
});
ws.on("error", (e) => { console.error("WS ERROR", e.message); process.exit(1); });
