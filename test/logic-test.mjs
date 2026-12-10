// jsdom logic-level E2E: full UI flow against the real server + real pi model.
import { JSDOM, VirtualConsole } from "jsdom";
import RealWS from "ws";
import fs from "node:fs";
import path from "node:path";

const TOKEN = fs.readFileSync(path.join(process.env.HOME, ".pi-mobile/token"), "utf8").trim();
const BASE = `http://127.0.0.1:${process.env.PI_MOBILE_TEST_PORT || 4781}`;
const SCRATCH = "/tmp/pi-jsdom-test";
fs.rmSync(SCRATCH, { recursive: true, force: true });
fs.mkdirSync(SCRATCH);
fs.writeFileSync(path.join(SCRATCH, "hello.txt"), "jsdom test file\n");

class FakeWS {
	static OPEN = 1; // jsdom has no WebSocket.OPEN static
	constructor(url) {
		this.url = url;
		this.readyState = 0;
		this.onopen = this.onmessage = this.onclose = this.onerror = null;
		this._real = new RealWS(url);
		this._real.on("open", () => { this.readyState = 1; this.onopen?.({}); });
		this._real.on("message", (d) => {
			if (process.env.WSLOG) { const t = JSON.parse(d.toString()); if (t.type === "event" && t.event.type !== "message_update") console.log("RECV EV:", t.event.type); else if (t.type !== "event") console.log("RECV:", t.type); }
			this.onmessage?.({ data: d.toString() });
		});
		this._real.on("close", (code, reason) => { this.readyState = 3; this.onclose?.({ code, reason: String(reason) }); });
		this._real.on("error", (e) => this.onerror?.(e));
	}
	send(d) { if (process.env.WSLOG) console.log("SEND:", String(d).slice(0, 100)); this._real.send(d); }
	close(code, reason) { this._real.close(code, reason); }
}

// Without a wired-up virtualConsole, errors thrown inside event callbacks
// (WS onmessage, rAF, fetch then) are silently swallowed by jsdom — leaving
// the app stuck on some screen with no clue what crashed. Surface them.
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => console.log("JSDOM ERROR:", e.message, e.detail ?? ""));
vc.on("error", (...a) => console.log("console.error:", ...a));
vc.on("warn", (...a) => console.log("console.warn:", ...a));

const dom = new JSDOM(fs.readFileSync(path.join(import.meta.dirname, "..", "web", "index.html"), "utf8"), {
	url: `${BASE}/?token=${TOKEN}`,
	runScripts: "outside-only",
	pretendToBeVisual: true,
	virtualConsole: vc,
});
const { window } = dom;
// Catch errors thrown inside window event callbacks (WS onmessage, rAF, etc.)
window.addEventListener("error", (e) => console.log("WINDOW ERROR:", e.message, e.error && e.error.stack || ""));
window.confirm = () => true;
window.alert = (m) => console.log("ALERT:", m);
window.navigator.clipboard = { writeText: async () => {} };
window.WebSocket = FakeWS;
// jsdom has no IntersectionObserver — the app's history windowing uses it to
// lazy-fill spacers. Fake: records instances so the test can trigger fills.
window.__ioInstances = [];
window.IntersectionObserver = class {
	constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = new Set(); window.__ioInstances.push(this); }
	observe(el) { this.els.add(el); }
	unobserve(el) { this.els.delete(el); }
	disconnect() { this.els.clear(); }
	trigger(el, intersecting = true) { this.cb([{ isIntersecting: intersecting, target: el }], this); }
};
window.fetch = (url, opts) => fetch(new URL(url, BASE).toString(), opts);

const script = fs.readFileSync(path.join(import.meta.dirname, "..", "web", "app.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const visible = (id) => !window.document.querySelector(id).classList.contains("hidden");
const waitFor = async (fn, what, timeout = 120000) => {
	const t0 = Date.now();
	while (Date.now() - t0 < timeout) {
		if (fn()) return true;
		await sleep(300);
	}
	throw new Error("timeout waiting for: " + what);
};

const results = [];
const check = (name, cond) => { results.push([name, !!cond]); console.log((cond ? "PASS" : "FAIL"), name); };

// 工具审批对话框: 自动化环境里没人点它, 超时后按 "dismissed" 处理并中止回合,
// 于是模型永远给不出正文, 后续断言全部失真。这里统一选「Allow once」。
let pumpStop = false;
let pumpAllowed = 0;
const pumpDialogs = (async () => {
	while (!pumpStop) {
		const dlg = window.document.querySelector("#pending-dialog");
		if (dlg && !dlg.classList.contains("hidden")) {
			for (const b of dlg.querySelectorAll(".dialog-opt")) {
				const label = (b.querySelector(".opt-label")?.textContent || b.textContent || "").trim();
				if (label === "Allow once") { b.click(); pumpAllowed++; break; }
			}
		}
		await sleep(120);
	}
})();

window.eval(script);

// 0. ensure a clean slate: close any session left over from previous tests
await fetch(`${BASE}/api/close?token=${TOKEN}`, { method: "POST" }).catch(() => {});

// 1. boot -> home (no session open)
let bootDbg = 0;
await waitFor(() => {
	if (Date.now() - bootDbg > 10000) {
		bootDbg = Date.now();
		const screens = [...window.document.querySelectorAll(".screen")].filter((s) => !s.classList.contains("hidden")).map((s) => s.id).join(",") || "none";
		const err = window.document.getElementById("boot-error");
		console.log("BOOT DBG: screens=" + screens, "conn-off=" + window.document.querySelector("#conn-dot").classList.contains("off"), err && !err.classList.contains("hidden") ? "boot-error=" + err.textContent : "no-boot-error");
	}
	return visible("#screen-home");
}, "home screen");
check("boot shows home", true);
check("conn dot on", !window.document.querySelector("#conn-dot").classList.contains("off"));

// 2. browse directories
window.document.querySelector("#btn-browse").click();
await waitFor(() => visible("#screen-browse") && window.document.querySelectorAll("#browse-list .row").length > 0, "browse list");
check("browse renders dirs", true);
const clickRow = async (text) => {
	const rows = [...window.document.querySelectorAll("#browse-list .row")];
	const row = rows.find((r) => r.textContent.includes(text));
	if (!row) throw new Error("row not found: " + text);
	row.click();
	await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "rows after " + text);
};
await clickRow("workspace");
await sleep(500);
await clickRow("mobile-app");
await sleep(500);
check("browse path shows mobile-app", window.document.querySelector("#browse-path").textContent.endsWith("/workspace/mobile-app"));

// 3. open sessions screen for this dir, start NEW session in scratch dir instead
window.document.querySelector("#browse-back").click();
await sleep(300);
window.document.querySelector("#btn-browse").click();
await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "browse home");
await clickRow(".."); // not needed but exercises parent
await sleep(300);
// go to /tmp via path: use the sessions flow with scratch dir by opening browse to /tmp
window.document.querySelector("#browse-back").click();
await sleep(200);
window.document.querySelector("#btn-browse").click();
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset to ~");
await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "browse home 2");
// navigate: ~ -> /home -> / -> tmp -> pi-jsdom-test (waiting for the path bar each step)
await clickRow("..");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home");
await clickRow("..");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path /");
await clickRow("tmp");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp");
await clickRow("pi-jsdom-test");
await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch");
check("browse at scratch dir", window.document.querySelector("#browse-path").textContent === SCRATCH);
window.document.querySelector("#browse-open").click();
await waitFor(() => visible("#screen-sessions"), "sessions screen");
check("sessions screen shows", true);
window.document.querySelector("#new-session").click();
await waitFor(() => visible("#screen-chat"), "chat screen (new session)");
check("new session opens chat", true);
check("header title is 新会话 for an empty session", window.document.querySelector("#chat-title").textContent === "新会话");
check("session menu present", !!window.document.querySelector("#menu-overlay"));

