// probe-history.mjs — replicate the phone's exact scenario in jsdom:
// load app, WS connect (home), then POST /api/open with the LIVE session file,
// wait for the pushed hello+history, count rendered elements, catch errors.
import { JSDOM } from "jsdom";
import fs from "node:fs";
import path from "node:path";
import WebSocket from "ws";

const base = "http://127.0.0.1:4780";
const token = fs.readFileSync(process.env.HOME + "/.pi-mobile/token", "utf8").trim();
const file = process.argv[2];

const html = fs.readFileSync(path.join("web", "index.html"), "utf8");
const js = fs.readFileSync(path.join("web", "app.js"), "utf8");
const errors = [];

class FakeWS {
	static OPEN = 1;
	static CLOSED = 3;
	constructor(url) {
		this.url = url;
		this.readyState = 0;
		this._real = new WebSocket(url.replace(/^http/, "ws"));
		this._real.on("open", () => { this.readyState = 1; this.onopen && this.onopen(); });
		this._real.on("message", (data) => { this.onmessage && this.onmessage({ data: data.toString() }); });
		this._real.on("close", () => { this.readyState = 3; this.onclose && this.onclose(); });
		this._real.on("error", () => {});
	}
	send(d) { this._real.send(d); }
	close() { this._real.close(); }
}

const dom = new JSDOM(html, { url: base + "/?token=" + token, runScripts: "outside-only", pretendToBeVisual: true });
const { window } = dom;
window.onerror = (msg) => errors.push("onerror: " + msg);
window.addEventListener("unhandledrejection", (e) => errors.push("unhandledrejection: " + String(e.reason?.message || e.reason)));
window.confirm = () => true;
window.alert = () => {};
window.fetch = (url, opts) => {
	const u = String(url);
	return fetch(u.startsWith("http") ? u : base + u, opts);
};
window.WebSocket = FakeWS;
window.navigator.clipboard = { writeText: async () => {} };

window.eval(js);
await new Promise((r) => setTimeout(r, 1500));
console.log("screen after load:", window.document.querySelector(".screen:not(.hidden)")?.id);

const res = await window.fetch("/api/open", {
	method: "POST",
	headers: { "Content-Type": "application/json" },
	body: JSON.stringify({ cwd: "/home/aldebaran/workspace/mobile-app", sessionFile: file }),
});
console.log("open status:", res.status);
await new Promise((r) => setTimeout(r, 6000));

const d = window.document;
console.log("turns:", d.querySelectorAll(".turn").length);
console.log("assistant bubbles:", d.querySelectorAll(".assistant-bubble").length);
console.log("tool cards:", d.querySelectorAll(".tool").length);
console.log("user bubbles:", d.querySelectorAll(".msg-user").length);
console.log("thinking blocks:", d.querySelectorAll("details.thinking").length);
console.log("chat scrollHeight:", d.querySelector(".chat")?.scrollHeight);
console.log("ERRORS:", errors.length ? errors : "none");
process.exit(0);
