// bash 状态跨会话泄漏的最小回归测试(不依赖 LLM)。
// 复现用户真机 bug: A 会话跑 bash(bashRunning=true) → 切到空闲的 B,
// applyHello 必须清掉 bashRunning, 否则 B 的发送按钮 onclick 发 bash_abort 而非消息。
import { JSDOM, VirtualConsole } from "jsdom";
import RealWS from "ws";
import fs from "node:fs";
import path from "node:path";

const TOKEN = fs.readFileSync(path.join(process.env.HOME, ".pi-mobile/token"), "utf8").trim();
const BASE = `http://127.0.0.1:${process.env.PI_MOBILE_TEST_PORT || 4783}`;

class FakeWS {
	static OPEN = 1;
	constructor(url) {
		this.url = url; this.readyState = 0;
		this.onopen = this.onmessage = this.onclose = this.onerror = null;
		this._real = new RealWS(url);
		this._real.on("open", () => { this.readyState = 1; this.onopen?.({}); });
		this._real.on("message", (d) => this.onmessage?.({ data: d.toString() }));
		this._real.on("close", (code, reason) => { this.readyState = 3; this.onclose?.({ code, reason: String(reason) }); });
		this._real.on("error", (e) => this.onerror?.(e));
	}
	send(d) { this._real.send(d); }
	close(code, reason) { this._real.close(code, reason); }
}
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => console.log("JSDOM ERROR:", e.message, e.detail ?? ""));
const dom = new JSDOM(fs.readFileSync(path.join(import.meta.dirname, "..", "web", "index.html"), "utf8"), {
	url: `${BASE}/?token=${TOKEN}`, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc,
});
const { window } = dom;
window.confirm = () => true;
window.WebSocket = FakeWS;
window.IntersectionObserver = class {
	constructor(cb) { this.cb = cb; }
	observe() {} unobserve() {} disconnect() {}
};
window.fetch = (url, opts) => fetch(new URL(url, BASE).toString(), opts);
const script = fs.readFileSync(path.join(import.meta.dirname, "..", "web", "app.js"), "utf8");
window.eval(script);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, cond) => { results.push([name, !!cond]); console.log((cond ? "PASS" : "FAIL"), name); };
const waitFor = async (fn, what, timeout = 30000) => {
	const t0 = Date.now();
	while (Date.now() - t0 < timeout) { if (fn()) return true; await sleep(200); }
	throw new Error("timeout waiting for: " + what);
};

try {
	await waitFor(() => window.document.querySelector("#screen-home") && !window.document.querySelector("#screen-home").classList.contains("hidden"), "home screen");
	console.log("booted, running bash-leak assertions…");
	const h = window.__hTest;
	const helloA = { dev: false, state: { open: true, cwd: "/a", sessionFile: "a.jsonl", sessionName: "A", sessionTitle: "A", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: false, drift: false }, models: [], history: [] };
	const helloB = { dev: false, state: { open: true, cwd: "/b", sessionFile: "b.jsonl", sessionName: "B", sessionTitle: "B", model: "m", thinkingLevel: 1, contextUsage: null, compacting: false, streaming: false, drift: false }, models: [], history: [] };
	h.applyHello(helloA);
	h.onBashStart({ command: "sleep 130", excluded: false });
	check("bash_start sets bashRunning=true", h.bashRunning() === true);
	// 关键: 切到空闲的 B, bashRunning 必须被清掉(修复点)
	h.applyHello(helloB);
	check("switching to idle B clears leaked bashRunning", h.bashRunning() === false);
	check("B's send button aria-label is 发送 (not 停止生成)", window.document.querySelector("#btn-send").getAttribute("aria-label") === "发送");
	// 反向: 切回正在跑的 A(streaming=true) → 按钮显示停止, abort 仍可停掉 bash
	h.applyHello({ ...helloA, state: { ...helloA.state, streaming: true } });
	check("switching back to running A shows 停止生成 (via streaming)", window.document.querySelector("#btn-send").getAttribute("aria-label") === "停止生成");
} catch (e) { console.log("FAIL", e.message); results.push(["exception", false]); }

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `BASH-LEAK: ${failed.length} FAILURES` : "BASH-LEAK: ALL PASS");
process.exit(failed.length ? 1 : 0);