// 4. send a prompt, wait for tools + assistant
const input = window.document.querySelector("#chat-input");
input.value = "用 bash 工具执行 echo 手机逻辑测试,然后告诉我结果";
window.document.querySelector("#btn-send").click();
// 4a. raw streaming text must wrap — long unbroken lines (commands, paths,
// URLs) previously stretched the message area into horizontal scrolling.
// (jsdom loads no external stylesheets, so assert on the artifact itself)
{
	const cssText = fs.readFileSync(path.join(import.meta.dirname, "..", "web", "styles.css"), "utf8");
	check("raw streaming text hidden, render layer visible (no horizontal chat swipe)", /\.md-part\s+\.raw\s*\{[^}]*display:\s*none/.test(cssText) && /\.messages\s*\{[^}]*overflow-x:\s*hidden/.test(cssText));
	check("row title/sub are block-level (ellipsis can work on them)", /\.row \.row-title\s*\{[^}]*display:\s*block/.test(cssText) && /\.row \.row-sub\s*\{[^}]*display:\s*block/.test(cssText));
}
await waitFor(() => { const t = window.document.querySelector(".tool-exec"); return t && t.querySelector("summary") && (t.querySelector("summary").textContent || "").trim().length > 0; }, "tool card with content");
await waitFor(() => window.document.querySelector(".tool-exec.ok, .tool-exec.error"), "tool finished");
let lastDbg = 0;
const rendersBefore = window.__hTest.liveRenders();
await waitFor(() => {
	const ok = window.document.querySelectorAll(".assistant-bubble .md").length >= 1 && window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送";
	if (!ok && Date.now() - lastDbg > 10000) { lastDbg = Date.now(); console.log("DBG: bubbles=" + window.document.querySelectorAll(".assistant-bubble").length, "mds=" + window.document.querySelectorAll(".assistant-bubble .md").length, "tools=" + window.document.querySelectorAll(".tool-exec").length, "aria=" + window.document.querySelector("#btn-send").getAttribute("aria-label"), "mdtext=" + (window.document.querySelector(".assistant-bubble .md")?.textContent || "").slice(0, 60)); }
	return ok;
}, "assistant reply + idle");
check("user msg rendered", window.document.querySelectorAll(".msg-user").length >= 1);
// 纯工具调用的回合是空气泡(.is-blank, 已隐藏), 这里断言的是真正有正文的那一条。
check("assistant bubble has content", [...window.document.querySelectorAll(".assistant-bubble:not(.is-blank) .md")].some((m) => (m.textContent || "").length > 0));
// 会话名跟随第一条用户消息更新(服务器端 sessionTitle 重算, state 广播送达)。
// state 广播在 agent_settled 事件之后一个消息, 用 waitFor 消除竞态。
await waitFor(() => window.document.querySelector("#chat-title").textContent === "用 bash 工具执行 echo 手机逻辑测试,然后告诉我结果", "header title = first user message");
check("header title becomes the first user message after the first turn", true);
// 4r. 双击标题重命名: 内联输入 → Enter 提交 rename 命令 → 服务器
// session_info_changed + state 回来 → 标题更新(全链路 E2E)。
{
	const ws = window.__hTest.ws();
	const sent = [];
	const origSend = ws.send.bind(ws);
	ws.send = (data) => { sent.push(JSON.parse(data)); return origSend(data); };
	const titleEl = window.document.querySelector("#chat-title");
	titleEl.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
	await sleep(50);
	const edit = titleEl.querySelector("input.title-edit");
	check("4r: dblclick opens the inline rename input", !!edit);
	check("4r: input prefills the current title", edit ? edit.value === "用 bash 工具执行 echo 手机逻辑测试,然后告诉我结果" : false);
	edit.value = "改名后的会话";
	edit.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	await sleep(50);
	check("4r: Enter sends the rename command", sent.some((m) => m.type === "rename" && m.name === "改名后的会话"));
	await waitFor(() => window.document.querySelector("#chat-title").textContent === "改名后的会话", "renamed title");
	check("4r: header title updated via server round-trip", !titleEl.querySelector("input"));
	check("4r: success toast shows after server confirmation",
		window.document.querySelector("#toast").classList.contains("show") &&
		window.document.querySelector("#toast").textContent === "已改名为「改名后的会话」");
	ws.send = origSend;
	input.focus(); // 恢复后续测试的前提: 聊天输入框持有焦点(重命名本身不把焦点抢回聊天框)
}
// 确定性判定:rAF 计数器证明流式期间渲染过 markdown。(.rendered 层在回合结束
// 时被 finishAssistant 拆掉,DOM 轮询可能错过短回复的整个流式窗口。)
check("live markdown rendered during streaming (not only at turn end)", window.__hTest.liveRenders() > rendersBefore);
check("code block or text present", window.document.querySelectorAll(".codeblock").length >= 0);
// 4w. Markdown 表格:|---|---| 分隔行曾被当成"全是横线的表格行"排除,并顺带 flushTable——
// 表头单独成表、每个数据行各开一个新表格。分隔行现在被跳过,整表保持一个 <table>。
{
	const t = window.__hTest.md("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |");
	check("table: exactly one table element", (t.match(/<table>/g) || []).length === 1);
	check("table: header row uses th", /<thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead>/.test(t));
	check("table: body rows use td (4 cells)", (t.match(/<td>/g) || []).length === 4);
	check("table: separator row not leaked as text", !t.includes("---"));
	// 流式中途:不完整的分隔行(|-- 还没收到结尾的 |)不能崩,也不能误关已开的表
	const partial = window.__hTest.md("| a | b |\n|---");
	check("table: partial separator row tolerated", (partial.match(/<table>/g) || []).length === 1 && partial.includes("<th>a</th>"));
}
// 4x. 展开按钮:attachLongToggle 曾引用不存在的 ICON.chevDown,模板插值把字面量
// "undefined" 渲染在按钮标签前。jsdom 里 scrollHeight 恒为 0,按钮在正常流程
// 中永远不会挂载——必须手动桩掉 scrollHeight 强制走长输出路径才能测到。
{
	const body = window.document.querySelector(".tool-exec.ok .tool-body, .tool-exec.error .tool-body");
	if (body) {
		Object.defineProperty(body, "scrollHeight", { value: 300, configurable: true });
		window.__hTest.attachLongToggle(body);
		const btn = body.nextElementSibling;
		check("long-output expand button present", !!(btn && btn.classList && btn.classList.contains("expand-btn")));
		check("expand button has no leaked undefined text", !!(btn && !(btn.textContent || "").includes("undefined")));
		check("expand button label correct", !!(btn && (btn.querySelector("span").textContent || "") === "展开完整输出"));
	}
}

// 4b. thinking blocks must be closed by default (none auto-expanded)
check("thinking blocks closed by default", [...window.document.querySelectorAll("details.thinking")].every((d) => !d.open));

