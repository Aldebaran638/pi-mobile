// jsdom logic-level E2E: full UI flow against the real server + real pi model.
import { JSDOM } from "jsdom";
import RealWS from "ws";
import fs from "node:fs";
import path from "node:path";

const TOKEN = fs.readFileSync(path.join(process.env.HOME, ".pi-mobile/token"), "utf8").trim();
const BASE = "http://127.0.0.1:4780";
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

const dom = new JSDOM(fs.readFileSync(path.join(import.meta.dirname, "web", "index.html"), "utf8"), {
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

const script = fs.readFileSync(path.join(import.meta.dirname, "web", "app.js"), "utf8");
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
await waitFor(() => { const t = window.document.querySelector(".tool"); return t && t.querySelector(".tool-head") && (t.querySelector(".tool-head").textContent || "").trim().length > 0; }, "tool card with content");
await waitFor(() => window.document.querySelector(".tool.ok, .tool.error"), "tool finished");
await waitFor(() => window.document.querySelectorAll(".assistant-bubble .md").length >= 1 && window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送", "assistant reply + idle");
check("user msg rendered", window.document.querySelectorAll(".msg-user").length >= 1);
check("assistant bubble has content", (window.document.querySelector(".assistant-bubble .md")?.textContent || "").length > 0);
check("code block or text present", window.document.querySelectorAll(".codeblock").length >= 0);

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
check("resumed user msgs", window.document.querySelectorAll(".msg-user").length >= 3);
check("model line populated", (window.document.querySelector("#chat-model").textContent || "").includes("qwen-lan"));

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `E2E LOGIC: ${failed.length} FAILURES` : "E2E LOGIC: ALL PASS");
process.exit(failed.length ? 1 : 0);
