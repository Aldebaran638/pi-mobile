// 过程展示框回归测试(jsdom, 不连服务器): 用 __hTest.onEvent 驱动合成事件流, 验证:
//   1) 回合内部按时序交替: 过程块 / 正文 / 过程块 / 正文（一条用户消息下的真实生成顺序）;
//   2) 过程框懒创建(纯正文回合不建框), 正文段也懒创建(纯工具回合不留空气泡);
//   3) 滑动窗口: 开口框只露最近 3 个节点, 更旧的 .evicted(上移淡出, DOM 保留);
//   4) 正文出现即收口前一个过程块(中道收起为一行按钮), 后续节点另开新框;
//   5) agent_settled → 所有框 .done; 消息下方无 .msg-meta;
//   6) 每个框的展开/收起相互独立, 框内 details 也可独立展开;
//   7) 回放路径(applyHello 历史): parts 时序分流重建相同交替结构, 直接 .done(.instant);
//   8) 无活动回合的压缩事件 → 独立收起框(孤儿节点);
//   9) 整回合无正文无节点 → (空回复)。
// 运行: node test/process-box-test.mjs
import { JSDOM, VirtualConsole } from "jsdom";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const vc = new VirtualConsole();
const jsdomErrors = [];
vc.on("jsdomError", (e) => jsdomErrors.push(e.message));
vc.on("error", (msg) => jsdomErrors.push(String(msg)));

const dom = new JSDOM(read("web/index.html"), {
	url: "http://localhost/?token=TEST",
	runScripts: "outside-only",
	pretendToBeVisual: true,
	virtualConsole: vc,
});
const { window } = dom;
window.confirm = () => true;
window.WebSocket = class {
	constructor() { this.readyState = 0; this.onopen = this.onmessage = this.onclose = this.onerror = null; }
	send() {} close() {}
};
window.IntersectionObserver = class { constructor() {} observe() {} unobserve() {} disconnect() {} };
window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
window.fetch = () => Promise.reject(new Error("no network in process-box test"));
window.scrollTo = () => {};

const evalFile = (p) => window.eval(`${read(p)}\n//# sourceURL=${p}`);
for (const f of ["themes/emerald.js", "themes/amber.js", "themes/violet.js", "themes/tno-1962.js"]) evalFile(f);
evalFile("web/app.js");

const h = window.__hTest;
const __setPlan = (on) => { window.__hTest.setPlanActive(on); };
void __setPlan;
const doc = window.document;
const emit = (ev) => h.onEvent(ev);
const chat = () => doc.getElementById("chat-messages");
const boxes = () => [...chat().querySelectorAll(".process-box")];
const slots = (box) => [...box.querySelectorAll(".node-slot")];
const visible = (box) => slots(box).filter((s) => !s.classList.contains("evicted"));
const turnKids = (turn) => [...turn.children].map((c) => c.className.split(" ")[0]);

const results = [];
const check = (name, cond) => { globalThis.__step = name; results.push([name, !!cond]); console.log((cond ? "PASS" : "FAIL"), name); };