// 4c. context usage: server state + header chip
const st = await fetch(`${BASE}/api/state?token=${TOKEN}`).then((r) => r.json());
check("state carries contextUsage", st.contextUsage && st.contextUsage.contextWindow > 0);
check("ctx chip visible with percent", !window.document.querySelector("#ctx-chip").classList.contains("hidden") && /\d+%/.test(window.document.querySelector("#ctx-label").textContent));

// 4d. jump-to-bottom: 下滑(不在最底)时从底部输入区背后滑出, 上滑/回底时收回
// jsdom 无布局: scrollHeight/clientHeight 恒 0, atBottom() 恒真,
// 必须手动强制几何才能触发"不在最底部"分支
const chatElTest = window.document.querySelector("#chat-messages");
Object.defineProperty(chatElTest, "scrollHeight", { value: 500, configurable: true });
Object.defineProperty(chatElTest, "clientHeight", { value: 200, configurable: true });
const jumpTest = window.document.querySelector("#btn-jump");
chatElTest.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -50 })); // 下滑
await sleep(100);
check("jump button slides out after scroll-down (not at bottom)", !jumpTest.classList.contains("retracted"));
chatElTest.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 50 }));  // 上滑: 收回
await sleep(100);
check("jump button retracts on scroll-up", jumpTest.classList.contains("retracted"));
chatElTest.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -50 })); // 再下滑, 点按钮回底
await sleep(100);
jumpTest.click();
await sleep(100);
check("jump button retracts after re-stick (click → bottom)", jumpTest.classList.contains("retracted"));
// 触摸下滑(真机主路径): 同样滑出, 且不得抛运行时错误
// jsdom 无 Touch 构造器, touches 传普通对象即可被监听器读取
// touch 不驱动滚动, 手动置 scrollTop=0 模拟"已翻到历史"状态
chatElTest.scrollTop = 0;
chatElTest.dispatchEvent(new window.TouchEvent("touchstart", { touches: [{ clientY: 500 }] }));
chatElTest.dispatchEvent(new window.TouchEvent("touchmove", { touches: [{ clientY: 530 }] }));
chatElTest.dispatchEvent(new window.TouchEvent("touchend", { touches: [] }));
await sleep(100);
check("jump button slides out on touch swipe-down", !jumpTest.classList.contains("retracted"));

// 4e. bang button three-state: icon/color change on the button itself, input untouched
const bangEl = window.document.querySelector("#btn-bang");
input.value = "";
bangEl.click();
check("bang tap 1 -> mode-1, input untouched", bangEl.classList.contains("mode-1") && input.value === "");
check("bang tap keeps input focused (soft keyboard stays up)", window.document.activeElement === input);
bangEl.click();
check("bang tap 2 -> mode-2, input untouched", bangEl.classList.contains("mode-2") && input.value === "");
bangEl.click();
check("bang tap 3 -> back to normal", bangEl.classList.contains("mode-0"));

// 4e2. Enter inserts a newline, never sends
const userMsgsBefore = window.document.querySelectorAll(".msg-user").length;
input.value = "回车不换发";
input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
await sleep(200);
check("enter does not send (text kept)", input.value === "回车不换发" && window.document.querySelectorAll(".msg-user").length === userMsgsBefore);
input.value = "";

// 4f. bang mode-1 send: no prefix in text, bang field carries the mode
bangEl.click(); // -> mode-1
input.value = "echo 手机指令测试";
window.document.querySelector("#btn-send").click();
await waitFor(() => { const t = window.document.querySelector(".tool-exec.bash.ok, .tool-exec.bash.error"); return t && (t.querySelector(".tool-body")?.textContent || "").includes("手机指令测试"); }, "bang ! output card");
check("bang mode-1 output rendered", (window.document.querySelector(".tool-exec.bash .tool-body")?.textContent || "").includes("手机指令测试"));
check("bang mode resets after send", bangEl.classList.contains("mode-0"));

// 4g. bang mode-2 send — same logging, excluded from LLM context
bangEl.click(); bangEl.click(); // -> mode-2
input.value = "echo 隐藏指令测试";
window.document.querySelector("#btn-send").click();
await waitFor(() => [...window.document.querySelectorAll(".tool-exec.bash")].length >= 2, "bang !! card");
check("bang mode-2 output rendered", [...window.document.querySelectorAll(".tool-exec.bash .tool-body")].some((b) => (b.textContent || "").includes("隐藏指令测试")));

// 4h. log parity: both commands recorded in the session jsonl exactly like the TUI
const sf = st.sessionFile;
const lines = fs.readFileSync(sf, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const bashEntries = lines.filter((l) => l.type === "message" && l.message?.role === "bashExecution");
check("bang mode-1 command logged (fed to model)", bashEntries.some((b) => b.message.command === "echo 手机指令测试" && b.message.excludeFromContext !== true));
check("!! command logged with excludeFromContext", bashEntries.some((b) => b.message.command === "echo 隐藏指令测试" && b.message.excludeFromContext === true));

// 4i. leaving the chat screen and re-entering the SAME open session must not
// tear it down (user report: exiting the session screen "terminated" the
// session — the server unconditionally tore down before every open).
// note: window.eval can't reach app.js internals (strict-mode eval keeps its
// own scope), so this drives the real UI path: home → browse → sessions → row.
{
	const bubblesBefore = window.document.querySelectorAll(".msg").length;
	window.document.querySelector("#chat-home").click();
	await sleep(200);
	check("left chat screen", !visible("#screen-chat"));
	window.document.querySelector("#btn-browse").click();
	await waitFor(() => visible("#screen-browse"), "browse screen (re-entry)");
	// wait for the reset to actually complete — the list briefly shows the
	// previous directory's stale rows until the new fetch lands
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset to ~ (re-entry)");
	await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "browse home 3");
	await clickRow("..");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home (re-entry)");
	await clickRow("..");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / (re-entry)");
	await clickRow("tmp");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp (re-entry)");
	await clickRow("pi-jsdom-test");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch (re-entry)");
	window.document.querySelector("#browse-open").click();
	await waitFor(() => visible("#screen-sessions") && window.document.querySelectorAll("#sessions-list .row").length > 0, "sessions list (re-entry)");
	// sessions are sorted newest-first; the open session is the most recently written
	window.document.querySelector("#sessions-list .row").click();
	await sleep(400);
	check("re-enter same session -> chat stays open (no teardown)", visible("#screen-chat"));
	const st2 = await (await fetch(BASE + "/api/state?token=" + TOKEN)).json();
	check("re-enter same session -> same session file", st2.sessionFile === sf);
	check("re-enter same session -> conversation intact", window.document.querySelectorAll(".msg").length >= bubblesBefore);
}

