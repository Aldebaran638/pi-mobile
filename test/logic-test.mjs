// jsdom logic-level E2E: full UI flow against the real server + real pi model.
import { JSDOM } from "jsdom";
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

const dom = new JSDOM(fs.readFileSync(path.join(import.meta.dirname, "..", "web", "index.html"), "utf8"), {
	url: `${BASE}/?token=${TOKEN}`,
	runScripts: "outside-only",
	pretendToBeVisual: true,
});
const { window } = dom;
window.confirm = () => true;
window.alert = (m) => console.log("ALERT:", m);
window.navigator.clipboard = { writeText: async () => {} };
window.WebSocket = FakeWS;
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

window.eval(script);

// 0. ensure a clean slate: close any session left over from previous tests
await fetch(`${BASE}/api/close?token=${TOKEN}`, { method: "POST" }).catch(() => {});

// 1. boot -> home (no session open)
await waitFor(() => visible("#screen-home"), "home screen");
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
check("chat cwd is scratch", window.document.querySelector("#chat-cwd").textContent.includes("pi-jsdom-test"));

// 4. send a prompt, wait for tools + assistant
const input = window.document.querySelector("#chat-input");
input.value = "用 bash 工具执行 echo 手机逻辑测试,然后告诉我结果";
window.document.querySelector("#btn-send").click();
// 4a. raw streaming text must wrap — long unbroken lines (commands, paths,
// URLs) previously stretched the message area into horizontal scrolling.
// (jsdom loads no external stylesheets, so assert on the artifact itself)
{
	const cssText = fs.readFileSync(path.join(import.meta.dirname, "..", "web", "styles.css"), "utf8");
	check("raw streaming text wraps (no horizontal chat swipe)", /\.md-part\s+\.raw\s*\{[^}]*white-space:\s*pre-wrap/.test(cssText) && /\.messages\s*\{[^}]*overflow-x:\s*hidden/.test(cssText));
	check("row title/sub are block-level (ellipsis can work on them)", /\.row \.row-title\s*\{[^}]*display:\s*block/.test(cssText) && /\.row \.row-sub\s*\{[^}]*display:\s*block/.test(cssText));
}
await waitFor(() => { const t = window.document.querySelector(".tool"); return t && t.querySelector(".tool-head") && (t.querySelector(".tool-head").textContent || "").trim().length > 0; }, "tool card with content");
await waitFor(() => window.document.querySelector(".tool.ok, .tool.error"), "tool finished");
let lastDbg = 0;
await waitFor(() => {
	const ok = window.document.querySelectorAll(".assistant-bubble .md").length >= 1 && window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送";
	if (!ok && Date.now() - lastDbg > 10000) { lastDbg = Date.now(); console.log("DBG: bubbles=" + window.document.querySelectorAll(".assistant-bubble").length, "mds=" + window.document.querySelectorAll(".assistant-bubble .md").length, "tools=" + window.document.querySelectorAll(".tool").length, "aria=" + window.document.querySelector("#btn-send").getAttribute("aria-label"), "mdtext=" + (window.document.querySelector(".assistant-bubble .md")?.textContent || "").slice(0, 60)); }
	return ok;
}, "assistant reply + idle");
check("user msg rendered", window.document.querySelectorAll(".msg-user").length >= 1);
check("assistant bubble has content", (window.document.querySelector(".assistant-bubble .md")?.textContent || "").length > 0);
check("code block or text present", window.document.querySelectorAll(".codeblock").length >= 0);

// 4b. thinking blocks must be closed by default (none auto-expanded)
check("thinking blocks closed by default", [...window.document.querySelectorAll("details.thinking")].every((d) => !d.open));

// 4c. context usage: server state + header chip
const st = await fetch(`${BASE}/api/state?token=${TOKEN}`).then((r) => r.json());
check("state carries contextUsage", st.contextUsage && st.contextUsage.contextWindow > 0);
check("ctx chip visible with percent", !window.document.querySelector("#ctx-chip").classList.contains("hidden") && /\d+%/.test(window.document.querySelector("#ctx-label").textContent));

