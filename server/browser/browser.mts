// Per-host shared Chromium driven over CDP: one persistent profile (shared logins),
// pages owned by the session that opened them, human takeover per session.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";

export interface BrowserPageInfo { id: string; url: string; title: string; active: boolean; favicon?: string }
export interface BrowserState { pages: BrowserPageInfo[]; activeId?: string; controller: string }
interface PageEntry { id: string; sessionId: string; targetId: string; cdp: string; url: string; title: string; favicon?: string }
type Emit = (state: BrowserState) => void;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Phone-shaped viewport: pages lay out for the device they are watched on. */
const VIEW_W = 390, VIEW_H = 780;
/** Locate a Chromium binary: env override, Playwright cache, then system paths. */
export function findChrome(): string | undefined {
	if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
	const base = path.join(homedir(), ".cache/ms-playwright");
	try {
		const dirs = readdirSync(base).filter((d) => d.startsWith("chromium-") && !d.includes("headless")).sort().reverse();
		for (const d of dirs) {
			const p = path.join(base, d, "chrome-linux64/chrome");
			if (existsSync(p)) return p;
		}
	} catch { /* no cache */ }
	return ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"].find((p) => existsSync(p));
}

export const browserProfileDir = () =>
	process.env.PI_MOBILE_BROWSER_PROFILE ?? path.join(homedir(), ".pi-mobile/browser/profile");

export class BrowserHost {
	private child?: ChildProcess;
	private socket?: WebSocket;
	private seq = 0;
	private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
	private pages = new Map<string, PageEntry>();
	private activeBySession = new Map<string, string>();
	private controllers = new Map<string, string>(); // sessionId -> clientId holding takeover
	private emitters = new Map<string, Emit>();
	private launching?: Promise<void>;
	/** Test seam: skip launching a real browser (unit tests for ownership rules). */
	readonly fake: boolean;

	constructor(fake = false) { this.fake = fake; }

	private async ensure() {
		if (this.socket || this.fake) return;
		this.launching ??= this.launch().finally(() => { this.launching = undefined; });
		await this.launching;
	}

	/** Connect to the browser WebSocket; on adopt, reuse saved tabs, on spawn recreate them. */
	private async connect(wsUrl: string, mode: "adopt" | "spawn") {
		const socket = new WebSocket(wsUrl);
		this.socket = socket;
		socket.on("message", (data) => {
			let msg: any;
			try { msg = JSON.parse(String(data)); } catch { return; }
			if (msg.id && this.pending.has(msg.id)) {
				const entry = this.pending.get(msg.id)!;
				this.pending.delete(msg.id);
				if (msg.error) entry.reject(new Error(msg.error.message ?? "CDP 命令失败"));
				else entry.resolve(msg.result ?? {});
			}
		});
		socket.on("close", () => { if (this.socket === socket) { this.socket = undefined; this.failPending(new Error("浏览器连接关闭")); } });
		await new Promise<void>((resolve, reject) => {
			socket.once("open", resolve);
			socket.once("error", () => reject(new Error("Chromium DevTools 连接失败")));
		});
		const saved = this.loadState();
		const savedByTarget = new Map((saved?.pages ?? []).map((p) => [p.targetId, p]));
		if (mode === "adopt") {
			const { targetInfos } = await this.send("Target.getTargets").catch(() => ({ targetInfos: [] as any[] }));
			for (const t of targetInfos ?? []) {
				if (t.type !== "page") continue;
				const prev = savedByTarget.get(t.targetId);
				if (!prev) { await this.send("Target.closeTarget", { targetId: t.targetId }).catch(() => {}); continue; }
				const attached = await this.send("Target.attachToTarget", { targetId: t.targetId, flatten: true }).catch(() => undefined);
				if (!attached?.sessionId) continue;
				await this.send("Page.enable", {}, attached.sessionId).catch(() => {});
				await this.send("Runtime.enable", {}, attached.sessionId).catch(() => {});
				this.pages.set(prev.id, {
					id: prev.id, sessionId: prev.sessionId, targetId: t.targetId, cdp: attached.sessionId,
					url: String(t.url || prev.url), title: String(t.title || prev.title), favicon: prev.favicon,
				});
				if (saved?.active?.[prev.sessionId] === prev.id) this.activeBySession.set(prev.sessionId, prev.id);
			}
		} else {
			for (const prev of saved?.pages ?? []) {
				const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
				const { sessionId: cdp } = await this.send("Target.attachToTarget", { targetId, flatten: true });
				await this.send("Page.enable", {}, cdp).catch(() => {});
				await this.send("Runtime.enable", {}, cdp).catch(() => {});
				await this.applyMobile(cdp);
				const entry: PageEntry = { id: prev.id, sessionId: prev.sessionId, targetId, cdp, url: "about:blank", title: prev.title, favicon: prev.favicon };
				this.pages.set(entry.id, entry);
				if (prev.url && prev.url !== "about:blank") await this.navigate(entry, prev.url).catch(() => {});
				if (saved?.active?.[entry.sessionId] === entry.id) this.activeBySession.set(entry.sessionId, entry.id);
			}
		}
	}