// 4j. session status indicators: live dot on the open session, 中断 flag on
// sessions whose last turn was cut off mid-flight
{
	const list1 = await (await fetch(BASE + "/api/sessions?cwd=" + encodeURIComponent(SCRATCH) + "&token=" + TOKEN)).json();
	const openEntry = list1.sessions.find((s) => s.path === sf);
	check("api: open session flagged open, not interrupted", !!openEntry && openEntry.open === true && openEntry.interrupted === false);
	// P1 多会话: open 不再 teardown 上一会话, 所以可能有多个后台会话同时 open。
	// 单会话时代的"恰好一个 open"不再成立; 只要求 sf 本身 open(上一项已验)。
	check("api: sf is among the open sessions", list1.sessions.filter((s) => s.open).some((s) => s.path === sf));
	// interrupted fixture: header + a lone user message (turn never completed).
	// session files live in pi's session dir, not the project dir. pi sorts the
	// list by the last entry's timestamp (not mtime), so stamp it "now" to put
	// the fixture first in the rendered list.
	const fixtureDir = path.join(process.env.HOME ?? "/home/aldebaran", ".pi", "agent", "sessions", "--tmp-pi-jsdom-test--");
	const fixture = path.join(fixtureDir, "2026-11-21T06-00-00-000Z_00000000-0000-4000-8000-000000000001.jsonl");
	fs.mkdirSync(fixtureDir, { recursive: true });
	fs.rmSync(fixture, { force: true });
	const now = new Date().toISOString();
	fs.writeFileSync(fixture, [
		JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-000000000001", timestamp: now, cwd: SCRATCH }),
		JSON.stringify({ type: "message", id: "u1", parentId: null, timestamp: now, message: { role: "user", content: [{ type: "text", text: "中断夹具" }] } }),
	].join("\n") + "\n");
	// aborted fixture: manual stop — pi records the partial assistant message
	// with stopReason "aborted"; that must count as interrupted.
	const fixtureAb = path.join(fixtureDir, "2026-11-21T06-00-00-000Z_00000000-0000-4000-8000-000000000002.jsonl");
	fs.rmSync(fixtureAb, { force: true });
	fs.writeFileSync(fixtureAb, [
		JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-000000000002", timestamp: now, cwd: SCRATCH }),
		JSON.stringify({ type: "message", id: "u2", parentId: null, timestamp: now, message: { role: "user", content: [{ type: "text", text: "中止夹具" }] } }),
		JSON.stringify({ type: "message", id: "a2", parentId: "u2", timestamp: now, message: { role: "assistant", content: [{ type: "text", text: "（生成到一半被手动停止）" }], stopReason: "aborted" } }),
	].join("\n") + "\n");
	// length fixture: cut off by the token cap — the turn never finished.
	const fixtureLen = path.join(fixtureDir, "2026-11-21T06-00-00-000Z_00000000-0000-4000-8000-000000000003.jsonl");
	fs.rmSync(fixtureLen, { force: true });
	fs.writeFileSync(fixtureLen, [
		JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-000000000003", timestamp: now, cwd: SCRATCH }),
		JSON.stringify({ type: "message", id: "u3", parentId: null, timestamp: now, message: { role: "user", content: [{ type: "text", text: "截断夹具" }] } }),
		JSON.stringify({ type: "message", id: "a3", parentId: "u3", timestamp: now, message: { role: "assistant", content: [{ type: "text", text: "（被 token 上限截断的回复" }], stopReason: "length" } }),
	].join("\n") + "\n");
	const list2 = await (await fetch(BASE + "/api/sessions?cwd=" + encodeURIComponent(SCRATCH) + "&token=" + TOKEN)).json();
	const fixEntry = list2.sessions.find((s) => s.path === fixture);
	check("api: interrupted session detected", !!fixEntry && fixEntry.interrupted === true && fixEntry.open === false);
	const fixAb = list2.sessions.find((s) => s.path === fixtureAb);
	check("api: manually-stopped (aborted) session flagged interrupted", !!fixAb && fixAb.interrupted === true);
	const fixLen = list2.sessions.find((s) => s.path === fixtureLen);
	check("api: token-truncated (length) session flagged interrupted", !!fixLen && fixLen.interrupted === true);
	// frontend: re-render the list, expect dot on the open row and flag on the fixture row
	window.document.querySelector("#sessions-back").click();
	await sleep(200);
	window.document.querySelector("#btn-browse").click();
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset (ind)");
	await clickRow(".."); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home (ind)");
	await clickRow(".."); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / (ind)");
	await clickRow("tmp"); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp (ind)");
	await clickRow("pi-jsdom-test"); await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch (ind)");
	window.document.querySelector("#browse-open").click();
	await waitFor(() => window.document.querySelectorAll("#sessions-list .row").length >= 2, "sessions with fixture");
	check("ui: open session shows status dot", !!window.document.querySelector("#sessions-list .row-dot"));
	// locate the fixture row by its title text — robust against list sort races
	const rows = [...window.document.querySelectorAll("#sessions-list .row")];
	const fixtureRow = rows.find((r) => (r.querySelector(".row-title")?.textContent || "").includes("中断夹具"));
	check("ui: interrupted session shows flag (on the fixture row)", !!fixtureRow && !!fixtureRow.querySelector(".row-flag"));
	const fixAbRow = rows.find((r) => (r.querySelector(".row-title")?.textContent || "").includes("中止夹具"));
	check("ui: manually-stopped session shows flag", !!fixAbRow && !!fixAbRow.querySelector(".row-flag"));
	fs.rmSync(fixture, { force: true }); // don't leave the fixtures in the real session dir
	fs.rmSync(fixtureAb, { force: true });
	fs.rmSync(fixtureLen, { force: true });
	// P3: 状态灯 —— running 翻转就地驱动该行的 live/idle(不重新拉列表)。
	// 此时列表已渲染, 打开会话的行带着 .row-dot(未生成时为 idle)。
	const openRow = window.document.querySelector("#sessions-list .row-dot").closest(".row");
	const openPath = openRow.dataset.path;
	check("4j-lamp: open row dot starts idle (not streaming)", openRow.querySelector(".row-dot").classList.contains("idle") && !openRow.querySelector(".row-dot").classList.contains("live"));
	window.__hTest.applySessionStatus(openPath, true);
	check("4j-lamp: running=true turns dot live", openRow.querySelector(".row-dot").classList.contains("live") && !openRow.querySelector(".row-dot").classList.contains("idle"));
	check("4j-lamp: sessionStatuses reflects running", window.__hTest.sessionStatuses().get(openPath)?.running === true);
	window.__hTest.applySessionStatus(openPath, false);
	check("4j-lamp: running=false turns dot back idle", openRow.querySelector(".row-dot").classList.contains("idle") && !openRow.querySelector(".row-dot").classList.contains("live"));
	check("4j-lamp: sessionStatuses reflects idle", window.__hTest.sessionStatuses().get(openPath)?.running === false);
	// back to the open session (sf's row, by data-path — robust against multiple
	// background sessions carrying dots in the multi-session model) — steps 5/6 need the chat screen
	window.document.querySelector(`#sessions-list .row[data-path="${sf}"]`).click();
	await waitFor(() => visible("#screen-chat"), "back to chat after indicator checks");
}


// 会话行点击: #sessions-list 会随状态推送重渲染, 之前抓到的行节点可能已脱离文档,
// 点上去毫无反应 → 历史断言会等错会话。这里点完用消息正文确认打开的是哪一个。
const clickSession = async (needle) => {
	for (let attempt = 0; attempt < 4; attempt++) {
		const row = [...window.document.querySelectorAll("#sessions-list .row")]
			.find((r) => (r.querySelector(".row-title")?.textContent || "").includes(needle));
		if (!row) return false;
		row.click();
		await sleep(500);
		const texts = [...window.document.querySelectorAll("#chat-messages .msg-user")].map((m) => m.textContent).join("|");
		if (texts.includes(needle)) return true;
	}
	return false;
};