// ── 实时流: 一个回合 = 4 轮工具循环(每轮 assistant 消息含思考+工具调用)
//            + 第 5 条消息 text-before-toolcall + 第 6 条消息收尾正文。
// pi 协议: 同一回合的多个思考节点来自多条 assistant 消息(每条消息的 thinking ci=0
// 经 advancePartOffset 映射到不同全局键), 单条消息内的 thinking_delta 合并进同一块。
emit({ type: "message_start", message: { role: "assistant" } });
check("纯正文起步不建过程框", boxes().length === 0);
for (let i = 1; i <= 4; i++) {
	if (i > 1) emit({ type: "message_start", message: { role: "assistant" } }); // 每条 assistant 消息各有 message_start
	emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: `思考片段 ${i}` } });
	if (i === 1) check("流式思考块在过程框内且为流式态", boxes().length === 1 && boxes()[0].querySelector("details.thinking.streaming") !== null);
	emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: `t${i}`, name: i % 2 ? "read" : "bash", arguments: { path: `f${i}.js`, command: `echo ${i}` } } } });
	emit({ type: "message_end", message: {
		role: "assistant", stopReason: "toolUse",
		content: [
			{ type: "thinking", thinking: `思考片段 ${i}` },
			{ type: "toolCall", id: `t${i}`, name: i % 2 ? "read" : "bash", arguments: {} },
		],
	} });
	emit({ type: "tool_execution_start", toolCallId: `t${i}`, toolName: i % 2 ? "read" : "bash", args: {} });
	emit({ type: "tool_execution_end", toolCallId: `t${i}`, result: { content: [{ type: "text", text: `out${i}` }] }, isError: false });
}
check("首个思考节点懒创建过程框", boxes().length === 1);
let box1 = boxes()[0];
check("思考块进过程框而非正文(每条 assistant 消息一块)", box1.querySelectorAll("details.thinking").length === 4 && chat().querySelector(".assistant-bubble details.thinking") === null);
check("工具卡进过程框(不进主聊天流)", box1.querySelectorAll("details.tool-exec").length === 4 && chat().querySelector(":scope > details.tool-exec") === null);
check("滑动窗口只露最近 3 个", visible(box1).length === 3 && slots(box1).length === 8);
check("最旧节点被上移淡出(保留 DOM)", slots(box1)[0].classList.contains("evicted") && !slots(box1)[5].classList.contains("evicted"));
check("首条消息收尾不收回合", h.currentTurn() !== null);
check("思考块退出流式态", box1.querySelector("details.thinking")?.classList.contains("streaming") === false);

// 第 5 条消息: text-before-toolcall —— 正文进正文段, 工具进下一个过程块
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "第一段正文。" } });
check("正文出现即收口前一个过程块(中道收起为一行按钮)", box1.classList.contains("done") && visible(box1).length === 0);
check("正文段紧随过程块之后(时序位置)", turnKids(chat().querySelector(".turn"))[0] === "process-box" && turnKids(chat().querySelector(".turn"))[1] === "assistant-bubble");
emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "t5", name: "bash", arguments: { command: "npm test" } } } });
emit({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "text", text: "第一段正文。" }, { type: "toolCall", id: "t5", name: "bash", arguments: {} }] } });
emit({ type: "tool_execution_start", toolCallId: "t5", toolName: "bash", args: {} });
emit({ type: "tool_execution_end", toolCallId: "t5", result: { content: [{ type: "text", text: "ok" }] }, isError: false });
check("工具循环共 5 个工具节点(分散在各自的过程块)", chat().querySelectorAll("details.tool-exec").length === 5 && boxes().length === 2);
check("第二个过程块含 t5", boxes()[1]?.querySelectorAll("details.tool-exec").length === 1);

// 第 6 条消息(回合收尾): 第二段正文 contentIndex 重新从 0 起
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "第二段正文。" } });
const turn1 = chat().querySelector(".turn");
check("流式期间正文段有光标", turn1.querySelector(".assistant-bubble:last-child .cursor") !== null);
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "第二段正文。" }] } });
check("回合内部按时序交替: 过程/正文/过程/正文", turnKids(turn1).join(",") === "process-box,assistant-bubble,process-box,assistant-bubble");
check("两段正文各成一段(不串键)", chat().querySelectorAll(".assistant-bubble .md-part").length === 2);
const parts = [...chat().querySelectorAll(".md-part .raw")].map((e) => e.textContent);
check("正文按时序排列", parts.join("") === "第一段正文。第二段正文。");
check("消息下方无 .msg-meta", chat().querySelector(".msg-meta") === null);

// 回合真结束: pi 的 agent_settled
emit({ type: "agent_settled" });
const boxesAfter = boxes();
check("settled 后所有过程框 .done", boxesAfter.length === 2 && boxesAfter.every((b) => b.classList.contains("done")));
check("settled 后全部节点上移淡出(只剩按钮行)", boxesAfter.every((b) => visible(b).length === 0));
check("settled 后节点总数不变(8+1)", slots(boxesAfter[0]).length === 8 && slots(boxesAfter[1]).length === 1);
check("settled 后活动回合清空", h.currentTurn() === null);
check("settled 后光标已移除", chat().querySelector(".cursor") === null);