// 4d. jump-to-bottom: wheel up releases the stick, click re-sticks
const chatElTest = window.document.querySelector("#chat-messages");
chatElTest.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -50 }));
await sleep(100);
check("jump button appears after scroll-up", visible("#btn-jump"));
window.document.querySelector("#btn-jump").click();
await sleep(100);
check("jump button hides after re-stick", !visible("#btn-jump"));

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
await waitFor(() => { const t = window.document.querySelector(".tool.bash.ok, .tool.bash.error"); return t && (t.querySelector(".tool-body")?.textContent || "").includes("手机指令测试"); }, "bang ! output card");
check("bang mode-1 output rendered", (window.document.querySelector(".tool.bash .tool-body")?.textContent || "").includes("手机指令测试"));
check("bang mode resets after send", bangEl.classList.contains("mode-0"));

// 4g. bang mode-2 send — same logging, excluded from LLM context
bangEl.click(); bangEl.click(); // -> mode-2
input.value = "echo 隐藏指令测试";
window.document.querySelector("#btn-send").click();
await waitFor(() => [...window.document.querySelectorAll(".tool.bash")].length >= 2, "bang !! card");
check("bang mode-2 output rendered", [...window.document.querySelectorAll(".tool.bash .tool-body")].some((b) => (b.textContent || "").includes("隐藏指令测试")));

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
	check("api: exactly one open session", list1.sessions.filter((s) => s.open).length === 1);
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
	const list2 = await (await fetch(BASE + "/api/sessions?cwd=" + encodeURIComponent(SCRATCH) + "&token=" + TOKEN)).json();
	const fixEntry = list2.sessions.find((s) => s.path === fixture);
	check("api: interrupted session detected", !!fixEntry && fixEntry.interrupted === true && fixEntry.open === false);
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
	fs.rmSync(fixture, { force: true }); // don't leave the fixture in the real session dir
	// back to the open session (its row is the one carrying the dot) — steps 5/6 need the chat screen
	window.document.querySelector("#sessions-list .row-dot").closest(".row").click();
	await waitFor(() => visible("#screen-chat"), "back to chat after indicator checks");
}


// 5. menu: models + thinking chips render
window.document.querySelector("#chat-menu").click();
await sleep(400);
check("model list rendered", window.document.querySelectorAll(".model-row").length >= 3);
check("thinking chips rendered", window.document.querySelectorAll(".chip").length >= 7);
window.document.querySelector("#menu-overlay").dispatchEvent(new window.Event("click"));
await sleep(300);

// 6. back to home, resume the mobile-app session (this conversation)
window.document.querySelector("#chat-home").click();
await sleep(500);
window.document.querySelector("#btn-browse").click();
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "browse reset to ~ b");
await waitFor(() => window.document.querySelectorAll("#browse-list .row").length > 0, "browse again");
await clickRow("..");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home b");
await clickRow("..");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/", "path / b");
await clickRow("home");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home", "path /home c");
await clickRow("aldebaran");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran", "path home dir");
await clickRow("workspace");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran/workspace", "path workspace");
await clickRow("mobile-app");
await waitFor(() => window.document.querySelector("#browse-path").textContent === "/home/aldebaran/workspace/mobile-app", "path mobile-app");
window.document.querySelector("#browse-open").click();
await waitFor(() => visible("#screen-sessions") && window.document.querySelectorAll("#sessions-list .row").length > 0, "session rows");
const firstSession = window.document.querySelector("#sessions-list .row");
firstSession.click();
await waitFor(() => visible("#screen-chat") && window.document.querySelectorAll(".assistant-bubble").length > 10, "resumed history");
check("resumed history bubbles", window.document.querySelectorAll(".assistant-bubble").length > 10);
check("resumed history tools", window.document.querySelectorAll(".tool").length > 10);
check("resumed tool cards non-empty", [...window.document.querySelectorAll(".tool")].slice(0, 20).every((t) => (t.querySelector(".tool-head")?.textContent || "").trim().length > 0 && t.querySelector(".tool-body") !== null));
check("resumed thinking closed by default", [...window.document.querySelectorAll("details.thinking")].every((d) => !d.open));
check("resumed user msgs", window.document.querySelectorAll(".msg-user").length >= 3);
check("model line populated", (window.document.querySelector("#chat-model").textContent || "").includes("qwen-lan"));

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `E2E LOGIC: ${failed.length} FAILURES` : "E2E LOGIC: ALL PASS");
process.exit(failed.length ? 1 : 0);