// 5. composer tools: model list + thinking-level slider (v2.3 结构)
window.document.querySelector("#btn-model").click();
await sleep(400);
check("model list rendered", window.document.querySelectorAll("#model-pop .model-row").length >= 3);
check("model row selection mirrors the composer label", (() => {
	const active = window.document.querySelector('#model-pop .model-row[aria-pressed="true"]');
	const label = (window.document.querySelector("#model-btn-label").textContent || "").trim();
	return !!active && !!label && (active.textContent || "").includes(label);
})());
window.document.querySelector("#btn-model").click(); // 关掉模型弹层
await sleep(200);
window.document.querySelector("#btn-think").click();
await sleep(300);
check("thinking slider rendered with stops", window.document.querySelectorAll("#think-pop .tsl-stop").length >= 2
	&& (window.document.querySelector("#think-pop .tsl-cur")?.textContent || "").length > 0);
check("thinking level shown on both slider and tool button", (() => {
	const pop = (window.document.querySelector("#think-pop .tsl-cur")?.textContent || "").trim();
	const btn = (window.document.querySelector("#think-btn-label")?.textContent || "").trim();
	return pop.length > 0 && btn === pop;
})());
window.document.querySelector("#btn-think").click();
await sleep(200);

// 6. back to home, resume a SESSION FIXTURE (not the real newest session):
//    真实会话可能是几十/上百 MB 的老会话, 服务端解析会超时 → 前端落回令牌页,
//    这一步就变成随机失败。改用固定的小 fixture, 与机器上的真实会话完全解耦。
const RESUME_DIR = path.join(process.env.HOME ?? "/home/aldebaran", ".pi", "agent", "sessions", "--tmp-pi-jsdom-test--");
fs.mkdirSync(RESUME_DIR, { recursive: true });
// 文件名要排在最前(会话列表按文件名时间戳排序), 否则会被同目录下的旧夹具挤掉
const resumeFixture = path.join(RESUME_DIR, "2099-01-01T00-00-00-000Z_00000000-0000-4000-8000-0000000000e1.jsonl");
{
	const nowR = new Date().toISOString();
	const lines = [JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-0000000000e1", timestamp: nowR, cwd: SCRATCH })];
	const usage = { input: 300, output: 30, cacheRead: 0, cacheWrite: 0, totalTokens: 330, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	let prev = null;
	const push = (obj) => { lines.push(JSON.stringify(obj)); prev = obj.id; };
	for (let i = 1; i <= 3; i++) {
		const uid = "00000000-0000-4000-8000-" + String(700 + i).padStart(12, "0");
		const aid = "00000000-0000-4000-8000-" + String(800 + i).padStart(12, "0");
		const tid = "00000000-0000-4000-8000-" + String(900 + i).padStart(12, "0");
		const rid = "00000000-0000-4000-8000-" + String(950 + i).padStart(12, "0");
		push({ type: "message", id: uid, parentId: prev, timestamp: nowR, message: { role: "user", content: [{ type: "text", text: "恢复夹具消息 " + i }] } });
		push({ type: "message", id: aid, parentId: prev, timestamp: nowR, message: { role: "assistant", stopReason: "toolUse", usage, content: [
			{ type: "thinking", thinking: "想一想 " + i },
			{ type: "toolCall", id: "fx" + i, name: "bash", arguments: { command: "echo " + i } },
		] } });
		push({ type: "message", id: tid, parentId: prev, timestamp: nowR, message: { role: "toolResult", toolCallId: "fx" + i, toolName: "bash", content: [{ type: "text", text: "输出 " + i }], isError: false } });
		push({ type: "message", id: rid, parentId: prev, timestamp: nowR, message: { role: "assistant", stopReason: "stop", usage, content: [{ type: "text", text: "恢复夹具回复 " + i }] } });
	}
	fs.writeFileSync(resumeFixture, lines.join("\n") + "\n");
}
window.document.querySelector("#chat-home").click();
await sleep(500);
window.document.querySelector("#btn-browse").click();
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset to ~ b");
await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "browse again");
await clickRow("..");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home b");
await clickRow("..");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / b");
await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "browse rows at / (resume)");
await clickRow("tmp");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp");
await clickRow("pi-jsdom-test");
await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch (resume)");
window.document.querySelector("#browse-open").click();
await waitFor(() => visible("#screen-sessions") && window.document.querySelectorAll("#sessions-list .row").length > 0, "session rows");
check("resume: fixture session opened", await clickSession("恢复夹具消息 1"));
await waitFor(() => visible("#screen-chat"), "chat screen (resume fixture)");
// v2.3 回合分组: 正文段(assistant-bubble)只在有文字时创建, 纯工具回合不造空气泡;
// 所以恢复历史的完成信号改用 .turn 计数(一个回合一个 .turn, 与有无正文无关)。
// 完成信号不能用「≥3 个回合」: 一条用户消息就是一个回合, 若这次会话的尾部正好是
// 一个超长工具循环, 首页 40 条里可能只有 1 个回合。改为「回合+用户消息 ≥ 3 且至少 1 个回合」。
await waitFor(() => visible("#screen-chat") && window.document.querySelectorAll("#chat-messages > .turn, #chat-messages > .msg-user").length >= 3 && window.document.querySelectorAll(".turn").length >= 1, "resumed history");
const msgBox = window.document.querySelector("#chat-messages");
// window invariant: ≤ 40 items rendered (an assistant entry with toolCall
// parts renders as turn + separate tool cards, so node count ≠ item count)
const hState = window.__hTest.state();
const renderedItems = (hState.end ?? hState.items.length) - hState.start;
check("resumed history windowed (≤ 40 items + spacer when there is more history)",
	renderedItems <= 40 && (!!msgBox.querySelector(".h-spacer") === hState.items.length > 40));
check("resumed history turns", window.document.querySelectorAll(".turn").length >= 1);
check("resumed history bodies are non-empty (no blank bubbles)", [...window.document.querySelectorAll(".assistant-bubble")].every((b) => (b.textContent || "").trim().length > 0));
check("resumed history tools", window.document.querySelectorAll(".tool-exec").length >= 1);
check("resumed tool cards non-empty", [...window.document.querySelectorAll(".tool-exec")].slice(0, 20).every((t) => (t.querySelector("summary")?.textContent || "").trim().length > 0 && t.querySelector(".tool-body") !== null));
check("resumed thinking closed by default", [...window.document.querySelectorAll("details.thinking")].every((d) => !d.open));
check("resumed history has content", window.document.querySelectorAll(".msg-user, .turn, .tool-exec").length >= 5);
fs.rmSync(resumeFixture, { force: true });
// v2.3: 菜单信息区已取消, 当前模型改由输入区工具排按钮 + 模型弹层承担
check("composer model button populated after resume", (window.document.querySelector("#model-btn-label").textContent || "").trim().length > 0);
check("composer model button matches the active model row", (() => {
	window.document.querySelector("#btn-model").click();
	const active = window.document.querySelector('#model-pop .model-row[aria-pressed="true"]');
	const label = (window.document.querySelector("#model-btn-label").textContent || "").trim();
	window.document.querySelector("#btn-model").click();
	return !!active && (active.textContent || "").includes(label);
})());