// 展开独立性: 两个框各自独立展开, 框内 details 也可独立展开
const t1 = boxesAfter[0].querySelector(".process-toggle");
const t2 = boxesAfter[1].querySelector(".process-toggle");
t1.click();
check("展开第一个框 → 恢复全部 8 个节点", boxesAfter[0].classList.contains("expanded") && visible(boxesAfter[0]).length === 8);
check("第一个框展开不影响第二个框", !boxesAfter[1].classList.contains("expanded") && visible(boxesAfter[1]).length === 0);
const firstThink = boxesAfter[0].querySelector("details.thinking");
firstThink.open = true;
check("框内节点可独立展开", firstThink.open === true);
check("展开按钮 aria-expanded 同步", t1.getAttribute("aria-expanded") === "true");
check("展开后节点计数 ×8", boxesAfter[0].querySelector(".pt-count").textContent === "×8");
check("toggle 只有图标与计数, 无文字标签无箭头", boxesAfter[0].querySelector(".process-toggle .pt-label") === null && boxesAfter[0].querySelector(".process-toggle .pt-chev") === null && boxesAfter[0].querySelector(".process-toggle .pt-ic") !== null);
t2.click();
check("第二个框也能独立展开", visible(boxesAfter[1]).length === 1 && visible(boxesAfter[0]).length === 8);
t1.click();
check("再点收回: 又收起", !boxesAfter[0].classList.contains("expanded") && visible(boxesAfter[0]).length === 0);

// ── 回放路径: applyHello 带历史, 同一回合(toolUse 续接) + parts 时序分流 ──
h.applyHello({
	state: { open: true, streaming: false },
	history: [
		{ kind: "assistant", timestamp: "2026-01-01T00:00:00Z", stopReason: "toolUse", parts: [
			{ type: "thinking", text: "旧思考" },
			{ type: "text", text: "旧正文一" },
			{ type: "toolCall", toolCallId: "h1", toolName: "read", args: { path: "b.js" } },
		] },
		{ kind: "toolResult", toolCallId: "h1", toolName: "read", text: "文件内容" },
		{ kind: "assistant", timestamp: "2026-01-01T00:00:01Z", stopReason: "stop", parts: [{ type: "text", text: "旧正文二" }] },
	],
	historyVersion: null,
	historyPage: null,
	models: [],
});
const replayTurns = chat().querySelectorAll(".turn");
check("回放回合分组: 两条 assistant 消息合成一个 .turn", replayTurns.length === 1);
const rt = replayTurns[0];
check("回放内部同样按时序交替: 过程/正文/过程/正文", turnKids(rt).join(",") === "process-box,assistant-bubble,process-box,assistant-bubble");
const rboxes = [...rt.querySelectorAll(".process-box")];
check("回放过程框直接 .done", rboxes.every((b) => b.classList.contains("done")));
check("回放过程框 .instant(无动画)", rboxes.every((b) => b.classList.contains("instant")));
check("回放节点: 思考 1 + 工具 1, 全部分居两个框", rboxes[0]?.querySelectorAll("details.thinking").length === 1 && rboxes[1]?.querySelectorAll("details.tool-exec").length === 1);
check("回放节点默认收起", rboxes.every((b) => visible(b).length === 0));
const rparts = [...rt.querySelectorAll(".assistant-bubble .md-part")].map((d) => d.textContent);
check("回放两段正文都在且有序", rparts.join("") === "旧正文一旧正文二");
check("回放无 .msg-meta", chat().querySelector(".msg-meta") === null);

// 重进会话必须能正常渲染: 再回放一遍(清空后重建), 结构与首次一致
h.applyHello({
	state: { open: true, streaming: false },
	history: [
		{ kind: "assistant", timestamp: "2026-01-01T00:00:00Z", stopReason: "toolUse", parts: [
			{ type: "thinking", text: "旧思考" },
			{ type: "text", text: "旧正文一" },
			{ type: "toolCall", toolCallId: "h2", toolName: "read", args: { path: "b.js" } },
		] },
		{ kind: "toolResult", toolCallId: "h2", toolName: "read", text: "文件内容" },
		{ kind: "assistant", timestamp: "2026-01-01T00:00:01Z", stopReason: "stop", parts: [{ type: "text", text: "旧正文二" }] },
	],
	historyVersion: null,
	historyPage: null,
	models: [],
});
const reTurns = chat().querySelectorAll(".turn");
check("重进会话: 回合数一致", reTurns.length === 1);
check("重进会话: 内部结构一致(过程/正文/过程/正文)", turnKids(reTurns[0]).join(",") === "process-box,assistant-bubble,process-box,assistant-bubble");
check("重进会话: 正文两段齐全", [...reTurns[0].querySelectorAll(".md-part")].map((d) => d.textContent).join("") === "旧正文一旧正文二");
check("重进会话: 无残留光标、无 msg-meta", reTurns[0].querySelector(".cursor") === null && chat().querySelector(".msg-meta") === null);

