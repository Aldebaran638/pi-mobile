// WS smoke test: open new session -> prompt with tool use -> resume old session.
import WebSocket from "ws";
import fs from "node:fs";

const TOKEN = fs.readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const TEST_PORT = process.env.PI_MOBILE_TEST_PORT || 4781;
const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}/ws?token=${TOKEN}`);
let step = "connect";
let agentEnds = 0;
let mainFile;
const timeout = setTimeout(() => { console.error("TIMEOUT at step", step); process.exit(2); }, 300000);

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
			mainFile = p.state.sessionFile;
			// 权限默认是 ask: 不先放开, bash 工具会一直等一个没人点的确认框。
			ws.send(JSON.stringify({ type: "permission-mode", mode: "allow" }));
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
						// 重开刚跑完的会话（不是用户自己的真实会话）：验证历史能重新载入。
						ws.send(JSON.stringify({ type: "open", cwd: "/tmp/pi-mobile-test", sessionFile: mainFile }));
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
				// [5] compaction E2E: 大夹具(>80k 字符, 启发式 chars/4 过 20k 门槛)
				//     真实压缩, 然后断言 compaction_end 之后的 state 广播必须
				//     compacting:false —— 回归: state() 在 pi 的 finally 清标志前
				//     同步读 isCompacting, stale 的 true 会让前端按钮永久闪烁。
				const fixDir = "/tmp/pi-mobile-test";
				const fixFile = fixDir + "/sessions/2026-11-21T08-00-00-000Z_00000000-0000-4000-8000-0000000000f5.jsonl";
				fs.mkdirSync(fixDir + "/sessions", { recursive: true });
				const nowC = new Date().toISOString();
				const linesC = [JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-0000000000f5", timestamp: nowC, cwd: fixDir })];
				let prevC = null;
				for (let i = 1; i <= 14; i++) {
					const uidC = "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
					const aidC = "00000000-0000-4000-8000-" + String(100 + i).padStart(12, "0");
					linesC.push(JSON.stringify({ type: "message", id: uidC, parentId: prevC, timestamp: nowC, message: { role: "user", content: [{ type: "text", text: "问题 " + i + "：请详细讨论分布式事务与两阶段提交的权衡。" }] } }));
					prevC = uidC;
					const para = "两阶段提交协议要求所有参与者先投票再提交，协调者在全部同意后进入提交阶段。它的优点是强一致性，缺点是在网络分区或协调者宕机时会阻塞整个资源，等待超时或人工介入。在移动应用的离线同步场景中，2PC 的阻塞特性会放大延迟，因此通常需要退而求其次，采用最终一致性加补偿事务的方案。";
					let replyC = "";
					while (replyC.length < 6000) replyC += para + " 第" + i + "段。";
					linesC.push(JSON.stringify({ type: "message", id: aidC, parentId: prevC, timestamp: nowC, message: { role: "assistant", content: [{ type: "text", text: replyC }], stopReason: "stop", usage: { input: 400, output: 40, cacheRead: 0, cacheWrite: 0, totalTokens: 440, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } }));
					prevC = aidC;
				}
				fs.writeFileSync(fixFile, linesC.join("\n") + "\n");
				ws.send(JSON.stringify({ type: "open", cwd: fixDir, sessionFile: fixFile }));
				step = "compact-opening";
			} else if (p.type === "error") {
				console.error("SERVER ERROR:", p.message);
				process.exit(1);
			}
			break;
		case "compact-opening":
			if (p.type === "hello") {
				console.log("[5] fixture session opened, sending compact");
				ws.send(JSON.stringify({ type: "compact" }));
				step = "compacting";
			} else if (p.type === "error") {
				console.error("SERVER ERROR:", p.message);
				process.exit(1);
			}
			break;
		case "compacting":
			if (p.type === "event") {
				const t = p.event.type;
				if (t === "compaction_start") console.log("[6] compaction_start");
				else if (t === "compaction_end") {
					if (p.event.aborted || p.event.errorMessage) { console.error("compaction failed/aborted:", p.event.errorMessage); process.exit(1); }
					const len = p.event.result?.summary?.length ?? 0;
					console.log("[7] compaction_end ok, summary chars:", len);
					if (len < 50) { console.error("summary too short"); process.exit(1); }
					step = "compacted-state";
				}
			} else if (p.type === "error") {
				console.error("SERVER ERROR:", p.message);
				process.exit(1);
			}
			break;
		case "compacted-state":
			// compaction_end 之后服务器必须广播一次 state(compacting:false);
			// 若先收到 stale 的 compacting:true 就是按钮永久闪烁的 bug 复现。
			if (p.type === "state") {
				if (p.compacting !== false) { console.error("STALE compacting state after compaction_end:", p.compacting); process.exit(1); }
				console.log("[8] post-compaction state compacting:false ✓");
				console.log("OK — all steps passed");
				clearTimeout(timeout);
				// Close before exit: a leftover open session would make the next
				// boot land on the chat screen instead of home.
				ws.close();
				fetch(`http://127.0.0.1:${TEST_PORT}/api/close?token=${TOKEN}`, { method: "POST" }).catch(() => {}).then(() => process.exit(0));
			}
			break;
	}
	if (p.type === "error") { console.error("SERVER ERROR:", p.message); process.exit(1); }
});
ws.on("error", (e) => { console.error("WS ERROR", e.message); process.exit(1); });