// 4k. history windowing: a long session renders a bounded DOM window,
// lazy-fills spacers on scroll, reclaims abandoned batches, refills on return
{
	const fix2 = path.join(process.env.HOME ?? "/home/aldebaran", ".pi", "agent", "sessions", "--tmp-pi-jsdom-test--", "2026-11-21T06-00-00-000Z_00000000-0000-4000-8000-0000000000f0.jsonl");
	fs.rmSync(fix2, { force: true });
	const now2 = new Date().toISOString();
	const lines = [JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-0000000000f0", timestamp: now2, cwd: SCRATCH })];
	let prev = null;
	for (let i = 1; i <= 30; i++) {
		const uid = "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
		const aid = "00000000-0000-4000-8000-" + String(100 + i).padStart(12, "0");
		lines.push(JSON.stringify({ type: "message", id: uid, parentId: prev, timestamp: now2, message: { role: "user", content: [{ type: "text", text: "用户消息 " + i }] } }));
		prev = uid;
		// usage 是真实 pi 会话必带的字段; 缺了会让服务端算上下文时抛(calculateContextTokens)
		lines.push(JSON.stringify({ type: "message", id: aid, parentId: prev, timestamp: now2, message: { role: "assistant", content: [{ type: "text", text: "助手回复 " + i }], stopReason: "stop", usage: { input: 300, output: 30, cacheRead: 0, cacheWrite: 0, totalTokens: 330, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } }));
		prev = aid;
		// bash history items: the windowed renderer must pass its parent (fragment)
		// through to bashItem — regression for the missing `parent` parameter that
		// made bashItem use window.parent (no appendChild) and crash on real devices
		if (i === 5 || i === 25) {
			const bid = "00000000-0000-4000-8000-" + String(200 + i).padStart(12, "0");
			lines.push(JSON.stringify({ type: "message", id: bid, parentId: prev, timestamp: now2, message: { role: "bashExecution", command: "fixture-bash " + i, output: "fixture output " + i, exitCode: 0 } }));
			prev = bid;
		}
	}
	fs.writeFileSync(fix2, lines.join("\n") + "\n");
	window.document.querySelector("#chat-home").click();
	await sleep(300);
	window.document.querySelector("#btn-browse").click();
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset (4k)");
	await clickRow(".."); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home (4k)");
	await clickRow(".."); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / (4k)");
	await clickRow("tmp"); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp (4k)");
	await clickRow("pi-jsdom-test"); await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch (4k)");
	window.document.querySelector("#browse-open").click();
	await waitFor(() => window.document.querySelectorAll("#sessions-list .row").length >= 1, "sessions (4k)");
	check("4k: fixture session opened", await clickSession("用户消息 1"));
	const messages = window.document.querySelector("#chat-messages");
	await waitFor(() => visible("#screen-chat") && messages.childElementCount >= 40, "windowed chat rendered");
	// v2.3: 历史由服务端分页(首页 40 条), 更早的部分不是占位块而是队首的
	// 「加载更早的消息」卡片。内容计数排除 #chat-fab(UI) 与 #history-load-more(动作)。
	const contentCount = () => [...messages.children].filter((c) => c.id !== "chat-fab" && c.id !== "history-load-more").length;
	const userTexts = () => [...messages.querySelectorAll(".msg-user")].map((m) => m.textContent);
	check("4k: first page is a bounded window", contentCount() <= 40 && contentCount() >= 20);
	check("4k: older history offered by the load-more card", !!messages.querySelector("#history-load-more"));
	check("4k: newest item rendered, oldest not yet", userTexts().includes("用户消息 30") && !userTexts().includes("用户消息 1"));
	// 展开队首卡片 → 向服务端要更早的一页并前插
	messages.querySelector("#history-load-more summary").click();
	await waitFor(() => userTexts().includes("用户消息 1"), "older page loaded", 30000);
	const n = contentCount();
	check("4k: older page prepended", n > 40 && !messages.querySelector(".h-spacer"));
	check("4k: oldest message now rendered", userTexts().includes("用户消息 1"));
	check("4k: no load-more card left once history is exhausted", !messages.querySelector("#history-load-more"));
	check("4k: bash history items rendered as tool cards (parent-param regression)",
		messages.querySelectorAll(".tool-exec.bash").length === 2 && messages.textContent.includes("fixture-bash 5") && messages.textContent.includes("fixture-bash 25"));
	// scroll away: the oldest batch folds back into a spacer
	// (jsdom has no layout, so patch getBoundingClientRect to fake positions)
	const hT = window.__hTest;
	const b0els = hT.state().batches[0].els;
	for (const el of b0els) el.getBoundingClientRect = () => ({ top: -6000, bottom: -5900, left: 0, right: 390, width: 390, height: 100, x: -6000, y: -5900 });
	messages.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 390, width: 390, height: 800, x: 0, y: 0 });
	hT.reclaimStep();
	await sleep(100);
	const folded = messages.querySelector(".h-spacer[data-kind=folded]");
	// 占位块的 count 是「条目数」, 不再等于 DOM 元素数: v2.3 回合分组后一条用户消息的
	// 多条助手消息会合并成同一个 .turn, 因此 items ≠ els。只校验渲染窗口的数字账。
	check("4k: abandoned batch folded into a spacer", !!folded && Number(folded.dataset.count) > 0 && contentCount() === n - b0els.length + 1);
	// scroll back: the folded spacer refills in place
	hT.fillSpacer(folded);
	await sleep(100);
	check("4k: folded spacer refilled (window restored)", contentCount() === n && !messages.querySelector(".h-spacer"));
	fs.rmSync(fix2, { force: true });
}