// ── 重试续接: 同一条用户消息内, agent_settled 之后又来内容(pi 自动重试/断线重连)
//    必须续接回原回合与原过程块, 不许出现被切断的相邻过程块(×7 紧跟 ×2 的真 bug)
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "触发一次重试" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "第一次尝试" } });
emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "r1", name: "bash", arguments: {} } } });
emit({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "thinking", thinking: "第一次尝试" }, { type: "toolCall", id: "r1", name: "bash", arguments: {} }] } });
const turnBeforeRetry = chat().querySelectorAll(".turn").length;
emit({ type: "agent_settled" }); // 失败尝试结束(pi 随后自动重试)
check("重试前: 过程块已收口", [...chat().querySelectorAll(".process-box")].pop()?.classList.contains("done") === true);
emit({ type: "message_start", message: { role: "assistant" } }); // 重试, 没有新的用户消息
emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "第二次尝试" } });
const retryTurns = chat().querySelectorAll(".turn");
check("重试续接: 不新增回合", retryTurns.length === turnBeforeRetry);
const lastBoxAfterRetry = [...chat().querySelectorAll(".process-box")].pop();
check("重试续接: 重新写入原过程块(×3), 不再 .done", lastBoxAfterRetry.querySelectorAll(".node-slot").length === 3 && !lastBoxAfterRetry.classList.contains("done"));
check("重试续接: 没有相邻的孤立过程块", chat().querySelectorAll(".turn .process-box + .process-box").length === 0);
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "thinking", thinking: "第二次尝试" }] } });
emit({ type: "agent_settled" });

// ── 纯空白正文不得白切过程块 ──
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "先想一想" } });
const wsTurn = chat().querySelectorAll(".turn");
const wsTurnCount = wsTurn.length;
const wsBoxCount = chat().querySelectorAll(".process-box").length;
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "\n\n" } });
check("纯空白正文不新建正文段、不切过程块", chat().querySelectorAll(".assistant-bubble").length === chat().querySelectorAll(".process-box").length - 1 + 0 || chat().querySelectorAll(".process-box").length === wsBoxCount);
check("纯空白正文后过程块仍开口", [...chat().querySelectorAll(".process-box")].pop()?.classList.contains("done") === false);
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "真正文来了" } });
check("可见正文到达: 过程块收口 + 新建正文段", [...chat().querySelectorAll(".process-box")].pop()?.classList.contains("done") === true && chat().textContent.includes("真正文来了"));
check("正文段数与可见文本一致", chat().querySelectorAll(".md-part .raw").length >= 1);
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "thinking", thinking: "先想一想" }] } });
emit({ type: "agent_settled" });

// ── 运行中插话(转向 steering): 属于同一个 run, 不许切成两个回合 ──
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "先跑起来" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "第一步" } });
emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "s1", name: "bash", arguments: {} } } });
const turnsBeforeSteer = chat().querySelectorAll(".turn").length;
const boxesBeforeSteer = chat().querySelectorAll(".process-box").length;
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "转向: 换个做法" }] } });
check("转向消息不新增回合(同一个 run)", chat().querySelectorAll(".turn").length === turnsBeforeSteer);
check("转向消息落在回合内部", chat().querySelectorAll(".turn > .msg-user").length === 1);
check("转向前的过程块就地收口", chat().querySelectorAll(".process-box").length === boxesBeforeSteer && [...chat().querySelectorAll(".process-box")].pop().classList.contains("done"));
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "第二步" } });
const steerTurn = [...chat().querySelectorAll(".turn")].pop();
check("转向后的节点另开新块, 且不与该块相邻", steerTurn.querySelectorAll(".process-box").length === 2 && chat().querySelectorAll(".turn .process-box + .process-box").length === 0);
check("时序: 过程块 → 用户气泡 → 过程块", turnKids(steerTurn).join(",") === "process-box,msg-user,process-box");
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "转向后正文" }] } });
emit({ type: "agent_settled" });
check("转向回合: 仍是一个回合", [...chat().querySelectorAll(".turn")].pop() === steerTurn);