	private async applyMobile(cdp: string) {
		await this.send("Emulation.setDeviceMetricsOverride", { width: VIEW_W, height: VIEW_H, deviceScaleFactor: 2, mobile: true }, cdp).catch(() => {});
		await this.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36", platform: "Android" }, cdp).catch(() => {});
	}

	/** Persist tab ownership + URLs inside the profile so a server restart keeps the pages. */
	private saveState() {
		if (this.fake) return;
		try {
			const file = path.join(browserProfileDir(), "pi-mobile-state.json");
			const data = JSON.stringify({
				pages: [...this.pages.values()].map(({ id, sessionId, targetId, url, title, favicon }) => ({ id, sessionId, targetId, url, title, favicon })),
				active: Object.fromEntries(this.activeBySession),
			});
			const tmp = `${file}.${process.pid}.tmp`;
			writeFileSync(tmp, data, { mode: 0o600 });
			renameSync(tmp, file);
		} catch { /* best effort */ }
	}

	private loadState(): { pages: Omit<PageEntry, "cdp">[]; active: Record<string, string> } | undefined {
		try {
			const raw = JSON.parse(readFileSync(path.join(browserProfileDir(), "pi-mobile-state.json"), "utf8"));
			if (!Array.isArray(raw?.pages)) return undefined;
			return raw;
		} catch { return undefined; }
	}