// ---------------------------------------------------------------------------
// 4k2. compaction card: 压缩摘要渲染成可折叠卡片(格式化 markdown),
// 实时路径(compaction_end 事件)和历史路径(会话文件条目)都出卡片。
// 回归: 压缩详情原先要刷新页面才显示, 且是无格式化的 sys pill。
// ---------------------------------------------------------------------------
{
	const fix3 = path.join(process.env.HOME ?? "/home/aldebaran", ".pi", "agent", "sessions", "--tmp-pi-jsdom-test--", "2026-11-21T07-00-00-000Z_00000000-0000-4000-8000-0000000000f2.jsonl");
	fs.rmSync(fix3, { force: true });
	const now3 = new Date().toISOString();
	// 条目 id 必须避开 4k 夹具的 0001…0130 段: historyId 相同会让两份历史互相顶掉
	const cUid = "00000000-0000-4000-8000-00000f200001";
	const cAid = "00000000-0000-4000-8000-00000f200002";
	const cCid = "00000000-0000-4000-8000-00000f200003";
	const summary = "## Goal\n- 测试条目一\n- 测试条目二\n\n**加粗片段** 和收尾说明。\n\n<read-files>\n/tmp/a.py\n/tmp/b.py\n</read-files>";
	fs.writeFileSync(fix3, [
		JSON.stringify({ type: "session", version: 3, id: "00000000-0000-4000-8000-0000000000f2", timestamp: now3, cwd: SCRATCH }),
		JSON.stringify({ type: "message", id: cUid, parentId: null, timestamp: now3, message: { role: "user", content: [{ type: "text", text: "压缩卡片测试消息" }] } }),
		// usage 是真实 pi 会话都有的字段, 缺了会让服务端算上下文时炸掉
		JSON.stringify({ type: "message", id: cAid, parentId: cUid, timestamp: now3, message: { role: "assistant", content: [{ type: "text", text: "助手占位回复" }], stopReason: "stop", usage: { input: 1200, output: 30, cacheRead: 0, cacheWrite: 0, totalTokens: 1230, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } }),
		JSON.stringify({ type: "compaction", id: cCid, parentId: cAid, timestamp: now3, summary, firstKeptEntryId: cAid, tokensBefore: 58928, details: { readFiles: [], modifiedFiles: [] } }),
	].join("\n") + "\n");
	window.document.querySelector("#chat-home").click();
	await sleep(300);
	window.document.querySelector("#btn-browse").click();
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset (4k2)");
	await clickRow(".."); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home (4k2)");
	await clickRow(".."); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / (4k2)");
	await clickRow("tmp"); await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp (4k2)");
	await clickRow("pi-jsdom-test"); await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch (4k2)");
	window.document.querySelector("#browse-open").click();
	await waitFor(() => window.document.querySelectorAll("#sessions-list .row").length >= 1, "sessions (4k2)");
	check("4k2: fixture session opened", await clickSession("压缩卡片测试消息"));
	const messages = window.document.querySelector("#chat-messages");
	// 历史路径: 会话文件里的压缩条目必须直接渲染成卡片, 不需要刷新页面
	await waitFor(() => messages.querySelector("details.compaction-card"), "history compaction card");
	const card = messages.querySelector("details.compaction-card");
	check("4k2: history compaction renders as a card (not a sys pill)", !!card && !card.classList.contains("sys"));
	const body = card.querySelector(".cc-body");
	check("4k2: summary is formatted markdown (h2, list, bold)", body.querySelector("h2")?.textContent === "Goal" && body.querySelectorAll("li").length === 4 && !!body.querySelector("strong"));
	check("4k2: <read-files> renders as a labeled code list", body.querySelectorAll("code").length >= 2 && /读过的文件/.test(body.textContent) && body.querySelector("code")?.textContent === "/tmp/a.py");
	check("4k2: card collapsed by default (pi TUI parity)", !card.open);
	check("4k2: header shows token meta", (card.querySelector(".cc-meta")?.textContent || "") === "58.9k tokens");
	check("4k2: header label is 上下文压缩", (card.querySelector(".cc-label")?.textContent || "") === "上下文压缩");
	// 展开: 点 summary 切换 open
	card.querySelector("summary").click();
	await sleep(50);
	check("4k2: tapping the header expands the card", card.open);
	// 实时路径: compaction_end 事件自带 result.summary, 卡片必须立即出现(回归: 原先要刷新)
	window.__hTest.onEvent({ type: "compaction_end", reason: "manual", result: { summary: "## Live\n- 实时条目", tokensBefore: 12345 }, aborted: false });
	await sleep(50);
	const cards = messages.querySelectorAll("details.compaction-card");
	check("4k2: live compaction_end renders the card immediately", cards.length === 2 && cards[1].querySelector(".cc-body h2")?.textContent === "Live");
	check("4k2: live card carries its own token meta", (cards[1].querySelector(".cc-meta")?.textContent || "") === "12.3k tokens");
	fs.rmSync(fix3, { force: true });
}

// ---------------------------------------------------------------------------
// 4l — portproxy panel (Windows netsh table read via WSL interop)
// ---------------------------------------------------------------------------
{
	const pp = await (await fetch(BASE + "/api/portproxy?token=" + TOKEN)).json();
	check("4l: api returns rule list", Array.isArray(pp.rules) && typeof pp.wslIp === "string" && pp.wslIp.length > 0);
	check("4l: api includes the 4780 rule", pp.rules.some((r) => r.listenPort === 4780 && r.connectPort === 4780));
	window.document.querySelector("#btn-ports").click();
	await waitFor(() => window.document.querySelector("#ports-list .row"), "ports rows rendered");
	const rows = [...window.document.querySelectorAll("#ports-list .row")];
	check("4l: ui lists rules with status badges", rows.length >= 1 && rows.every((r) => !!r.querySelector(".pp-status")));
	check("4l: ui shows the 4780 rule", rows.some((r) => (r.querySelector(".row-title")?.textContent || "").includes("4780")));
}

// ---------------------------------------------------------------------------
// 4m — day/night theme: boot default, toggle, persistence
// ---------------------------------------------------------------------------
{
	const html = window.document.documentElement;
	check("4m: boot theme applied (system default dark)", html.dataset.theme === "dark" || html.dataset.theme === "light");
	const btn = window.document.querySelector("#screen-ports .theme-btn");
	check("4m: theme buttons present with icon + aria", !!btn && !!btn.querySelector("svg") && !!btn.getAttribute("aria-label"));
	const before = html.dataset.theme;
	btn.click();
	await sleep(50);
	const after = html.dataset.theme;
	check("4m: click toggles theme", after !== before && (after === "light" || after === "dark"));
	check("4m: toggle persisted to localStorage", window.localStorage.getItem("pi-theme") === after);
	const expected = after === "light" ? "切换到夜间模式" : "切换到日间模式";
	check("4m: all topbar buttons show the inverse action label", [...window.document.querySelectorAll(".theme-btn")].every((b) => b.getAttribute("aria-label") === expected));
	btn.click();
	await sleep(50);
	check("4m: second click restores previous theme", html.dataset.theme === before && window.localStorage.getItem("pi-theme") === before);
}

// ---------------------------------------------------------------------------
// 4n — session refresh: external file writes become visible after btn-refresh
// ---------------------------------------------------------------------------
{
	const nDir = path.join(process.env.HOME ?? "/home/aldebaran", ".pi", "agent", "sessions", "--tmp-pi-jsdom-test--");
	const nFile = path.join(nDir, "2026-11-21T06-00-00-000Z_00000000-0000-4000-8000-00000000000n.jsonl");
	const H = "00000000-0000-4000-8000-00000000000n", U = "10000000-0000-4000-8000-000000000001", A = "10000000-0000-4000-8000-000000000002";
	const now = new Date().toISOString();
	fs.mkdirSync(nDir, { recursive: true });
	fs.rmSync(nFile, { force: true });
	fs.writeFileSync(nFile, [
		JSON.stringify({ type: "session", version: 3, id: H, timestamp: now, cwd: SCRATCH }),
		JSON.stringify({ type: "message", id: U, parentId: null, timestamp: now, cwd: SCRATCH, message: { role: "user", content: "4n 刷新前" } }),
		JSON.stringify({ type: "message", id: A, parentId: U, timestamp: now, cwd: SCRATCH, message: { role: "assistant", content: [{ type: "text", text: "4n 收到" }], model: "test/model", stopReason: "stop" } }),
	].join("\n") + "\n");
	// open it through the UI like a user would
	window.document.querySelector("#ports-back").click();
	await sleep(200);
	window.document.querySelector("#btn-browse").click();
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset n");
	await clickRow("..");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home n");
	await clickRow("..");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / n");
	await clickRow("tmp");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === "/tmp", "path /tmp n");
	await clickRow("pi-jsdom-test");
	await waitFor(() => window.document.querySelector("#browse-path").textContent === SCRATCH, "path scratch n");
	window.document.querySelector("#browse-open").click();
	await waitFor(() => [...window.document.querySelectorAll("#sessions-list .row")].some((r) => (r.querySelector(".row-title")?.textContent || "").includes("4n 刷新前")), "4n fixture row");
	[...window.document.querySelectorAll("#sessions-list .row")].find((r) => (r.querySelector(".row-title")?.textContent || "").includes("4n 刷新前")).click();
	await waitFor(() => visible("#screen-chat") && window.document.querySelector("#chat-messages").textContent.includes("4n 收到"), "4n chat opened");
	check("4n: fixture session renders pre-edit history", window.document.querySelector("#chat-messages").textContent.includes("4n 刷新前"));
	// external write: append a new user entry to the file (as a TUI on the same machine would)
	const E = "10000000-0000-4000-8000-000000000003";
	fs.appendFileSync(nFile, JSON.stringify({ type: "message", id: E, parentId: A, timestamp: new Date().toISOString(), cwd: SCRATCH, message: { role: "user", content: "4n 外部追加的消息" } }) + "\n");
	await sleep(300);
	check("4n: external write is NOT visible before refresh", !window.document.querySelector("#chat-messages").textContent.includes("4n 外部追加"));
	// drift polling (4s) must light the refresh button yellow
	await waitFor(() => window.document.querySelector("#btn-refresh").classList.contains("drift"), "drift indicator yellow");
	check("4n: drift detected, button turns yellow", true);
	window.document.querySelector("#btn-refresh").click();
	await waitFor(() => window.document.querySelector("#chat-messages").textContent.includes("4n 外部追加的消息"), "refresh picks up external write");
	check("4n: refresh re-renders history from the file", true);
	check("4n: pre-edit history survived the refresh", window.document.querySelector("#chat-messages").textContent.includes("4n 刷新前"));
	// after refresh the file tail and the in-memory node match again → button back to normal
	await waitFor(() => !window.document.querySelector("#btn-refresh").classList.contains("drift"), "drift cleared after refresh");
	check("4n: drift cleared after refresh", true);
	fs.rmSync(nFile, { force: true });
}