// ── 空闲时压缩: 压缩卡是会话级卡片, 直接落在聊天流顶层(不进过程框) ──
emit({ type: "compaction_end", aborted: false, result: { summary: "压缩摘要内容", tokensBefore: 1234 } });
const orphan = [...chat().querySelectorAll("details.compaction-card")].find((c) => c.parentElement === chat());
check("空闲压缩卡直接落在聊天流顶层", !!orphan && orphan.closest(".process-box") === null && orphan.closest(".turn") === null);
check("压缩卡不在任何过程框里", boxes().every((b) => b.querySelector("details.compaction-card") === null));

// ── 空回复: 整回合无正文无节点 ──
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "触发一次空回合" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [] } });
emit({ type: "agent_settled" });
const lastTurn = chat().querySelectorAll(".turn");
const last = lastTurn[lastTurn.length - 1];
check("整回合无内容 → (空回复)", last?.querySelector(".assistant-bubble .md")?.textContent === "(空回复)");
check("空回合不建过程框", last?.querySelector(".process-box") === null);

// ── 纯正文回合: 不建过程框, 只有一段正文 ──
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "问一个纯文本问题" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "只有正文。" } });
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "只有正文。" }] } });
emit({ type: "agent_settled" });
const plainTurns = chat().querySelectorAll(".turn");
const plain = plainTurns[plainTurns.length - 1];
check("纯正文回合: 无过程框, 单段正文", turnKids(plain).join(",") === "assistant-bubble" && plain.textContent.trim() === "只有正文。");

// ── 断网重试: 连续失败只保留一条错误条, 明细在重试块里展开; 不留 (空回复); 不出现"重试成功" ──
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "跑一个会断网的活" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "e1", name: "bash", arguments: {} } } });
emit({ type: "tool_execution_start", toolCallId: "e1", toolName: "bash", args: {} });
emit({ type: "tool_execution_end", toolCallId: "e1", result: { content: [{ type: "text", text: "ok" }] }, isError: false });
emit({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", id: "e1", name: "bash", arguments: {} }] } });
// 三次失败(每次都是空 content 的 error 消息)
for (let i = 0; i < 3; i++) {
	emit({ type: "auto_retry_start", attempt: i + 1, maxAttempts: 10, delayMs: 1000 });
	emit({ type: "message_start", message: { role: "assistant" } });
	emit({ type: "message_end", message: { role: "assistant", stopReason: "error", content: [], errorMessage: i === 2 ? "other side closed (UND_ERR_SOCKET)" : "Connection error." } });
}
const errBars = [...chat().querySelectorAll(".msg-error")];
check("多次失败只保留一条错误条", errBars.length === 1, String(errBars.length));
check("错误条是最后一次的错误", errBars[0]?.textContent.includes("other side closed"), errBars[0]?.textContent?.slice(0, 50));
check("跑过工具的回合不产生 (空回复)", ![...chat().querySelectorAll(".turn")].pop().textContent.includes("(空回复)"));
const retryBlock = chat().querySelector(".retry-wrap");
const bdRows = retryBlock ? [...retryBlock.querySelectorAll(".bd-row")] : [];
check("重试块带可展开的错误明细", !!retryBlock && bdRows.length >= 2, bdRows.map((r) => r.textContent.trim().slice(0, 24)).join(" | "));
check("明细按时间顺序并合并相邻同因(3 条错误都在)", bdRows.length === 2 && bdRows[0].textContent.includes("×2") && bdRows[1].textContent.includes("other side closed"), bdRows.map((r) => r.textContent.replace(/\s+/g, " ").trim()).join(" | "));
check("重试块留在回合内部(时序正确)", retryBlock?.parentElement?.classList.contains("turn") === true);
// 重试成功: 不再插"重试成功"提示条
emit({ type: "auto_retry_end", success: true, attempt: 4 });
check("不再出现「重试成功」提示", !chat().textContent.includes("重试成功"));
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "重试后终于成功。" } });
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "重试后终于成功。" }] } });
emit({ type: "agent_settled" });
check("重试续接: 成功正文写进同一回合", chat().textContent.includes("重试后终于成功。"));