	/** Adopt a still-running browser from a previous server process instead of fighting its profile lock. */
	private async adopt(profile: string): Promise<boolean> {
		try {
			const port = Number((await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]);
			if (!port) return false;
			const version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) })).json();
			if (!version?.webSocketDebuggerUrl) return false;
			await this.connect(version.webSocketDebuggerUrl, "adopt");
			return true;
		} catch { return false; }
	}

	private async launch() {
		const profile = browserProfileDir();
		mkdirSync(profile, { recursive: true, mode: 0o700 });
		if (await this.adopt(profile)) return;
		const chrome = findChrome();
		if (!chrome) throw new Error("未找到 Chromium 浏览器");
		const child = spawn(chrome, [
			"--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
			"--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
			"--remote-debugging-port=0", `--user-data-dir=${profile}`,
			`--window-size=${VIEW_W},${VIEW_H}`, "about:blank",
		], { stdio: ["ignore", "ignore", "pipe"] });
		this.child = child;
		child.on("exit", () => { if (this.child === child) { this.socket = undefined; this.pages.clear(); this.activeBySession.clear(); } });
		// The port file may still hold the previous run's dead port; poll until the endpoint answers.
		const portFile = path.join(profile, "DevToolsActivePort");
		let version: any;
		for (let i = 0; i < 200 && !version; i++) {
			if (child.exitCode !== null) throw new Error("Chromium 提前退出");
			try {
				const first = (await fs.readFile(portFile, "utf8")).split("\n")[0]?.trim();
				if (first && /^\d+$/.test(first))
					version = await (await fetch(`http://127.0.0.1:${first}/json/version`, { signal: AbortSignal.timeout(400) })).json();
			} catch { /* not ready yet */ }
			if (!version) await sleep(100);
		}
		if (!version?.webSocketDebuggerUrl) throw new Error("Chromium 调试端口未就绪");
		await this.connect(version.webSocketDebuggerUrl, "spawn");
	}

	private send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
		if (!this.socket) return Promise.reject(new Error("浏览器未启动"));
		const id = ++this.seq;
		const promise = new Promise<any>((resolve, reject) => {
			const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`浏览器命令超时：${method}`)); }, 20000);
			this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
			this.socket!.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
		});
		// A stray late rejection (e.g. session closed by an adopter) must never crash the server process.
		promise.catch(() => {});
		return promise;
	}

	private failPending(error: Error) {
		for (const entry of this.pending.values()) entry.reject(error);
		this.pending.clear();
	}

	private page(sessionId: string, pageId?: string): PageEntry {
		const id = pageId ?? this.activeBySession.get(sessionId);
		const entry = id ? this.pages.get(id) : undefined;
		if (!entry || entry.sessionId !== sessionId) throw new Error("该会话没有这个标签页");
		return entry;
	}

	/** AI tools are refused while a human holds takeover for this session. */
	private assertAi(sessionId: string) {
		if (this.controllers.has(sessionId)) throw new Error("人工接管中：AI 不能操作浏览器。请等待用户交还。");
	}

	state(sessionId: string): BrowserState {
		const pages = [...this.pages.values()].filter((p) => p.sessionId === sessionId)
			.map((p) => ({ id: p.id, url: p.url, title: p.title, active: this.activeBySession.get(sessionId) === p.id, favicon: p.favicon }));
		return { pages, activeId: this.activeBySession.get(sessionId), controller: this.controllers.get(sessionId) ?? "ai" };
	}

	setEmitter(sessionId: string, emit?: Emit) { if (emit) this.emitters.set(sessionId, emit); else this.emitters.delete(sessionId); }
	private push(sessionId: string) { this.emitters.get(sessionId)?.(this.state(sessionId)); }

	async open(sessionId: string, url: string, pageId?: string): Promise<PageEntry> {
		this.assertAi(sessionId);
		validateUrl(url);
		await this.ensure();
		let entry = pageId ? this.page(sessionId, pageId) : undefined;
		if (!entry) {
			if (this.fake) {
				entry = { id: randomUUID(), sessionId, targetId: "fake", cdp: "fake", url, title: "" };
				this.pages.set(entry.id, entry);
			} else {
				const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
				const { sessionId: cdp } = await this.send("Target.attachToTarget", { targetId, flatten: true });
				await this.send("Page.enable", {}, cdp);
				await this.send("Runtime.enable", {}, cdp);
				await this.applyMobile(cdp);
				entry = { id: randomUUID(), sessionId, targetId, cdp, url: "about:blank", title: "" };
				this.pages.set(entry.id, entry);
			}
		}
		this.activeBySession.set(sessionId, entry.id);
		await this.navigate(entry, url);
		this.saveState();
		this.push(sessionId);
		return entry;
	}

	async close(sessionId: string, pageId?: string) {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		this.pages.delete(entry.id);
		if (this.activeBySession.get(sessionId) === entry.id) {
			const rest = [...this.pages.values()].filter((p) => p.sessionId === sessionId).at(-1);
			if (rest) this.activeBySession.set(sessionId, rest.id); else this.activeBySession.delete(sessionId);
		}
		if (!this.fake) await this.send("Target.closeTarget", { targetId: entry.targetId }).catch(() => {});
		this.saveState();
		this.push(sessionId);
	}

	activateSync(sessionId: string, pageId: string) {
		this.page(sessionId, pageId);
		this.activeBySession.set(sessionId, pageId);
		this.saveState();
		this.push(sessionId);
	}

	list(sessionId: string) { return this.state(sessionId).pages; }

	private async navigate(entry: PageEntry, url: string) {
		if (this.fake) { entry.url = url; return; }
		await this.send("Page.navigate", { url }, entry.cdp);
		for (let i = 0; i < 100; i++) {
			await sleep(100);
			try { if (await this.evaluate(entry, "document.readyState") === "complete") break; } catch { /* replacing */ }
		}
		entry.url = String(await this.evaluate(entry, "location.href").catch(() => url));
		entry.title = String(await this.evaluate(entry, "document.title").catch(() => ""));
		entry.favicon = await this.faviconOf(entry);
	}

	/** Site icon from the page's link tag, falling back to the origin's /favicon.ico. */
	private async faviconOf(entry: PageEntry): Promise<string | undefined> {
		try {
			const href = await this.evaluate(entry, `document.querySelector('link[rel~="icon"]')?.href || ""`);
			if (href) return String(href);
			const origin = new URL(entry.url).origin;
			return origin.startsWith("http") ? `${origin}/favicon.ico` : undefined;
		} catch { return undefined; }
	}

	private async evaluate(entry: PageEntry, expression: string): Promise<any> {
		const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, entry.cdp);
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "页面脚本错误");
		return r.result?.value;
	}

	/** Visible interactive elements with stable refs for one snapshot; passwords are masked. */
	async snapshot(sessionId: string, pageId?: string): Promise<Record<string, unknown>> {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		if (this.fake) return { url: entry.url, title: entry.title, text: "", elements: [] };
		const data = await this.evaluate(entry, `(() => {
			const els = [...document.querySelectorAll('a[href],button,input,select,textarea,[role="button"],[role="link"],[role="checkbox"],[role="radio"],[contenteditable="true"]')];
			const out = [];
			for (const el of els) {
				const r = el.getBoundingClientRect();
				if (r.width === 0 || r.height === 0 || el.closest('[aria-hidden="true"]')) continue;
				const ref = 'r' + (out.length + 1);
				el.setAttribute('data-pm-ref', ref);
				out.push({
					ref, tag: el.tagName.toLowerCase(),
					type: el.getAttribute('type') || undefined,
					label: (el.getAttribute('aria-label') || el.placeholder || el.name || el.value || '').slice(0, 80),
					text: (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 120),
					href: el.href && el.tagName === 'A' ? el.href.slice(0, 300) : undefined,
					checked: 'checked' in el ? !!el.checked : undefined,
					value: el.tagName === 'INPUT' && el.type === 'password' ? undefined : ('value' in el ? String(el.value).slice(0, 80) : undefined),
				});
				if (out.length >= 120) break;
			}
			return { title: document.title, url: location.href, text: (document.body?.innerText ?? '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 6000), elements: out };
		})()`);
		entry.url = data.url; entry.title = data.title;
		this.saveState();
		this.push(sessionId);
		return data;
	}

	private async center(entry: PageEntry, ref: string): Promise<{ x: number; y: number }> {
		const pt = await this.evaluate(entry, `(() => { const el = document.querySelector('[data-pm-ref="${ref}"]'); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()`);
		if (!pt) throw new Error(`元素 ${ref} 已失效，请重新 snapshot`);
		return pt;
	}

	async click(sessionId: string, ref: string, pageId?: string) {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		if (this.fake) return { clicked: ref };
		const { x, y } = await this.center(entry, ref);
		await this.mouse(entry, "mousePressed", x, y, "left", 1);
		await this.mouse(entry, "mouseReleased", x, y, "left", 1);
		await sleep(300);
		return this.snapshot(sessionId, entry.id);
	}

	async fill(sessionId: string, ref: string, text: string, pageId?: string) {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		if (this.fake) return { filled: ref };
		await this.evaluate(entry, `(() => { const el = document.querySelector('[data-pm-ref="${ref}"]'); if (!el) throw new Error('元素已失效'); el.focus(); if ('select' in el) el.select?.(); })()`);
		await this.send("Input.insertText", { text }, entry.cdp);
		await sleep(200);
		return this.snapshot(sessionId, entry.id);
	}

	async press(sessionId: string, key: string, pageId?: string) {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		if (this.fake) return { pressed: key };
		const special: Record<string, [string, number]> = { Enter: ["Enter", 13], Tab: ["Tab", 9], Escape: ["Escape", 27], Backspace: ["Backspace", 8], ArrowDown: ["ArrowDown", 40], ArrowUp: ["ArrowUp", 38], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39], " ": [" ", 32] };
		const [k, code] = special[key] ?? [key, key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0];
		await this.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code }, entry.cdp);
		await this.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code }, entry.cdp);
		await sleep(200);
		return this.snapshot(sessionId, entry.id);
	}

	async scroll(sessionId: string, direction: "up" | "down", amount = 600, pageId?: string) {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		if (!this.fake) await this.evaluate(entry, `window.scrollBy(0, ${direction === "down" ? amount : -amount})`);
		return { scrolled: direction };
	}

	async waitFor(sessionId: string, text?: string, timeoutMs = 10000, pageId?: string) {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		const deadline = Date.now() + Math.min(timeoutMs, 30000);
		while (Date.now() < deadline) {
			if (this.fake) return { found: text };
			const ok = text
				? await this.evaluate(entry, `(document.body?.innerText ?? '').includes(${JSON.stringify(text)})`).catch(() => false)
				: await this.evaluate(entry, "document.readyState").catch(() => "") === "complete";
			if (ok) return { found: text ?? "complete" };
			await sleep(250);
		}
		throw new Error(text ? `等待超时：页面未出现「${text}」` : "等待页面加载超时");
	}

	/** Screenshot of the active page; null while a human holds takeover (AI must not peek). */
	async screenshot(sessionId: string, pageId?: string): Promise<string | null> {
		this.assertAi(sessionId);
		const entry = this.page(sessionId, pageId);
		if (this.fake) return "";
		const r = await this.send("Page.captureScreenshot", { format: "jpeg", quality: 60, captureBeyondViewport: false }, entry.cdp);
		return String(r.data ?? "");
	}

	// ---- human takeover + live frames (not AI-guarded; guarded by controller token) ----
	takeover(sessionId: string, clientId: string) {
		const current = this.controllers.get(sessionId);
		if (current && current !== clientId) throw new Error("已有其他设备接管中");
		this.controllers.set(sessionId, clientId);
		this.push(sessionId);
		return this.state(sessionId);
	}

	release(sessionId: string, clientId: string) {
		if (this.controllers.get(sessionId) !== clientId) throw new Error("不是当前接管者");
		this.controllers.delete(sessionId);
		this.push(sessionId);
		return this.state(sessionId);
	}

	controller(sessionId: string) { return this.controllers.get(sessionId) ?? "ai"; }

	/** One jpeg frame of the session's active page, or null if none. */
	async frame(sessionId: string): Promise<string | null> {
		const id = this.activeBySession.get(sessionId);
		const entry = id ? this.pages.get(id) : undefined;
		if (!entry || this.fake) return null;
		const r = await this.send("Page.captureScreenshot", {
			format: "jpeg", quality: 45, captureBeyondViewport: false,
			clip: { x: 0, y: 0, width: VIEW_W, height: VIEW_H, scale: 0.8 },
		}, entry.cdp).catch(() => null);
		return r ? String(r.data ?? "") || null : null;
	}

	/** Human input: normalized coords (0–1 of the phone viewport) or text/key. */
	async humanInput(sessionId: string, clientId: string, input: { kind: string; x?: number; y?: number; dx?: number; dy?: number; text?: string; key?: string }) {
		if (this.controllers.get(sessionId) !== clientId) throw new Error("未接管或接管已失效");
		const entry = this.page(sessionId);
		if (this.fake) return;
		if (input.kind === "click") {
			const x = (input.x ?? 0) * VIEW_W, y = (input.y ?? 0) * VIEW_H;
			await this.mouse(entry, "mousePressed", x, y, "left", 1);
			await this.mouse(entry, "mouseReleased", x, y, "left", 1);
		} else if (input.kind === "wheel") {
			await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: VIEW_W / 2, y: VIEW_H / 2, deltaX: (input.dx ?? 0) * 600, deltaY: (input.dy ?? 0) * 600 }, entry.cdp);
		} else if (input.kind === "text") {
			await this.send("Input.insertText", { text: input.text ?? "" }, entry.cdp);
		} else if (input.kind === "key") {
			const key = input.key ?? "Enter";
			await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, text: key.length === 1 ? key : undefined }, entry.cdp);
			await this.send("Input.dispatchKeyEvent", { type: "keyUp", key }, entry.cdp);
		}
		entry.url = String(await this.evaluate(entry, "location.href").catch(() => entry.url));
		this.saveState();
		this.push(sessionId);
	}

	private async mouse(entry: PageEntry, type: string, x: number, y: number, button: string, clickCount: number) {
		await this.send("Input.dispatchMouseEvent", { type, x, y, button, clickCount }, entry.cdp);
	}

	async shutdown() {
		if (!this.fake) {
			// Browser.close ends Chromium even when adopted (no child handle); saved tab state stays for next launch.
			await this.send("Browser.close").catch(() => {});
			await sleep(300);
		}
		for (const t of new Set([...this.pages.values()].map((p) => p.targetId))) {
			if (!this.fake) await this.send("Target.closeTarget", { targetId: t }).catch(() => {});
		}
		this.pages.clear();
		this.socket?.close();
		this.child?.kill("SIGTERM");
	}
}

function validateUrl(url: string) {
	let u: URL;
	try { u = new URL(url); } catch { throw new Error(`网址无效：${url}`); }
	if (!["http:", "https:", "about:"].includes(u.protocol)) throw new Error("只允许 http/https 网址");
}

/** Singleton for the host process; container sessions never register here. */
export const browserHost = new BrowserHost();