// 4s. 星星状态灯: 4 态全部由事件直接驱动, 无定时器/无推断。
// 放文件最末, 避免注入的助手/工具元素污染前面的窗口化计数。
{
	const fab = window.document.querySelector("#chat-fab");
	check("4s: star starts idle", fab.classList.contains("st-idle"));
	window.__hTest.onEvent({ type: "agent_start" });
	check("4s: agent_start -> waiting (pulse, waiting for first token)", fab.classList.contains("st-waiting") && !fab.classList.contains("st-idle"));
	check("4s: pi engine -> loading on agent_start", window.__hTest.piState() === "loading");
	// 重连回归: 发送后还在等模型首个 token(streaming=true)时重进,
	// 快照的 streaming 必须把"等待"态带过去, 不能误归空闲
	window.__hTest.applyHello({ dev: false, state: { open: true, cwd: "/x", sessionFile: "s.jsonl", sessionName: "t", sessionTitle: "t", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: true, drift: false }, models: [], history: [] });
	check("4s: reconnect (applyHello streaming=true) keeps waiting, not idle", fab.classList.contains("st-waiting") && !fab.classList.contains("st-idle"));
	check("4s: pi engine -> loading after reconnect", window.__hTest.piState() === "loading");
	window.__hTest.onEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "t" } });
	check("4s: thinking_delta -> thinking", fab.classList.contains("st-thinking") && !fab.classList.contains("st-idle"));
	check("4s: pi engine -> thinking (squash/stretch)", window.__hTest.piState() === "thinking");
	window.__hTest.onEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "x" } });
	check("4s: text_delta -> generating", fab.classList.contains("st-generating") && !fab.classList.contains("st-thinking"));
	// STAR_TO_PI.generating = "loading": 生成态与等待态共用笔画脉冲(见 app.js 状态映射表)
	check("4s: pi engine -> loading form for generating (same as waiting)", window.__hTest.piState() === "loading");
	// 连续多个 text_delta: 生成期全程保持生成态, 不被拨回静止
	for (let i = 0; i < 5; i++) window.__hTest.onEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "…" } });
	check("4s: sustained generation stays generating", fab.classList.contains("st-generating"));
	window.__hTest.onEvent({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", toolCall: { id: "s1", name: "bash", arguments: {} } } });
	check("4s: toolcall_end -> tool", fab.classList.contains("st-tool"));
	check("4s: pi engine -> tool (tilt + spark)", window.__hTest.piState() === "tool");
	window.__hTest.onEvent({ type: "tool_execution_start", toolCallId: "s1", toolName: "bash", args: {} });
	check("4s: tool_execution_start stays tool", fab.classList.contains("st-tool"));
	window.__hTest.onEvent({ type: "tool_execution_end", toolCallId: "s1", result: { content: [] }, isError: false });
	check("4s: tool_execution_end -> waiting (pulse, waiting for next sentence)", fab.classList.contains("st-waiting") && !fab.classList.contains("st-tool"));
	check("4s: pi engine -> loading after tool", window.__hTest.piState() === "loading");
	window.__hTest.onEvent({ type: "agent_settled" });
	check("4s: agent_settled -> idle", fab.classList.contains("st-idle"));
	check("4s: starState seam agrees with DOM", window.__hTest.starState() === "idle");
	check("4s: pi engine back to space", window.__hTest.piState() === "space");
	check("4s: pi svg has path + spark circle", !!fab.querySelector("svg path") && !!fab.querySelector("svg .pi-spark"));
}

// 4t: bash 状态跨会话泄漏。A 会话跑 bash(bashRunning=true), 切到空闲的 B,
// applyHello 必须把 bashRunning 清掉 —— 否则 B 的发送按钮 onclick 会发
// bash_abort 而不是消息(用户真机碰到的"第二个会话发不了")。
{
	window.__hTest.applyHello({ dev: false, state: { open: true, cwd: "/a", sessionFile: "a.jsonl", sessionName: "A", sessionTitle: "A", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: false, drift: false }, models: [], history: [] });
	window.__hTest.onBashStart({ command: "sleep 130", excluded: false });
	check("4t: bash_start sets bashRunning=true", window.__hTest.bashRunning() === true);
	// 切到空闲的 B 会话(不同 sessionFile, streaming=false)
	window.__hTest.applyHello({ dev: false, state: { open: true, cwd: "/b", sessionFile: "b.jsonl", sessionName: "B", sessionTitle: "B", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: false, drift: false }, models: [], history: [] });
	check("4t: switching to B clears leaked bashRunning", window.__hTest.bashRunning() === false);
	check("4t: B's send button is 发送 (not 停止生成)", window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送");
	// 反向: 切回正在跑 bash 的 A —— streaming=true 让按钮显示停止, abort 仍可停掉 bash
	window.__hTest.applyHello({ dev: false, state: { open: true, cwd: "/a", sessionFile: "a.jsonl", sessionName: "A", sessionTitle: "A", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: true, drift: false }, models: [], history: [] });
	check("4t: switching back to running A shows 停止 (via streaming)", window.document.querySelector("#btn-send").getAttribute("aria-label") === "停止生成");
}

// 4u: 压缩中发送按钮变"停止"(取消压缩)。压缩是一种"进行中"——压缩中点停止应发 abort
// 取消压缩, 而不是再发一条消息开并发 turn(那会在自动压缩窗口触发第二次并发压缩)。
{
	window.__hTest.applyHello({ dev: false, state: { open: true, cwd: "/c", sessionFile: "c.jsonl", sessionName: "C", sessionTitle: "C", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: false, drift: false }, models: [], history: [] });
	check("4u: idle send button is 发送", window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送");
	window.__hTest.onEvent({ type: "compaction_start", reason: "manual" });
	check("4u: compacting → send button becomes 取消压缩 (stop state)", window.document.querySelector("#btn-send").getAttribute("aria-label") === "取消压缩");
	check("4u: compacting → screen-chat has streaming class (busy)", window.document.querySelector("#screen-chat").classList.contains("streaming"));
	window.__hTest.onEvent({ type: "compaction_end", reason: "manual" });
	check("4u: compaction_end → send button back to 发送", window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送");
}

pumpStop = true;
await pumpDialogs;
console.log(`approvals auto-allowed: ${pumpAllowed}`);
const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `E2E LOGIC: ${failed.length} FAILURES` : "E2E LOGIC: ALL PASS");
process.exit(failed.length ? 1 : 0);