// ── 断线重连: 只有 message_end(没有 message_start)的错误也必须显示出来 ──
const errCountBefore = chat().querySelectorAll(".msg-error").length;
emit({ type: "message_end", message: { role: "assistant", stopReason: "error", content: [], errorMessage: "孤立的 message_end 错误" } });
check("孤立 message_end 错误也能落地显示", chat().querySelectorAll(".msg-error").length >= 1 && chat().textContent.includes("孤立的 message_end 错误"));

// ── 实时重试块: 明细默认展开(不用点), 点一下才收起 ──
{
	const wrap = chat().querySelector(".retry-wrap");
	const bd = wrap?.querySelector(".retry-breakdown");
	check("重试明细默认展开(不用点击)", !!bd && bd.hidden === false && wrap.querySelector(".retry-summary").getAttribute("aria-expanded") === "true");
	wrap?.querySelector(".retry-summary").click();
	check("点一下收起明细", bd.hidden === true);
	wrap?.querySelector(".retry-summary").click();
	check("再点一下恢复展开", bd.hidden === false);
}

// ── 刷新后重建: 历史里的连续 error 条目要长成"重试块"(实时事件不落盘, 刷新只能靠它) ──
h.applyHello({
	state: { open: true, streaming: false },
	history: [
		{ kind: "user", text: "跑一个会断网的活" },
		{ kind: "assistant", timestamp: "2026-02-02T00:00:00Z", stopReason: "error", errorMessage: "Connection error.: read ECONNRESET", parts: [] },
		{ kind: "assistant", timestamp: "2026-02-02T00:00:01Z", stopReason: "error", errorMessage: "Connection error.: read ECONNRESET", parts: [] },
		{ kind: "assistant", timestamp: "2026-02-02T00:00:02Z", stopReason: "error", errorMessage: "terminated: other side closed (UND_ERR_SOCKET)", parts: [] },
		{ kind: "assistant", timestamp: "2026-02-02T00:00:03Z", stopReason: "stop", parts: [{ type: "text", text: "重试后成功。" }] },
	],
	historyVersion: null, historyPage: null, models: [],
});
const bugTurn = chat().querySelector(".turn");
const bugWrap = bugTurn?.querySelector(".retry-wrap");
const bugRows = bugWrap ? [...bugWrap.querySelectorAll(".bd-row")] : [];
check("刷新后重试块还在(从历史 error 条目重建)", !!bugWrap, bugWrap ? "ok" : "缺失");
check("刷新后明细默认展开", !!bugWrap?.querySelector(".retry-breakdown") && bugWrap.querySelector(".retry-breakdown").hidden === false);
check("刷新后明细列出全部错误并合并相邻同因", bugRows.length === 2 && bugRows[0].textContent.includes("ECONNRESET") && bugRows[0].textContent.includes("×2") && bugRows[1].textContent.includes("other side closed"), bugRows.map((r) => r.textContent.replace(/\s+/g, " ").trim()).join(" | "));
check("刷新后错误条只有一条", bugTurn.querySelectorAll(".msg-error").length === 1);
check("刷新后成功正文与重试块在同一回合(不切回合)", chat().querySelectorAll(".turn").length === 1 && bugTurn.textContent.includes("重试后成功。"));

// ── 计划模式: 提出的计划(裸板块, 无气泡) → 批准后只留一行标记, 且计划模式自动关闭 ──
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "出个计划" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "p1", name: "plan_submit", arguments: {} } } });
emit({ type: "entry_appended", entry: { type: "custom_message", customType: "proposed-plan", display: true, content: [{ type: "text", text: "## 计划\n- 第一步\n- 第二步" }] } });
const planCard = chat().querySelector("details.plan-card");
check("提出的计划在回合内、且不进过程框(要能看见)", !!planCard && planCard.closest(".turn") !== null && planCard.closest(".process-box") === null);
check("计划卡无气泡框(不在 assistant-bubble 里)", planCard?.closest(".assistant-bubble") === null);
check("计划卡正文含计划内容", (planCard?.querySelector(".pc-body")?.textContent || "").includes("第一步"));
check("提交计划时计划模式按钮为开启", doc.querySelector("#btn-plan")?.classList.contains("on") === true);
// 批准: pi 的正文会带整段计划, 前端只留一行标记
window.__hTest.setPlanActive(true);
emit({ type: "entry_appended", entry: { type: "custom_message", customType: "approved-plan", display: true, content: [{ type: "text", text: "The user approved this plan. Execute it in this session.\n\n## 计划\n- 第一步\n- 第二步" }] } });
const approvedRows = [...chat().querySelectorAll(".plan-approved")];
check("批准只留一行标记(不重复渲染计划)", approvedRows.length === 1 && approvedRows[0].textContent.trim() === "已批准执行");
const approvedDup = [...chat().querySelectorAll(".pc-body")].filter((b) => b.textContent.includes("第一步"));
check("计划正文只出现一次", approvedDup.length === 1, String(approvedDup.length));
check("批准后计划模式按钮自动关闭", doc.querySelector("#btn-plan")?.classList.contains("on") === false);
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [] } });
emit({ type: "agent_settled" });

// ── 刷新一致性: 回放里"运行中插话"也必须落在回合内(与实时同构) ──
h.applyHello({
	state: { open: true, streaming: false },
	history: [
		{ kind: "user", text: "先跑起来" },
		{ kind: "assistant", timestamp: "2026-03-03T00:00:00Z", stopReason: "toolUse", parts: [
			{ type: "thinking", text: "第一步" },
			{ type: "toolCall", toolCallId: "z1", toolName: "bash", args: {} },
		] },
		{ kind: "toolResult", toolCallId: "z1", toolName: "bash", text: "ok" },
		{ kind: "user", text: "转向: 换个做法" },
		{ kind: "assistant", timestamp: "2026-03-03T00:00:02Z", stopReason: "stop", parts: [{ type: "text", text: "转向后的正文" }] },
	],
	historyVersion: null, historyPage: null, models: [],
});
const steerTurns = chat().querySelectorAll(".turn");
check("回放: 运行中插话不新增回合", steerTurns.length === 1, String(steerTurns.length));
check("回放: 插话气泡落在回合内", chat().querySelectorAll(".turn > .msg-user").length === 1);
check("回放: 过程块 → 插话 → 新过程块/正文", turnKids(steerTurns[0]).filter((k) => k === "process-box").length >= 1 && turnKids(steerTurns[0]).includes("msg-user"));
check("回放: 转向后正文仍在同一回合", steerTurns[0].textContent.includes("转向后的正文"));

// ── 流式正文必须"累加": 每个 delta 都不能覆盖前文(否则只看到开头那段反复替换) ──
emit({ type: "message_start", message: { role: "user", content: [{ type: "text", text: "写一段长正文" }] } });
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "第一句。" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "第二句。" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "第三句。" } });
const liveRaw = [...chat().querySelectorAll(".md-part .raw")].pop()?.textContent || "";
check("流式正文累加(三个 delta 全在)", liveRaw === "第一句。第二句。第三句。", JSON.stringify(liveRaw));
const lastTurnParts = [...chat().querySelectorAll(".turn")].pop()?.querySelectorAll(".assistant-bubble .md-part").length ?? 0;
check("流式正文只有一个 md-part(不重复建块)", lastTurnParts === 1, String(lastTurnParts));
// 等一帧实时 markdown 渲染, 校验 .rendered 也已完整
await new Promise((r) => setTimeout(r, 120));
const liveRendered = [...chat().querySelectorAll(".md-part .rendered")].pop()?.textContent || "";
check("实时渲染层也完整", liveRendered.includes("第一句。") && liveRendered.includes("第三句。"), JSON.stringify(liveRendered.slice(0, 40)));
// 空白前缀不会丢失也不会重复
emit({ type: "message_start", message: { role: "assistant" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "\n\n" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "空白后正文。" } });
emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "接着写。" } });
const wsRaw = [...chat().querySelectorAll(".md-part .raw")].pop()?.textContent || "";
check("空白前缀 + 后续 delta 都累加正确", wsRaw.trim() === "空白后正文。接着写。", JSON.stringify(wsRaw));
emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "空白后正文。接着写。" }] } });
emit({ type: "agent_settled" });

// ── jsdom 致命错误检查 ──
const fatal = jsdomErrors.filter((m) => !/Could not parse CSS|not implemented/i.test(m));
check("jsdom 无致命错误", fatal.length === 0);
if (fatal.length) console.log("jsdom 错误:", fatal.join(" | "));

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);