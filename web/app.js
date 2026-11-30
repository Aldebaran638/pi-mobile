// pi mobile — phone UI for the pi coding agent
"use strict";

// Surface any boot-time crash on the token page instead of silently hanging.
// A throw anywhere in this script (or an unhandled rejection) used to leave
// the app stuck on the token screen with no explanation.
window.addEventListener("error", (e) => {
	const el = document.getElementById("boot-error");
	if (el) {
		el.textContent = "启动错误: " + (e.message || "未知错误") + (e.lineno ? " (第" + e.lineno + "行)" : "");
		el.classList.remove("hidden");
	}
});
window.addEventListener("unhandledrejection", (e) => {
	const el = document.getElementById("boot-error");
	if (el) {
		el.textContent = "启动错误: " + ((e.reason && e.reason.message) || String(e.reason));
		el.classList.remove("hidden");
	}
});

const $ = (sel) => document.querySelector(sel);
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

// ---------------------------------------------------------------------------
// theme — 夜间/日间,默认跟随系统,手动切换后持久化
// ---------------------------------------------------------------------------
function currentTheme() { return document.documentElement.dataset.theme || "dark"; }
function setTheme(t, save = true) {
	document.documentElement.dataset.theme = t;
	const m = document.querySelector('meta[name="theme-color"]');
	if (m) m.content = t === "light" ? "#f2f4fa" : "#0b0f1d";
	if (save) try { localStorage.setItem("pi-theme", t); } catch { /* ignore */ }
	syncThemeBtns();
}
function syncThemeBtns() {
	const t = currentTheme();
	for (const b of document.querySelectorAll(".theme-btn")) {
		b.innerHTML = t === "light" ? ICON.moon : ICON.sun;
		b.setAttribute("aria-label", t === "light" ? "切换到夜间模式" : "切换到日间模式");
		b.title = b.getAttribute("aria-label");
	}
}
function addThemeBtn(topbar) {
	const b = document.createElement("button");
	b.className = "icon-btn theme-btn";
	b.onclick = () => setTheme(currentTheme() === "light" ? "dark" : "light");
	topbar.appendChild(b);
}

// ---------------------------------------------------------------------------
// icons — 统一风格的内联 SVG（stroke=currentColor，24 视图盒）
// ---------------------------------------------------------------------------
function I(paths, s = 20, cls = "") {
	return `<svg class="ic ${cls}" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}
const ICON = {
	arrowLeft: I('<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>'),
	arrowUp: I('<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>'),
	moreV: I('<circle cx="12" cy="5.2" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="18.8" r="1.7" fill="currentColor" stroke="none"/>'),
	send: I('<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>', 22),
	stop: I('<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>', 22),
	sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4-1.4 1.4"/>'),
	moon: I('<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>'),
	zap: I('<path d="M13 3 5.5 13H11l-1 8 7.5-10H12l1-8z"/>', 22),
	zapSm: I('<path d="M13 3 5.5 13H11l-1 8 7.5-10H12l1-8z"/>', 14),
	queue: I('<path d="M4 6h10M4 12h10M4 18h7"/><path d="M16.5 13.5v6M13.5 16.5h6"/>', 22),
	queueSm: I('<path d="M4 6h10M4 12h10M4 18h7"/><path d="M16.5 13.5v6M13.5 16.5h6"/>', 14),
	folder: I('<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4L11 8h8a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17V7z"/>'),
	archive: I('<path d="M4 5.5h16v4H4z"/><path d="M5.5 9.5v9A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5v-9"/><path d="M10 13.5h4"/>'),
	chat: I('<path d="M20.5 11.5a7 7 0 0 1-7 7H8l-4.5 3.5V11.5a7 7 0 0 1 7-7h3a7 7 0 0 1 7 7z"/>'),
	chevRight: I('<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>', 18),
	chevDown: I('<path d="m5.5 9.5 6.5 6.5 6.5-6.5"/>', 18),
	chevRightSm: I('<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>', 14),
	terminal: I('<path d="m5.5 7.5 4.5 4.5-4.5 4.5"/><path d="M12.5 16.5h6"/>', 16),
	book: I('<path d="M12 6.8C10.2 5.4 7.8 4.8 4.5 4.8v12.9c3.3 0 5.7.6 7.5 2 1.8-1.4 4.2-2 7.5-2V4.8c-3.3 0-5.7.6-7.5 2z"/><path d="M12 6.8v12.9"/>', 16),
	filePlus: I('<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V9L14 3.5z"/><path d="M14 3.5V9h5.5"/><path d="M12 12.5v5M9.5 15h5"/>', 16),
	pencil: I('<path d="m14.8 5.2 4 4L8.5 19.5H4.5v-4L14.8 5.2z"/><path d="m12.8 7.2 4 4"/>', 16),
	search: I('<circle cx="11" cy="11" r="6.5"/><path d="m19.8 19.8-3.6-3.6"/>', 16),
	locate: I('<circle cx="12" cy="12" r="7.5"/><path d="m15.2 8.8-1.7 4-4 1.7 1.7-4 4-1.7z"/>', 16),
	list: I('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.7" cy="6.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.7" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.7" cy="17.5" r="1.3" fill="currentColor" stroke="none"/>', 16),
	component: I('<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><circle cx="12" cy="12" r="3.2"/>', 16),
	wrench: I('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>', 16),
	check: I('<path d="m5 13 4 4L19 7"/>', 18),
	checkSm: I('<path d="m5 13 4 4L19 7"/>', 15),
	xSm: I('<path d="M6 6l12 12M18 6 6 18"/>', 15),
	x: I('<path d="M6 6l12 12M18 6 6 18"/>'),
	copy: I('<path d="M9.5 9.5h8A1.5 1.5 0 0 1 19 11v8a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 8 19v-8a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M6 14.5V6a1.5 1.5 0 0 1 1.5-1.5H16"/>', 17),
	refresh: I('<path d="M4.8 12a7.2 7.2 0 0 1 12.4-5L19.5 9"/><path d="M19.5 4.5V9H15"/><path d="M19.2 12a7.2 7.2 0 0 1-12.4 5L4.5 15"/><path d="M4.5 19.5V15H9"/>'),
	compress: I('<path d="M9 4.5v4.5H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5"/>'),
	pin: I('<path d="M12 20.5S5.8 15.3 5.8 10.6a6.2 6.2 0 0 1 12.4 0c0 4.7-6.2 9.9-6.2 9.9z"/><circle cx="12" cy="10.5" r="2.2"/>'),
	plus: I('<path d="M12 5.5v13M5.5 12h13"/>'),
};
// ---------------------------------------------------------------------------
// 主题/素材包 (theme): 所有可替换的视觉素材。默认一套内置, 开发者可整体或局部覆盖。
// 图标提供 SVG 内层内容(path/circle), app.js 用 I() 包裹; π 特殊(48 视图盒, 提供 d 数据)。
// 自定义主题: themes/*.js 定义 window.PI_THEME = { name, icons: {...} }, index.html 在 app.js 前加载。
// ---------------------------------------------------------------------------
function deepMerge(base, over) {
	const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
	for (const k of Object.keys(over || {})) {
		const a = base && base[k], b = over[k];
		out[k] = (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) ? deepMerge(a, b) : b;
	}
	return out;
}
const DEFAULT_THEME = {
	name: "默认",
	icons: {
		tool: {
			bash: '<path d="m5.5 7.5 4.5 4.5-4.5 4.5"/><path d="M12.5 16.5h6"/>',
			read: '<path d="M12 6.8C10.2 5.4 7.8 4.8 4.5 4.8v12.9c3.3 0 5.7.6 7.5 2 1.8-1.4 4.2-2 7.5-2V4.8c-3.3 0-5.7.6-7.5 2z"/><path d="M12 6.8v12.9"/>',
			write: '<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V9L14 3.5z"/><path d="M14 3.5V9h5.5"/><path d="M12 12.5v5M9.5 15h5"/>',
			edit: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
			grep: '<circle cx="11" cy="11" r="6.5"/><path d="m19.8 19.8-3.6-3.6"/>',
			find: '<circle cx="12" cy="12" r="7.5"/><path d="m15.2 8.8-1.7 4-4 1.7 1.7-4 4-1.7z"/>',
			ls: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.7" cy="6.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.7" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.7" cy="17.5" r="1.3" fill="currentColor" stroke="none"/>',
			default: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'
		},
		pi: "M10 15Q24 12 38 13.5M18 14.5L16.5 36.5M29.5 14Q29 32 35 35.5",
		bang: {
			m0: '<path d="m5.5 7.5 4.5 4.5-4.5 4.5"/><path d="M12.5 16.5h6"/>',
			m1: '<path d="M12 4.5v10.5"/><circle cx="12" cy="19" r="1.8" fill="currentColor" stroke="none"/>',
			m2: '<path d="M9 5.5v9M15 5.5v9"/><circle cx="9" cy="18.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="15" cy="18.5" r="1.6" fill="currentColor" stroke="none"/>'
		},
		refresh: '<path d="M20 11.5A8 8 0 1 0 18.9 16"/><path d="M20 5v6.5h-6.5"/>',
		compact: '<path class="c-tl" d="M9 4.5v4.5H4.5"/><path class="c-tr" d="M19.5 9H15V4.5"/><path class="c-br" d="M15 19.5V15h4.5"/><path class="c-bl" d="M4.5 15H9v4.5"/>',
		steer: '<path d="M13 3 5.5 13H11l-1 8 7.5-10H12l1-8z"/>',
		queue: '<path d="M4 6h10M4 12h10M4 18h7"/><path d="M16.5 13.5v6M13.5 16.5h6"/>',
		send: '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
		stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>'
	}
};
const THEME = deepMerge(DEFAULT_THEME, window.PI_THEME || {});
// 工具图标: 从主题取内层内容, I() 包成 16px stroke svg
const TOOL_ICON = {
	bash: I(THEME.icons.tool.bash, 16), read: I(THEME.icons.tool.read, 16),
	write: I(THEME.icons.tool.write, 16), edit: I(THEME.icons.tool.edit, 16),
	grep: I(THEME.icons.tool.grep, 16), find: I(THEME.icons.tool.find, 16),
	ls: I(THEME.icons.tool.ls, 16), default: I(THEME.icons.tool.default, 16)
};
// 应用主题素材: π 形状 + 输入区按钮图标 (DOM 就绪后执行一次)
function applyThemeIcons() {
	const fab = $("#chat-fab");
	const piPath = fab && fab.querySelector("path");
	if (piPath && THEME.icons.pi) piPath.setAttribute("d", THEME.icons.pi);
	const setInner = (sel, inner) => { const el = $(sel); if (el && inner) el.innerHTML = inner; };
	setInner("#btn-bang svg.ic-m0", THEME.icons.bang.m0);
	setInner("#btn-bang svg.ic-m1", THEME.icons.bang.m1);
	setInner("#btn-bang svg.ic-m2", THEME.icons.bang.m2);
	setInner("#btn-refresh svg", THEME.icons.refresh);
	setInner("#btn-compact svg", THEME.icons.compact);
	setInner("#btn-steer svg", THEME.icons.steer);
	setInner("#btn-queue svg", THEME.icons.queue);
}
applyThemeIcons();
function setToolStatus(item, st) {
	const el = item.statusEl;
	el.className = "status " + st;
	el.innerHTML = st === "run" ? '<span class="pulse"></span>' : (st === "ok" ? ICON.checkSm : ICON.xSm);
	el.setAttribute("aria-label", st === "run" ? "执行中" : st === "ok" ? "成功" : "失败");
}

const state = {
	token: null,
	ws: null,
	reconnectMs: 500,
	dev: false,
	screen: null,
	open: false,
	cwd: null,
	sessionFile: null,
	sessionName: null,
	sessionTitle: null,
	streaming: false,
	model: null,
	models: [],
	thinkingLevel: null,
	items: [],            // display items (chat screen only)
	h: {                 // history windowing state (see windowing section)
		items: [], start: 0, end: 0, batches: [], tailSpacer: null, io: null,
	},
	toolItems: new Map(), // toolCallId -> {el, bodyEl, statusEl, done, isError}
	currentAssistant: null,
	assistantParts: new Map(), // "text:0" -> element
	stick: true,
	bangMode: 0,        // 0=普通 1=!（喂模型） 2=!!（只记日志）
	bashRunning: false,
	bashItem: null,
	pendingFiles: [],    // 待发送的附件: [{name, data(base64), mime, isImage, preview?}]
	contextUsage: null,
	queue: { steering: [], followUp: [] },
	browsePath: null,
	sessionsCwd: null,    // cwd of the session list screen (null = global)
	// P3: 每会话实时状态 (path → {running, interrupted})。由 session_status 事件
	// 实时更新、由 /api/sessions 响应播种。驱动会话列表的"正在跑"灯。
	sessionStatuses: new Map(),
	// 会话结束通知用: path → cwd, 用于通知里显示友好名称(目录名)。
	sessionCwd: new Map(),
	sessionsGlobal: false,
};

// ---------------------------------------------------------------------------
// utils
// ---------------------------------------------------------------------------
function esc(s) {
	return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function api(url, opts = {}) {
	if (!state.token) return fetchWithTimeout(url, opts);
	const sep = url.includes("?") ? "&" : "?";
	return fetchWithTimeout(url + sep + "token=" + encodeURIComponent(state.token), opts);
}
async function fetchWithTimeout(url, opts, timeoutMs = 15000, retries = 1) {
	for (let attempt = 0; ; attempt++) {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), timeoutMs);
		try {
			return await fetch(url, { ...opts, signal: ctrl.signal });
		} catch (e) {
			clearTimeout(timer);
			if (attempt >= retries) throw e;
			await new Promise((r) => setTimeout(r, 500));
		}
	}
}
function shortCwd(p) {
	if (!p) return "";
	const home = location.origin.includes("localhost") ? "/home" : null;
	return p.replace(/^\/home\/[^/]+/, "~") || p;
}
// 把绝对路径拆成 (父目录, 目录名) —— 历史会话分组头用: 目录名大字主显,
// 父目录小字副显, 避免一长串等宽路径又切又截
function splitCwd(p) {
	if (!p) return { parent: "", base: "" };
	const segs = String(p).split("/").filter(Boolean);
	if (!segs.length) return { parent: "", base: "/" };
	if (segs.length === 1) return { parent: "/", base: segs[0] };
	return { parent: "/" + segs.slice(0, -1).join("/"), base: segs[segs.length - 1] };
}
function relTime(d) {
	const t = typeof d === "number" ? d : new Date(d).getTime();
	const s = Math.max(0, (Date.now() - t) / 1000);
	if (s < 60) return "刚刚";
	if (s < 3600) return Math.floor(s / 60) + " 分钟前";
	if (s < 86400) return Math.floor(s / 3600) + " 小时前";
	if (s < 86400 * 30) return Math.floor(s / 86400) + " 天前";
	return new Date(t).toLocaleDateString();
}
function fmtTokens(n) {
	if (!n) return "0";
	if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
	if (n >= 1e3) return (n / 1e3).toFixed(1) + "k";
	return String(n);
}
function fmtCost(c) {
	return "$" + (c ?? 0).toFixed(c >= 0.01 ? 4 : 6);
}
function stripSkill(text) {
	const m = String(text).match(/^<skill name="[^"]+" location="[^"]+">\n[\s\S]*?\n<\/skill>(?:\n\n([\s\S]+))?$/);
	if (m) return (m[1] ?? "").trim() || String(text);
	return String(text);
}
function userText(content) {
	if (typeof content === "string") return content;
	const t = (content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
	return stripSkill(t);
}
// 用户消息里的图片块(上传的图片)—— data 是纯 base64, 前端拼 data: URL 渲染
function userImages(content) {
	if (typeof content === "string") return [];
	return (content ?? []).filter((b) => b.type === "image" && b.data).map((b) => ({ data: b.data, mimeType: b.mimeType || "image/png" }));
}
function toolResultText(content) {
	return (content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
}

// ---------------------------------------------------------------------------
// markdown (compact, no deps)
// ---------------------------------------------------------------------------
// AI 发来的文件: 按扩展名选图标(左), 文件名用科幻等宽字体(右)。黑白制, 不用主题蓝。
function fileIcon(name) {
	const ext = String(name || "").split(".").pop().toLowerCase();
	const svg = (paths) => `<svg class="file-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
	if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"].includes(ext))
		return svg('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m5.5 17.5 4-4 3.5 3.5 2.5-2.5 3.5 3.5"/>');
	if (["js", "ts", "jsx", "tsx", "mjs", "c", "cpp", "h", "java", "go", "rs", "py", "rb", "sh", "json", "yaml", "yml", "html", "css", "sql", "toml"].includes(ext))
		return svg('<path d="m9 8-4 4 4 4"/><path d="m15 8 4 4-4 4"/><path d="m13.5 5.5-3 13"/>');
	if (["zip", "tar", "gz", "tgz", "7z", "rar"].includes(ext))
		return svg('<rect x="4" y="4" width="16" height="4.5" rx="1"/><path d="M6 8.5V19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8.5"/><path d="M10 12.5h4"/>');
	if (["mp3", "wav", "flac", "ogg", "m4a"].includes(ext))
		return svg('<path d="M9 18V6l10-2.5V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>');
	if (["mp4", "mov", "mkv", "webm", "avi"].includes(ext))
		return svg('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>');
	if (["pdf", "doc", "docx", "txt", "md", "csv", "xlsx"].includes(ext))
		return svg('<path d="M14 4.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M14 4.5V9h4.5"/><path d="M8.5 13h7M8.5 16h5"/>');
	// 默认: 通用文件图标
	return svg('<path d="M14 4.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M14 4.5V9h4.5"/>');
}
// 系统错误行: 无气泡、无边框, 只一行红字 + 简易图标。已中止用 ×, 出错用三角叹号。
// 只展示最必要信息(标签 + 消息), 不再用红底圆角色块。
function makeErrorEl(stopReason, errorMessage) {
	const el = document.createElement("div");
	el.className = "msg-error";
	const aborted = stopReason === "aborted";
	const ic = aborted
		? '<svg class="err-ic" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
		: '<svg class="err-ic" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5"/><path d="M12 17.2v.4"/></svg>';
	// 出错时最简: 只显示错误消息, 不带"出错"二字(用户要求); 已中止保留标签
	const msg = errorMessage || (aborted ? "" : stopReason);
	const text = aborted ? (msg ? "已中止 · " + msg : "已中止") : msg;
	el.innerHTML = ic + '<span class="err-text">' + esc(text) + '</span>';
	return el;
}
// 连接故障折叠: 同类型(trouble-error / trouble-retry)只保留最新一条, 移除旧的,
// 避免红黄提示反复弹出堆满版面(显示 2/10 时不再显示 1/10)
function collapseTrouble(type, el) {
	const prev = chatEl().querySelector(".trouble-" + type);
	if (prev) prev.remove();
	el.classList.add("trouble", "trouble-" + type);
	return el;
}
// 连接故障错误日志: 记录本次故障期间出现的每个错误消息(按顺序),
// 供重试行展开"错误明细"用——能看到出现过哪几种错误、各重复几次
let troubleErrors = [];
// 按时间顺序合并相邻相同错误: 1,2,1,1 → [1, 2, 1×2] (只合并相邻, 不跨类型)
function mergeAdjacent(errors) {
	const out = [];
	for (const e of errors) {
		const last = out[out.length - 1];
		if (last && last.msg === e) last.count++;
		else out.push({ msg: e, count: 1 });
	}
	return out;
}
// 图片扩展名判定: AI 用 file: 链接发来的图片直接内联展示, 不再显示图标+文件名
function isImage(name) {
	const ext = String(name || "").split(".").pop().toLowerCase();
	return ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"].includes(ext);
}
// 逆 esc(): mdToHtml 里 path 已过 esc(), 拼 img src 前先还原实体, 再 encodeURIComponent
function unesc(s) {
	return String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}
function mdToHtml(src) {
	if (!src) return "";
	// pi 压缩摘要末尾会追加 <read-files>/<modified-files> 段标记(见 pi compaction/utils.ts
	// formatFileOperations), 里面是换行分隔的裸路径 —— 不是 markdown, 直接渲染会把标签转义
	// 成字面文本、路径各自成段。这里转成"粗体标签 + 等宽代码列表", 复用既有 .md 的 code/ul 样式。
	let md = String(src)
		.replace(/<read-files>\n([\s\S]*?)\n<\/read-files>/g, (_m, b) => "**读过的文件**\n" + b.split("\n").filter((x) => x.trim()).map((p) => "- `" + p + "`").join("\n"))
		.replace(/<modified-files>\n([\s\S]*?)\n<\/modified-files>/g, (_m, b) => "**改过的文件**\n" + b.split("\n").filter((x) => x.trim()).map((p) => "- `" + p + "`").join("\n"));
	const codeBlocks = [];
	let text = md.replace(/```([\w+-]*)\n([\s\S]*?)```/g, (_m, lang, code) => {
		codeBlocks.push({ lang, code });
		return `\u0000CODE${codeBlocks.length - 1}\u0000`;
	});
	text = esc(text);
	text = text.replace(/`([^`\n]+)`/g, "<code>$1</code>");
	text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
	text = text.replace(/(^|\W)\*([^*\n]+)\*(?=\W|$)/g, "$1<em>$2</em>");
	text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
	text = text.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
	// 助手用 file: 链接把文件发给用户 → 渲染成下载组件。左: 按扩展名出图标(fileIcon);
	// 右: 文件名(科幻等宽字体, 见 .file-dl-name)。data-filepath 里的路径是 esc() 转义后的,
	// 读 dataset 时浏览器会自动解码实体;点击走 /api/file 下载(见下方事件代理)。
	text = text.replace(/\[([^\]]+)\]\(file:((?:[^()\s]|\([^)\s]*\))*)\)/g, (m, name, path) => {
		// 图片: 直接内联 <img>(走 /api/file 取图, 点击开 lightbox), 不显示图标+名称
		if (isImage(name)) {
			const src = "/api/file?path=" + encodeURIComponent(unesc(path)) + "&token=" + encodeURIComponent(state.token || "");
			return `<img class="file-img" src="${src}" alt="${name}" data-filepath="${path}" loading="lazy">`;
		}
		return `<button class="file-dl" data-filepath="${path}" aria-label="下载 ${name}">${fileIcon(name)}<span class="file-dl-name">${name}</span></button>`;
	});
	const lines = text.split("\n");
	let html = "";
	let list = null; // "ul" | "ol"
	let para = [];
	let table = null;
	const flushPara = () => { if (para.length) { html += `<p>${para.join("<br>")}</p>`; para = []; } };
	const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
	const flushTable = () => { if (table) { html += `</tbody></table>`; table = null; } };
	for (const raw of lines) {
		const line = raw;
		const codeRef = line.match(/^\u0000CODE(\d+)\u0000$/);
		if (codeRef) {
			flushPara(); flushList(); flushTable();
			const i = +codeRef[1];
			html += codeBlockHtml(codeBlocks[i].lang, codeBlocks[i].code);
			continue;
		}
		const h = line.match(/^(#{1,4})\s+(.*)$/);
		if (h) { flushPara(); flushList(); flushTable(); html += `<h${h[1].length}>${h[2]}</h${h[1].length}>`; continue; }
		if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) { flushPara(); flushList(); flushTable(); html += "<hr>"; continue; }
		const bq = line.match(/^>\s?(.*)$/);
		if (bq) { flushPara(); flushList(); flushTable(); html += `<blockquote>${bq[1]}</blockquote>`; continue; }
		const ul = line.match(/^\s*[-*+]\s+(.*)$/);
		const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
		if (ul || ol) {
			flushPara(); flushTable();
			const want = ul ? "ul" : "ol";
			if (list !== want) { flushList(); html += `<${want}>`; list = want; }
			html += `<li>${(ul || ol)[1]}</li>`;
			continue;
		}
		const cells = line.trim().startsWith("|") && line.trim().endsWith("|") ? line.trim().slice(1, -1).split("|").map((c) => c.trim()) : null;
		if (cells) {
			// GFM separator row (|---|---|, optionally with alignment colons):
			// skip it — it must not close the table being built, otherwise the
			// header gets flushed alone and every body row starts a new table.
			if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
			flushPara(); flushList();
			if (!table) { html += "<table><tbody>"; table = []; }
			const isHead = table.length === 0;
			const tag = isHead ? "th" : "td";
			html += (isHead ? "<thead><tr>" : "<tr>") + cells.map((c) => `<${tag}>${c}</${tag}>`).join("") + "</tr>" + (isHead ? "</thead>" : "");
			table.push(cells);
			continue;
		}
		flushTable();
		if (line.trim() === "") { flushPara(); flushList(); }
		else para.push(line);
	}
	flushPara(); flushList(); flushTable();
	return html;
}
function codeBlockHtml(lang, code) {
	const id = "cb" + Math.random().toString(36).slice(2, 9);
	return `<div class="codeblock"><div class="codeblock-head"><span>${esc(lang || "code")}</span><button class="copy-btn" data-target="${id}" aria-label="复制代码" title="复制代码">${ICON.copy}</button></div><pre id="${id}"><code>${esc(code)}</code></pre></div>`;
}
function emptyEl(iconName, text) {
	const p = document.createElement("p");
	p.className = "empty";
	p.innerHTML = ICON[iconName] + `<span>${esc(text)}</span>`;
	return p;
}
function loadingEl(text = "加载中…") {
	const p = document.createElement("p");
	p.className = "empty loading";
	p.innerHTML = `<span class="load-dot"></span><span>${esc(text)}</span>`;
	return p;
}
function toast(message, tone) {
	const el = $("#toast");
	el.textContent = message;
	el.className = "show" + (tone ? " " + tone : "");
	clearTimeout(toast._t);
	toast._t = setTimeout(() => el.classList.remove("show"), 3000);
}

// ---------------------------------------------------------------------------
// screens
// ---------------------------------------------------------------------------
function reportVisibleSession() {
	window.PiMobileAndroid?.viewing(!document.hidden && state.screen === "chat" ? state.sessionFile || "" : "");
}

document.addEventListener("visibilitychange", reportVisibleSession);

function show(name) {
	state.screen = name;
	for (const s of ["token", "home", "browse", "sessions", "chat"]) {
		$("#screen-" + s).classList.toggle("hidden", s !== name);
	}
	reportVisibleSession();
	if (name === "home") renderHome();
	if (name === "chat") { updateHeader(); scrollBottom(true); }
}
function setConn(on) { $("#conn-dot").classList.toggle("off", !on); }

function recents() {
	try { return JSON.parse(localStorage.getItem("pi-mobile-recents") || "[]"); } catch { return []; }
}
function pushRecent(cwd) {
	if (!cwd) return;
	const list = recents().filter((r) => r.cwd !== cwd);
	list.unshift({ cwd, at: Date.now() });
	localStorage.setItem("pi-mobile-recents", JSON.stringify(list.slice(0, 8)));
}
function renderHome() {
	const box = $("#recent-list");
	box.innerHTML = "";
	for (const r of recents()) {
		const btn = document.createElement("button");
		btn.className = "row";
		btn.innerHTML = `<span class="row-icon">${ICON.folder}</span><span class="row-main"><span class="row-title"></span><span class="row-sub"></span></span><span class="row-badge">${ICON.chevRight}</span>`;
		btn.querySelector(".row-title").textContent = shortCwd(r.cwd);
		btn.querySelector(".row-sub").textContent = "打开目录 / 历史会话";
		btn.onclick = () => openSessionsScreen(r.cwd, false);
		box.appendChild(btn);
	}
	if (!recents().length) box.appendChild(emptyEl("folder", "还没有使用过目录，点上面按钮浏览"));
}

// ---------------------------------------------------------------------------
// browse
// ---------------------------------------------------------------------------
async function browse(path) {
	const list = $("#browse-list");
	if (list.childElementCount === 0) list.appendChild(loadingEl());
	try {
		const res = await api("/api/browse?path=" + encodeURIComponent(path));
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		const data = await res.json();
		state.browsePath = data.path;
		$("#browse-path").textContent = data.path;
		list.innerHTML = "";
		if (data.parent) {
			const up = document.createElement("button");
			up.className = "row";
			up.innerHTML = `<span class="row-icon">${ICON.arrowUp}</span><span class="row-main"><span class="row-title">.. 上级目录</span></span>`;
			up.onclick = () => browse(data.parent);
			list.appendChild(up);
		}
		for (const d of data.dirs) {
			const hidden = d.startsWith(".");
			const b = document.createElement("button");
			b.className = "row";
			b.style.opacity = hidden ? 0.55 : 1;
			b.innerHTML = `<span class="row-icon">${ICON.folder}</span><span class="row-main"><span class="row-title"></span></span><span class="row-badge">${ICON.chevRight}</span>`;
			b.querySelector(".row-title").textContent = d;
			b.onclick = () => browse(data.path + "/" + d);
			list.appendChild(b);
		}
		if (!data.dirs.length && !data.parent) list.appendChild(emptyEl("folder", "空目录"));
	} catch (e) {
		list.innerHTML = "";
		list.appendChild(emptyEl("x", "浏览失败：" + e.message));
		toast("浏览失败：" + e.message, "error");
	}
}

// ---------------------------------------------------------------------------
// sessions list
// ---------------------------------------------------------------------------
async function openSessionsScreen(cwd, global) {
	state.sessionsCwd = cwd;
	state.sessionsGlobal = global;
	show("sessions");
	$("#sessions-title").textContent = global ? "全部历史会话" : "历史会话 · " + shortCwd(cwd);
	$("#sessions-list").innerHTML = "";
	$("#sessions-list").appendChild(loadingEl());
	try {
		const url = global ? "/api/sessions-all" : "/api/sessions?cwd=" + encodeURIComponent(cwd);
		const res = await api(url);
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		const { sessions } = await res.json();
		// P3: seed per-session live status from the authoritative server snapshot
		// (open/running/interrupted). session_status events update this in real time.
		for (const s of sessions) {
			state.sessionStatuses.set(s.path, { running: !!s.running, interrupted: !!s.interrupted });
			if (s.cwd) state.sessionCwd.set(s.path, s.cwd); // 通知用: 缓存会话目录名
		}
		renderSessions(sessions, global);
	} catch (e) {
		$("#sessions-list").innerHTML = "";
		$("#sessions-list").appendChild(emptyEl("x", "加载失败：" + e.message));
		toast("加载会话失败：" + e.message, "error");
	}
}
function sessionRow(s) {
	const b = document.createElement("button");
	b.className = "row";
	b.dataset.path = s.path; // P3: lets session_status patch this row's lamp in place
	// P3 status lamp: real-time per-session running state (not just the viewed
	// session's streaming). pulsing while any session is mid-turn, static while
	// open but idle. Seeded from /api/sessions, updated by session_status events.
	const st = state.sessionStatuses.get(s.path);
	const running = st ? st.running : false;
	const dot = s.open
		? `<span class="row-dot ${running ? "live" : "idle"}" aria-label="${running ? "正在生成" : "会话打开中"}"></span>`
		: "";
	const flag = s.interrupted ? '<span class="row-flag">中断</span>' : "";
	b.innerHTML = `<span class="row-icon">${ICON.chat}</span><span class="row-main"><span class="row-title"></span><span class="row-sub"></span></span><span class="row-badge">${dot}${flag}${ICON.chevRight}</span>`;
	b.querySelector(".row-title").textContent = s.name || (s.firstMessage || "(无消息)").replace(/\s+/g, " ").slice(0, 60);
	b.querySelector(".row-sub").textContent = `${relTime(s.modified)} · ${s.messageCount} 条消息` + (s.cwd ? " · " + shortCwd(s.cwd) : "");
	b.onclick = () => resumeSession(s);
	return b;
}
function renderSessions(sessions, global) {
	const list = $("#sessions-list");
	list.innerHTML = "";
	if (!sessions.length) { list.appendChild(emptyEl("chat", "这里还没有会话")); return; }
	if (!global) { sessions.forEach((s) => list.appendChild(sessionRow(s))); return; }
	const groups = new Map();
	for (const s of sessions) {
		const k = s.cwd || "(未知目录)";
		if (!groups.has(k)) groups.set(k, []);
		groups.get(k).push(s);
	}
	const cwds = [...groups.keys()].sort();
	for (const cwd of cwds) {
		const det = document.createElement("details");
		det.className = "group";
		if (cwd === (state.open ? state.cwd : "")) det.open = true;
		const sum = document.createElement("summary");
		sum.innerHTML = `${ICON.chevRightSm}<span class="glabel"><span class="gmain"></span><span class="gsub"></span></span>`;
		const parts = splitCwd(cwd);
		sum.querySelector(".gmain").textContent = parts.base;
		sum.querySelector(".gsub").textContent = `${parts.parent} · ${groups.get(cwd).length} 个会话`;
		const rows = document.createElement("div");
		rows.className = "rows";
		groups.get(cwd).forEach((s) => rows.appendChild(sessionRow(s)));
		det.append(sum, rows);
		list.appendChild(det);
	}
}
// P3: patch a single session row's lamp in place (no list re-fetch). Called by
// the session_status handler and exposed via __hTest for deterministic tests.
function updateSessionLamp(sessionFile, running) {
	if (state.screen !== "sessions") return;
	const row = document.querySelector(`#sessions-list .row[data-path="${CSS.escape(sessionFile)}"]`);
	if (!row) return;
	const badge = row.querySelector(".row-badge");
	const dot = badge && badge.querySelector(".row-dot");
	if (dot) {
		dot.classList.toggle("live", !!running);
		dot.classList.toggle("idle", !running);
		dot.setAttribute("aria-label", running ? "正在生成" : "会话打开中");
	}
}
// P3: 一处入口同时更新每会话状态 map 和该行灯(不重新拉列表)。由 session_status
// 处理器调用, 也通过 __hTest 暴露给确定性测试。
function applySessionStatus(sessionFile, running) {
	const prev = state.sessionStatuses.get(sessionFile) || { interrupted: false };
	state.sessionStatuses.set(sessionFile, { ...prev, running: !!running });
	updateSessionLamp(sessionFile, !!running);
}
// 会话结束通知: 回合跑完(running true→false)且用户没在看这个会话时,
// 弹一条系统通知。即发即弃、不写 localStorage/不排队 —— 杀掉软件重开
// 不会集中弹出之前存的若干条(反需求)。同一会话用 tag 覆盖, 不堆叠。
function notifySessionEnded(sessionFile) {
	if (window.PiMobileAndroid) return;
	if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
	// 用户正盯着这个会话(页面可见且在聊天屏) → 不打扰
	if (state.open && state.sessionFile === sessionFile && state.screen === "chat" && !document.hidden) return;
	const cwd = state.sessionCwd.get(sessionFile) || null;
	const name = cwd ? cwd.split("/").filter(Boolean).pop() : "AI 会话";
	let n;
	try { n = new Notification("会话结束 · " + name, { body: "这个会话的回合已完成，点击查看。", tag: "pimobile-" + sessionFile, icon: "/icon-192.png" }); } catch { return; }
	n.onclick = () => {
		window.focus();
		n.close();
		if (cwd) resumeSession({ path: sessionFile, cwd });
	};
}
async function resumeSession(s) {
	const cwd = s.cwd || state.cwd;
	if (!cwd) { toast("该会话没有记录工作目录，无法恢复", "error"); return; }
	pushRecent(cwd);
	// same session still open on the server: go back to the live chat without
	// re-opening. P1 多会话后重开不再 teardown(后台安全), 但没必要 —— 直接
	// 复用当前查看的会话, 省去一次往返。events keep updating the hidden chat
	// view, so everything is exactly where the user left it.
	if (state.open && state.sessionFile === s.path) { show("chat"); return; }
	try {
		const res = await api("/api/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cwd, sessionFile: s.path }) });
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		enterChat();
	} catch (e) { toast("打开会话失败：" + e.message, "error"); }
}
async function startNewSession(cwd) {
	pushRecent(cwd);
	try {
		const res = await api("/api/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cwd }) });
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		enterChat();
	} catch (e) { toast("打开目录失败：" + e.message, "error"); }
}
function enterChat() {
	$("#chat-messages").innerHTML = "";
	state.items = [];
	state.toolItems.clear();
	state.currentAssistant = null;
	state.assistantParts.clear();
	show("chat");
	if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: "hello" }));
}

// ---------------------------------------------------------------------------
// chat rendering
// ---------------------------------------------------------------------------
const chatEl = () => $("#chat-messages");

// 模块级持有 fab 的直接引用: hReset 用 innerHTML="" 会把它摘出 DOM,
// 但元素引用仍然有效, setStarState 靠它直接改 class(不靠 querySelector,
// 否则摘除期间会拿到 null)。观察器负责把它重挂回消息流队尾。
const fabEl = $("#chat-fab");

// 呼吸π状态灯: 普通流内元素, 钉在消息流队尾(最新消息正下方, 左对齐);
// 随内容滚动 —— 上滑翻历史时滚出屏幕, 滑回底部才可见。
// 任何代码路径 appendChild 新消息后, 把 fab 移回队尾;
// innerHTML 清空(切会话)也会触发观察器, 自动重新挂载。
// lastChild 守卫防止自我 append 引发观察器死循环。
{
	const msgs = chatEl();
	msgs.appendChild(fabEl);
	new MutationObserver(() => { if (msgs.lastChild !== fabEl) msgs.appendChild(fabEl); }).observe(msgs, { childList: true });
}
const jumpBtn = () => $("#btn-jump");
function scrollBottom(force) {
	if (force) state.stick = true;
	if (!state.stick) return;
	const el = chatEl();
	// 程序化贴底必须瞬时到位: 长历史的平滑动画会让每次刷新/进屏都看到
	// 视口从顶部一路滑到底, 观感像页面坏了。smooth 只留给用户主动滚动。
	const prev = el.style.scrollBehavior;
	if (force) el.style.scrollBehavior = "auto";
	el.scrollTop = el.scrollHeight;
	if (force) el.style.scrollBehavior = prev;
	setJump(false); // 回到底部: 收回
}
// 吸底跟随意图优先：用户主动上滑立即脱钉（不再和自动滚动较劲），
// 滚回最底部或点“回到底部”按钮才重新跟随。
let lastTop = 0;
function atBottom() {
	const el = chatEl();
	return el.scrollHeight - el.scrollTop - el.clientHeight < 8;
}
let jumpShown = false;
function setJump(on) {
	if (jumpShown === on) return;
	jumpShown = on;
	jumpBtn().classList.toggle("retracted", !on);
}
chatEl().addEventListener("scroll", () => {
	const el = chatEl();
	const top = el.scrollTop;
	const delta = top - lastTop;
	lastTop = top;
	if (delta < -3) {
		// 下滑(翻历史): 脱钉, 不在最底部时从顶栏背后滑出到顶栏下方中央
		state.stick = false;
		if (!atBottom()) setJump(true);
	} else if (delta > 3) {
		// 上滑(朝底部): 收回
		setJump(false);
		if (atBottom()) state.stick = true;
	} else if (atBottom()) {
		state.stick = true;
		setJump(false);
	}
	hMaybeReclaim();
});
chatEl().addEventListener("wheel", (e) => {
	if (e.deltaY < -2) { state.stick = false; if (!atBottom()) setJump(true); }
	else if (e.deltaY > 2) { setJump(false); if (atBottom()) state.stick = true; }
}, { passive: true });
let touchY = null;
chatEl().addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY; }, { passive: true });
chatEl().addEventListener("touchmove", (e) => {
	if (touchY === null) return;
	const dy = e.touches[0].clientY - touchY; // 手指往下为正 = 下滑(翻历史)
	if (dy > 14) {
		state.stick = false;
		if (!atBottom()) setJump(true);
	} else if (dy < -14) {
		// 手指往上 = 上滑(朝底部): 收回
		setJump(false);
		if (atBottom()) state.stick = true;
	}
}, { passive: true });
chatEl().addEventListener("touchend", () => { touchY = null; }, { passive: true });
chatEl().addEventListener("touchcancel", () => { touchY = null; }, { passive: true });
jumpBtn().addEventListener("click", () => scrollBottom(true));

function addUserItem(text, parent, images) {
	const d = document.createElement("div");
	d.className = "msg-user";
	if (images && images.length) {
		const box = document.createElement("div");
		box.className = "user-imgs";
		images.forEach((im) => {
			const el = document.createElement("img");
			el.src = "data:" + im.mimeType + ";base64," + im.data;
			el.className = "user-img";
			el.alt = "图片";
			el.addEventListener("click", () => openLightbox(el.src));
			box.appendChild(el);
		});
		d.appendChild(box);
		if (text) {
			const t = document.createElement("div");
			t.className = "user-text";
			t.textContent = text;
			d.appendChild(t);
		}
	} else {
		d.textContent = text;
	}
	state.items.push({ kind: "user", text });
	if (parent) { parent.appendChild(d); return; }
	hAppendNode(d);
	scrollBottom();
}
function sysItem(iconName, text, tone, parent) {
	const d = document.createElement("div");
	d.className = "sys" + (tone ? " " + tone : "");
	if (iconName) {
		d.innerHTML = ICON[iconName] + "<span></span>";
		d.querySelector("span").textContent = text;
	} else d.textContent = text;
	if (parent) { parent.appendChild(d); return; }
	hAppendNode(d);
	scrollBottom();
}
// 压缩卡片: 可折叠的 markdown 摘要(对齐 pi TUI 的 CompactionSummaryMessage:
// 默认收起, 展开后格式化全文)。几何同思考块: 无气泡、三角形旋转、左边竖线。
function compactionCard(summary, metaText, label, parent) {
	const det = document.createElement("details");
	det.className = "compaction-card";
	det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M7.5 5.5v9l7-4.5z" fill="currentColor" stroke="none"/></svg><span class="cc-label"></span><span class="cc-meta"></span></summary><div class="cc-body md"></div>`;
	det.querySelector(".cc-label").textContent = label;
	const meta = det.querySelector(".cc-meta");
	meta.textContent = metaText || "";
	if (!metaText) meta.remove();
	det.querySelector(".cc-body").innerHTML = mdToHtml(summary || "");
	if (parent) { parent.appendChild(det); return det; }
	hAppendNode(det);
	scrollBottom();
	return det;
}
// 实时 bash 卡片（! / !! 指令模式，流式回显）
function liveBashItem(command, excluded) {
	const card = document.createElement("details");
	card.className = "tool-exec bash running";
	const head = document.createElement("summary");
	head.className = "tool-summary";
	head.innerHTML = `${ICON.terminal}<span class="tool-label">${excluded ? "!!" : "!"} bash</span><span class="tool-args"></span><span class="status" role="status"></span>`;
	head.querySelector(".tool-args").textContent = command;
	const body = document.createElement("div");
	body.className = "tool-body";
	const item = { card, head, bodyEl: body, statusEl: head.querySelector(".status") };
	setToolStatus(item, "run");
	card.append(head, body);
	hAppendNode(card);
	scrollBottom();
	return item;
}
function finishLiveBash(item, exitCode, cancelled, truncated) {
	item.card.className = "tool-exec bash " + (cancelled || exitCode !== 0 ? "error" : "ok");
	setToolStatus(item, cancelled || exitCode !== 0 ? "error" : "ok");
	if (truncated) {
		const note = document.createElement("div");
		note.className = "tool-trunc";
		note.textContent = "（输出过长已截断）";
		item.bodyEl.insertAdjacentElement("afterend", note);
	}
}
function customItem(customType, text, parent) {
	const d = document.createElement("div");
	d.className = "custom-msg";
	d.innerHTML = `<span class="custom-type"></span>`;
	d.querySelector(".custom-type").textContent = customType;
	d.appendChild(document.createTextNode(text));
	if (parent) { parent.appendChild(d); return; }
	hAppendNode(d);
	scrollBottom();
}
function bashItem(m, parent) {
	const card = document.createElement("details");
	card.className = "tool-exec bash " + (m.cancelled ? "error" : m.exitCode === 0 ? "ok" : "error");
	const head = document.createElement("summary");
	head.className = "tool-summary";
	head.innerHTML = `${ICON.terminal}<span class="tool-label">${m.excluded ? "!!" : "!"} bash</span><span class="tool-args"></span><span class="status ${m.cancelled ? "error" : m.exitCode === 0 ? "ok" : "error"}" aria-label="${m.cancelled ? "已取消" : "退出码 " + (m.exitCode ?? "?")}"></span>`;
	head.querySelector(".status").innerHTML = m.cancelled ? ICON.xSm : ICON.checkSm;
	head.querySelector(".tool-args").textContent = m.command;
	const body = document.createElement("div");
	body.className = "tool-body";
	body.textContent = m.output || "(无输出)";
	card.append(head, body);
	if (parent) { parent.appendChild(card); return; }
	hAppendNode(card);
	scrollBottom();
}
function makeToolCard(toolCallId, name, args, done, isError, text, details, parent) {
	if (state.toolItems.has(toolCallId)) return state.toolItems.get(toolCallId);
	const card = document.createElement("details");
	card.className = "tool-exec " + (done ? (isError ? "error" : "ok") : "running");
	const head = document.createElement("summary");
	head.className = "tool-summary";
	head.innerHTML = `${TOOL_ICON[name] || TOOL_ICON.default}<span class="tool-label">${esc(name)}</span><span class="tool-args"></span><span class="status" role="status"></span>`;
	head.querySelector(".tool-args").textContent = describeArgs(name, args);
	const body = document.createElement("div");
	body.className = "tool-body";
	const item = { el: card, bodyEl: body, statusEl: head.querySelector(".status"), done: false, isError: false, name, args, toolCallId };
	state.toolItems.set(toolCallId, item);
	setToolStatus(item, "run");
	if (done) finishToolCard(item, text, details, isError); // done=false 时保持 running/pulse 加载态, 等 tool_execution_end/attachToolResult 才完成
	card.append(head, body);
	if (parent) { parent.appendChild(card); }
	else { hAppendNode(card); scrollBottom(); }
	return item;
}
function describeArgs(name, args) {
	if (!args || typeof args !== "object") return "";
	if (name === "bash") return args.command || "";
	if (name === "read" || name === "write") return args.path || "";
	if (name === "edit") return args.path || "";
	if (name === "grep") return [args.pattern && `"${args.pattern}"`, args.path].filter(Boolean).join(" in ");
	if (name === "find") return [args.pattern, args.path].filter(Boolean).join(" in ");
	if (name === "ls") return args.path || "";
	try { return JSON.stringify(args).slice(0, 120); } catch { return ""; }
}
function finishToolCard(item, text, details, isError) {
	item.done = true;
	item.isError = isError;
	item.el.className = "tool-exec " + (isError ? "error" : "ok");
	setToolStatus(item, isError ? "error" : "ok");
	renderToolBody(item, text, details);
}
function renderToolBody(item, text, details) {
	const { bodyEl, name } = item;
	bodyEl.innerHTML = "";
	bodyEl.classList.remove("long");
	if (name === "edit" && details?.diff) {
		renderDiff(bodyEl, details.diff);
	} else if (name === "edit" && details?.patch) {
		bodyEl.textContent = String(details.patch);
	} else {
		bodyEl.textContent = text || "(无输出)";
	}
}
function renderDiff(bodyEl, diff) {
	bodyEl.innerHTML = "";
	let lines;
	if (Array.isArray(diff)) lines = diff;
	else lines = String(diff).split("\n").map((l) => ({ type: l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : "ctx", text: l }));
	for (const ln of lines) {
		const span = document.createElement("span");
		const type = Array.isArray(diff) ? (ln.type || ln.kind || "ctx") : (ln.text.startsWith("+") ? "add" : ln.text.startsWith("-") ? "del" : "ctx");
		span.className = "diff-" + type;
		span.textContent = (Array.isArray(diff) ? ln.text ?? ln.content ?? String(ln) : ln.text) || " ";
		bodyEl.appendChild(span);
	}
}
function attachLongToggle(bodyEl) {
	const prev = bodyEl.nextElementSibling;
	if (prev && prev.classList?.contains("expand-btn")) prev.remove();
	if (!bodyEl.classList.contains("long") && bodyEl.scrollHeight > 240) {
		bodyEl.classList.add("long");
		const btn = document.createElement("button");
		btn.className = "expand-btn";
		btn.innerHTML = `${ICON.chevDown}<span>展开完整输出</span>`;
		btn.onclick = () => {
			const open = bodyEl.style.maxHeight === "none";
			bodyEl.style.maxHeight = open ? "" : "none";
			bodyEl.style.overflowY = open ? "auto" : "visible";
			btn.classList.toggle("open", !open);
			btn.querySelector("span").textContent = open ? "展开完整输出" : "收起";
		};
		bodyEl.insertAdjacentElement("afterend", btn);
	}
}

// ---------------------------------------------------------------------------
// assistant streaming
// ---------------------------------------------------------------------------
function startAssistantTurn(parent) {
	if (state.currentAssistant) return state.currentAssistant;
	const turn = document.createElement("div");
	turn.className = "turn";
	const bubble = document.createElement("div");
	bubble.className = "assistant-bubble";
	const md = document.createElement("div");
	md.className = "md";
	const cursor = document.createElement("span");
	cursor.className = "cursor";
	md.append(cursor);
	bubble.appendChild(md);
	turn.appendChild(bubble);
	if (parent) { parent.appendChild(turn); }
	else { hAppendNode(turn); scrollBottom(); }
	state.currentAssistant = { turn, bubble, md, cursor, thinking: new Map() };
	state.assistantParts.clear();
	return state.currentAssistant;
}
function assistantTextEl(contentIndex) {
	const key = "text:" + contentIndex;
	if (state.assistantParts.has(key)) return state.assistantParts.get(key);
	const el = document.createElement("div");
	el.className = "md-part";
	// text part: .raw accumulates raw text (data, hidden); .rendered shows live markdown
	const raw = document.createElement("span");
	raw.className = "raw";
	const rendered = document.createElement("div");
	rendered.className = "md rendered";
	el.append(raw, rendered);
	state.assistantParts.set(key, el);
	// insert before cursor, keeping order by contentIndex
	const ia = state.currentAssistant;
	const prevKeys = [...state.assistantParts.keys()].filter((k) => k !== key).sort((a, b) => idx(a) - idx(b));
	function idx(k) { return +k.split(":")[1]; }
	let inserted = false;
	for (const k of prevKeys) {
		const e2 = state.assistantParts.get(k);
		if (idx(k) > contentIndex) { ia.md.insertBefore(el, e2); inserted = true; break; }
	}
	if (!inserted) ia.md.insertBefore(el, ia.cursor);
	return el;
}
// --- live markdown rendering during streaming -------------------------------
// Text deltas land in the hidden .raw span; a throttled frame re-renders every
// dirty part as markdown so the bubble formats while tokens stream in instead
// of snapping to markdown only on turn end. An unclosed code fence is balanced
// with a temporary closing fence so half-streamed code already looks like a
// code block (self-heals next frame). finishAssistant() still rebuilds from
// the final message, so streaming and finished output always match.
const dirtyParts = new Set();
let liveRaf = 0;
let liveRenderCount = 0; // how many rAF frames actually rendered streamed markdown
function scheduleLiveRender(el) {
	dirtyParts.add(el);
	if (liveRaf) return;
	const run = () => {
		liveRaf = 0;
		for (const p of dirtyParts) {
			let text = p.querySelector(".raw").textContent;
			if ((text.match(/^```/gm) || []).length % 2 === 1) text += "\n```";
			p.querySelector(".rendered").innerHTML = mdToHtml(text);
		}
		// 光标跟随: innerHTML 重建会毁掉旧位置, 每次渲染后把光标移到
		// 最新文本的末尾(最后一个 .rendered 的最后一个块内)——光标永远
		// 贴在最新生成的文字背后, 而不是掉到下一行
		const ia = state.currentAssistant;
		if (ia) {
			const rendered = ia.md.querySelectorAll(".md-part .rendered");
			const last = rendered[rendered.length - 1];
			if (last) {
				const block = last.lastElementChild;
				let target = block || last;
				if (block) {
					if (block.classList.contains("codeblock")) target = block.querySelector("code") || block.querySelector("pre") || block;
					else if (block.tagName === "UL" || block.tagName === "OL") target = block.lastElementChild || block; // 进最后一个 <li>
				}
				target.appendChild(ia.cursor);
			}
		}
		if (dirtyParts.size) liveRenderCount += dirtyParts.size;
		dirtyParts.clear();
	};
	liveRaf = (window.requestAnimationFrame || ((f) => setTimeout(f, 60)))(run);
}
function assistantAppend(contentIndex, type, delta) {
	const ia = state.currentAssistant;
	if (type === "thinking") {
		let det = ia.thinking.get(contentIndex);
		if (!det) {
			det = document.createElement("details");
			det.className = "thinking streaming";
			det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 2 Q11.5 8.5 18 10 Q11.5 11.5 10 18 Q8.5 11.5 2 10 Q8.5 8.5 10 2 Z" fill="currentColor" stroke="none"/></svg><span class="tlabel">思考中…</span></summary><div class='thinking-body'></div>`;
			const prev = ia.md.querySelector(".md-part");
			ia.md.insertBefore(det, prev || ia.cursor);
			ia.thinking.set(contentIndex, det);
		}
		det.querySelector(".thinking-body").textContent += delta;
	} else {
		const el = assistantTextEl(contentIndex);
		el.querySelector(".raw").textContent += delta;
		scheduleLiveRender(el);
	}
	scrollBottom();
}
function finishAssistant(m) {
	const ia = state.currentAssistant;
	if (!ia) return;
	ia.md.innerHTML = "";
	// rebuild from final content
	let hasText = false;
	for (const b of m.content ?? []) {
		if (b.type === "text") {
			hasText = true;
			const d = document.createElement("div");
			d.innerHTML = mdToHtml(b.text);
			ia.md.appendChild(d);
		} else if (b.type === "thinking") {
			const det = document.createElement("details");
			det.className = "thinking";
			det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 2 Q11.5 8.5 18 10 Q11.5 11.5 10 18 Q8.5 11.5 2 10 Q8.5 8.5 10 2 Z" fill="currentColor" stroke="none"/></svg><span class="tlabel">思考</span></summary><div class='thinking-body'></div>`;
			det.querySelector(".thinking-body").textContent = b.thinking;
			ia.md.prepend(det);
		}
	}
	if (!hasText && !ia.md.children.length) {
		ia.md.textContent = "(空回复)";
	}
	const meta = document.createElement("div");
	meta.className = "msg-meta";
	const bits = [];
	if (m.model) bits.push(m.model);
	if (m.usage?.totalTokens) bits.push(fmtTokens(m.usage.totalTokens) + " tokens" + (m.usage.cost?.total > 0 ? " · " + fmtCost(m.usage.cost.total) : ""));
	if (bits.length) meta.textContent = bits.join(" · ");
	if (m.stopReason === "error" || m.stopReason === "aborted") {
		// 空回复+出错 = 连接故障: 记录错误(供明细统计), 折叠整条旧故障 turn, 只留最新
		if (!hasText && !ia.md.children.length) {
			troubleErrors.push(m.errorMessage || m.stopReason);
			const prev = (ia.turn.parentNode || chatEl()).querySelector(".trouble-turn");
			if (prev) prev.remove();
			ia.turn.classList.add("trouble-turn");
		}
		ia.turn.appendChild(makeErrorEl(m.stopReason, m.errorMessage));
	} else {
		// 正常消息(有内容或非错误) → 连接恢复, 清空故障日志
		troubleErrors = [];
	}
	ia.bubble.appendChild(meta);
	state.currentAssistant = null;
	state.assistantParts.clear();
	scrollBottom();
}
function addToolFromToolCall(toolCallId, name, args) {
	makeToolCard(toolCallId, name, args, false, false, null, null);
}
function attachToolResult(m) {
	const item = state.toolItems.get(m.toolCallId);
	if (!item) return;
	finishToolCard(item, toolResultText(m.content), m.details, m.isError);
	scrollBottom();
}
function queueBanner(steering, followUp) {
	state.queue = { steering, followUp };
	const el = $("#queue-banner");
	const parts = [];
	if (steering?.length) parts.push(`${ICON.zapSm}<span>转向排队 ×${steering.length}：` + esc(steering.map((s) => "“" + s.slice(0, 24) + (s.length > 24 ? "…" : "") + "”").join(" ")) + `</span>`);
	if (followUp?.length) parts.push(`${ICON.queueSm}<span>跟进排队 ×${followUp.length}：` + esc(followUp.map((s) => "“" + s.slice(0, 24) + (s.length > 24 ? "…" : "") + "”").join(" ")) + `</span>`);
	if (!parts.length) { el.classList.add("hidden"); return; }
	el.innerHTML = parts.join(`<span class="qsep">·</span>`);
	el.classList.remove("hidden");
}

// ---------------------------------------------------------------------------
// event reducer
// ---------------------------------------------------------------------------
function onEvent(ev) {
	switch (ev.type) {
		case "agent_start": setStreaming(true); setStarState("waiting"); break; // turn 开始, 等模型首个 token → 等待(脉冲)
		case "agent_end": setStreaming(false); setStarState("idle"); break;
		case "agent_settled": setStreaming(false); setStarState("idle"); break; // pi's true end-of-turn signal (run-active flag cleared)
		case "message_start": {
			const m = ev.message;
			if (m.role === "user") addUserItem(userText(m.content), undefined, userImages(m.content));
			else if (m.role === "assistant") startAssistantTurn();
			else if (m.role === "toolResult") attachToolResult(m);
			else if (m.role === "bashExecution") bashItem(m);
			else if (m.role === "custom") customItem(m.customType, userText(m.content));
			break;
		}
		case "message_update": {
			const ae = ev.assistantMessageEvent;
			if (!ae) break;
			if ((ae.type === "text_delta" || ae.type === "thinking_delta" || ae.type === "toolcall_end") && !state.currentAssistant) startAssistantTurn();
			if (ae.type === "text_delta") { assistantAppend(ae.contentIndex, "text", ae.delta); setStarState("generating"); }
			else if (ae.type === "thinking_delta") { assistantAppend(ae.contentIndex, "thinking", ae.delta); setStarState("thinking"); }
			else if (ae.type === "toolcall_end") { addToolFromToolCall(ae.toolCall.id, ae.toolCall.name, ae.toolCall.arguments); setStarState("tool"); }
			break;
		}
		case "message_end": {
			const m = ev.message;
			if (m.role === "assistant") finishAssistant(m);
			else if (m.role === "toolResult") attachToolResult(m);
			break;
		}
		case "tool_execution_start": addToolFromToolCall(ev.toolCallId, ev.toolName, ev.args); setStarState("tool"); break;
		case "tool_execution_update": {
			let item = state.toolItems.get(ev.toolCallId);
			if (!item) item = makeToolCard(ev.toolCallId, ev.toolName, ev.args, false, false, null, null);
			const pr = ev.partialResult;
			if (pr) {
				const t = typeof pr === "string" ? pr : Array.isArray(pr?.content) ? toolResultText(pr.content) : "";
				if (t) { item.bodyEl.textContent = t; attachLongToggle(item.bodyEl); scrollBottom(); }
			}
			break;
		}
		case "tool_execution_end": {
			const item = state.toolItems.get(ev.toolCallId);
			if (item && !item.done) {
				const r = ev.result;
				const t = r && typeof r !== "string" && Array.isArray(r.content) ? toolResultText(r.content) : (typeof r === "string" ? r : "");
				finishToolCard(item, t, r?.details, ev.isError);
			}
			// 卡片可能已被 makeToolCard 提前完成(done=true), 但工具执行确实结束了,
			// 等模型下一句 → 等待(脉冲); 星星归位不依赖卡片 done 状态
			setStarState("waiting");
			break;
		}
		case "queue_update": queueBanner(ev.steering, ev.followUp); break;
		case "compaction_start": toast("正在压缩上下文…", "warn"); state.compacting = true; setCompactBtnBusy(true); syncSendButton(); break;
		// 取消: compact() 被中止会 reject, 服务器广播 error("压缩失败:…压缩取消"),
		// 由 error 处理器弹 toast; 真失败同样走 error 广播(聊天流 sysItem)
		case "compaction_end": state.compacting = false; setCompactBtnBusy(false); syncSendButton();
		// 摘要直接在事件里(result.summary)——pi 不会为压缩条目发 entry_appended,
		// 所以卡片必须在这里出, 这才是"压缩完立即显示"的实时路径
		if (!ev.aborted && !ev.errorMessage) {
			if (ev.result?.summary) compactionCard(ev.result.summary, ev.result.tokensBefore ? fmtTokens(ev.result.tokensBefore) + " tokens" : "", "上下文压缩");
			else sysItem("check", "上下文已压缩", "compaction");
		}
		break;
		case "auto_retry_start": {
			// 折叠: 只留最新一条重试, N/10 原地更新; 多次出错时可展开看时间顺序明细
			const d = document.createElement("div");
			d.className = "retry-wrap";
			const seq = troubleErrors; // 按发生时间顺序的错误序列(不聚合, 保留交错顺序)
			const summary = document.createElement("div");
			summary.className = "sys warn retry-summary";
			summary.innerHTML = ICON["refresh"] + "<span></span>";
			summary.querySelector("span").textContent = `自动重试 ${ev.attempt}/${ev.maxAttempts}` + (seq.length > 1 ? " ▾" : "");
			d.appendChild(summary);
			if (seq.length > 1) {
				const bd = document.createElement("div");
				bd.className = "retry-breakdown";
				bd.hidden = true;
				const merged = mergeAdjacent(seq); // 相邻相同错误合并: 1,2,1,1 → 1 / 2 / 1×2
				bd.innerHTML = merged.map((x, i) => `<div class="bd-row"><span class="bd-idx">${i+1}</span><span class="bd-msg">${esc(x.msg)}</span>${x.count > 1 ? `<span class="bd-count">×${x.count}</span>` : ""}</div>`).join("");
				d.appendChild(bd);
				summary.addEventListener("click", () => { bd.hidden = !bd.hidden; summary.classList.toggle("open", !bd.hidden); });
			}
			collapseTrouble("retry", d);
			hAppendNode(d); scrollBottom();
			break;
		}
		case "auto_retry_end": sysItem(ev.success ? "check" : "x", ev.success ? "重试成功" : "重试失败：" + (ev.finalError || ""), ev.success ? "" : "warn"); break;
		case "summarization_retry_scheduled": sysItem("refresh", `摘要重试 ${ev.attempt}/${ev.maxAttempts}…`, "warn"); break;
		case "summarization_retry_attempt_start": sysItem("refresh", "正在重试摘要生成…", "warn"); break;
		case "entry_appended": {
			const e = ev.entry;
			if (e.type === "custom_message" && e.display) customItem(e.customType, userText(e.content));
			else if (e.type === "label" && e.label) sysItem("pin", e.label, "label-pin");
			else if (e.type === "model_change") sysItem(null, "模型 → " + e.provider + "/" + e.modelId);
			else if (e.type === "thinking_level_change") sysItem(null, "思考级别 → " + e.thinkingLevel);
			else if (e.type === "compaction") compactionCard(e.summary, e.tokensBefore ? fmtTokens(e.tokensBefore) + " tokens" : "", "上下文压缩"); // 兜底: 若未来 pi 为压缩条目发 entry_appended, 也走卡片
			else if (e.type === "branch_summary") compactionCard(e.summary, "", "分支摘要");
			break;
		}
		case "session_info_changed": state.sessionName = ev.name; if (ev.name) state.sessionTitle = ev.name;
		if (renamePending && ev.name === renamePending) { toast("已改名为「" + ev.name + "」"); renamePending = null; }
		updateHeader(); break;		case "thinking_level_changed": state.thinkingLevel = ev.level; updateHeader(); renderMenu(); break;
	}
}

// ---------------------------------------------------------------------------
// header / streaming state
// ---------------------------------------------------------------------------
function setStreaming(on) {
	state.streaming = on;
	syncSendButton();
}
// 发送按钮统一 busy 语义: bashRunning / streaming / compacting 三者任一为真即"停止"态。
// 压缩也是一种"进行中"——压缩中按钮变停止, 点它发 abort(服务器 abort 处理器兼顾 abortCompaction)。
function syncSendButton() {
	const busy = state.bashRunning || state.streaming || state.compacting;
	const send = $("#btn-send");
	send.innerHTML = busy ? I(THEME.icons.stop, 22) : I(THEME.icons.send, 22);
	send.className = "send-btn" + (busy ? " is-stop" : "");
	const label = state.bashRunning ? "停止指令" : state.streaming ? "停止生成" : state.compacting ? "取消压缩" : "发送";
	send.setAttribute("aria-label", label);
	send.title = label;
	$("#screen-chat").classList.toggle("streaming", state.streaming || state.compacting);
}

// 从 WS 处理器抽出, 让确定性测试走同一条 bash_start 路径(置位 bashRunning + 建 live item)。
function onBashStart(p) {
	state.bashRunning = true;
	state.bashItem = liveBashItem(p.command, p.excluded);
	setStarState("tool");
	syncSendButton();
}

// 星星状态灯: 5 态, 全部由事件直接驱动(无定时器/无推断)。
// idle 静止 / waiting 等待模型响应 / thinking 思考(thinking_delta) /
// generating 生成(text_delta) / tool 工具或指令(tool_execution_* 或 bash_*)。
// 等待与生成共享 π 的 loading 脉冲形态(都是“模型连接活跃、数据在流动”),
// 但 aria-label 不同。等待间隙有明确边界(发送后→首 token、工具后→下一句),
// 不是模糊推断: = turn 在跑但不在思考也不在调工具。
// 视觉: 呼吸π核 —— 颜色归 CSS(st-* 类), 运动归下面的阻尼引擎(rAF+指数阻尼)。
// 引擎映射: idle→space(静止) / thinking→thinking(挤压拉伸) /
//           waiting+generating→loading(笔画脉冲) / tool→tool(轻倾+微光点)。
let starState = "idle";
const STAR_LABEL = { idle: "空闲", waiting: "等待模型响应", thinking: "模型思考中", generating: "模型生成中", tool: "工具执行中" };
const STAR_TO_PI = { idle: "space", waiting: "loading", thinking: "thinking", generating: "thinking", tool: "tool" };

// 呼吸π核引擎: 参数阻尼插值, 任意两态切换无缝过渡, 静止态自动休眠。
// 直接操作 HTML 里已有的 <g>/<path>/<circle>, 不重建 DOM(规格书铁律)。
const piIcon = (function () {
	const btn = $("#chat-fab");
	const svg = btn && btn.querySelector("svg");
	const g = svg && svg.querySelector("g");
	const path = svg && svg.querySelector("path");
	const dot = svg && svg.querySelector(".pi-spark");
	if (!g || !path) return { setState() {}, state: () => "space", cur: () => ({}) };
	const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
	let state = "space";
	let cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
	let rafId = null, lastTs = null, time = 0;
	const DAMP = 12; // ~0.25-0.35s 丝滑收敛
	function target(t) {
		if (state === "thinking") { const s = Math.sin(t * 3.6); return { sx: 1 + s * 0.16, sy: 1 - s * 0.14, rot: 0, lw: 4.6, spark: 0 }; }
		if (state === "tool") { const p = t * 5.2; return { sx: 1, sy: 1, rot: Math.sin(p) * 0.16, lw: 4.6, spark: 0.5 - 0.5 * Math.cos(p) }; }
		if (state === "loading") { return { sx: 1, sy: 1, rot: 0, lw: 4.6 + Math.sin(t * 5.5) * 1.4, spark: 0 }; }
		return { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 }; // space
	}
	function render() {
		const deg = (cur.rot * 180) / Math.PI;
		g.setAttribute("transform", `translate(24 25) rotate(${deg.toFixed(3)}) scale(${cur.sx.toFixed(4)} ${cur.sy.toFixed(4)}) translate(-24 -25)`);
		path.setAttribute("stroke-width", cur.lw.toFixed(3));
		if (dot) {
			if (cur.spark > 0.01) {
				dot.setAttribute("cy", (7.5 - cur.spark * 2.5).toFixed(3));
				dot.setAttribute("r", (2.6 * cur.spark).toFixed(3));
				dot.setAttribute("opacity", Math.min(1, cur.spark * 1.6).toFixed(3));
			} else { dot.setAttribute("r", "0"); dot.setAttribute("opacity", "0"); }
		}
	}
	function settledSpace() {
		return state === "space" && Math.abs(cur.sx - 1) < 0.001 && Math.abs(cur.sy - 1) < 0.001
			&& Math.abs(cur.rot) < 0.001 && Math.abs(cur.lw - 4.6) < 0.01 && cur.spark < 0.005;
	}
	function tick(now) {
		if (lastTs === null) lastTs = now;
		const dt = Math.max(0, Math.min((now - lastTs) / 1000, 0.05)); // 限帧防切后台跳变
		lastTs = now;
		time += dt;
		const tgt = target(time);
		const alpha = 1 - Math.exp(-DAMP * dt); // 帧率无关指数阻尼
		cur.sx += (tgt.sx - cur.sx) * alpha;
		cur.sy += (tgt.sy - cur.sy) * alpha;
		cur.rot += (tgt.rot - cur.rot) * alpha;
		cur.lw += (tgt.lw - cur.lw) * alpha;
		cur.spark += (tgt.spark - cur.spark) * alpha;
		if (settledSpace()) { cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 }; render(); rafId = null; return; } // 自动休眠
		render();
		rafId = requestAnimationFrame(tick);
	}
	function startLoop() {
		if (rafId !== null) return;
		if (typeof requestAnimationFrame === "undefined") { render(); return; } // jsdom 无 rAF: 静态渲染
		lastTs = null;
		rafId = requestAnimationFrame(tick);
	}
	function setState(next) {
		if (!["space", "thinking", "tool", "loading"].includes(next)) return;
		state = next;
		if (reduced) {
			// 无障碍降级: 不做动画, 直接 snap 到该态的代表性静帧
			cur = next === "thinking" ? { sx: 1.12, sy: 0.9, rot: 0, lw: 4.6, spark: 0 }
				: next === "tool" ? { sx: 1, sy: 1, rot: 0.1, lw: 4.6, spark: 0.6 }
				: next === "loading" ? { sx: 1, sy: 1, rot: 0, lw: 6.0, spark: 0 }
				: { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
			render();
			return;
		}
		startLoop();
	}
	render(); // 初始静止 π
	return { setState, state: () => state, cur: () => cur };
})();

function setStarState(s) {
	if (starState === s) return;
	const wasThinking = starState === "thinking";
	starState = s;
	fabEl.classList.remove("st-idle", "st-waiting", "st-thinking", "st-generating", "st-tool");
	fabEl.classList.add("st-" + s);
	fabEl.setAttribute("aria-label", STAR_LABEL[s]);
	piIcon.setState(STAR_TO_PI[s]); // 颜色(CSS 类) + 运动(阻尼引擎) 同步拨
	if (wasThinking && s !== "thinking") endActiveThinking();
}
// 离开思考态(thinking→文本/工具/空闲)时收尾: 关掉正在呼吸的"思考中…", 标签定格为"思考"
function endActiveThinking() {
	document.querySelectorAll("#chat-messages details.thinking.streaming").forEach((el) => {
		el.classList.remove("streaming");
		const t = el.querySelector(".tlabel");
		if (t) t.textContent = "思考";
	});
}
function updateHeader() {
	// 头部只放会话名; 工作目录和模型信息在右上角菜单的信息区
	$("#chat-title").textContent = state.sessionTitle || "新会话";
	// 菜单信息区与头部同源刷新, 永远反映当前 state
	$("#mi-cwd").textContent = state.cwd || "";
	const m = state.model;
	$("#mi-model").textContent = m ? `${m.name || m.id}（${m.provider}/${m.id}）· 思考 ${state.thinkingLevel ?? "?"}` : "无模型";
	const cu = state.contextUsage;
	const chip = $("#ctx-chip");
	if (cu && typeof cu.percent === "number") {
		const pct = Math.min(100, Math.max(0, Math.round(cu.percent)));
		chip.classList.remove("hidden");
		chip.classList.toggle("warn", pct >= 60 && pct < 85);
		chip.classList.toggle("danger", pct >= 85);
		$("#ctx-fill").style.width = pct + "%";
		$("#ctx-label").textContent = pct + "%";
		chip.title = `上下文 ${fmtTokens(cu.tokens)}/${fmtTokens(cu.contextWindow)} tokens（${pct}%）`;
	} else {
		chip.classList.add("hidden");
	}
}
// 双击/双击触头部会话名 → 内联输入重命名(TUI 语义: 空名=取消)。
// Enter 提交(乐观更新标题, 服务器 session_info_changed 回来时自然确认),
// Esc/失焦 取消。移动端双击 tap 会触发 dblclick。
let renamePending = null; // 等待服务器回执的新名字, 确认后弹 toast
$("#chat-title").addEventListener("dblclick", () => {
	const title = $("#chat-title");
	if (title.querySelector("input")) return;
	const current = state.sessionTitle || "";
	const inp = document.createElement("input");
	inp.className = "title-edit";
	inp.value = current;
	inp.setAttribute("aria-label", "会话名称");
	title.textContent = "";
	title.appendChild(inp);
	inp.focus();
	inp.select();
	let done = false;
	const finish = (commit) => {
		if (done) return;
		done = true;
		const next = inp.value.replace(/[\r\n]+/g, " ").trim();
		if (commit && next && next !== current) {
			state.sessionTitle = next; // 乐观更新, 服务器回执后自然一致
			renamePending = next;
			state.ws?.send(JSON.stringify({ type: "rename", name: next }));
		} else {
			renamePending = null;
		}
		updateHeader();
	};
	inp.addEventListener("keydown", (e) => {
		if (e.key === "Enter") finish(true);
		else if (e.key === "Escape") finish(false);
	});
	inp.addEventListener("blur", () => finish(false));
});

// ---------------------------------------------------------------------------
// composer
// ---------------------------------------------------------------------------
const input = () => $("#chat-input");
function autosize() {
	const t = input();
	t.style.height = "auto";
	t.style.height = Math.min(t.scrollHeight, 120) + "px";
}
function sendText(queue) {
	const text = input().value.trim();
	const files = state.pendingFiles || [];
	if ((!text && files.length === 0) || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
	const bang = state.bangMode || undefined;
	const msg = { type: "prompt", text, queue, bang };
	if (files.length) msg.files = files.map((f) => ({ name: f.name, data: f.data, mime: f.mime, isImage: f.isImage }));
	state.ws.send(JSON.stringify(msg));
	if (!bang) setStarState("waiting"); // 普通模型提示: 按下即等待(脉冲), 覆盖发送→agent_start 的间隙; !/!! 指令走 bash_start→tool
	state.bangMode = 0;
	syncBangUI();
	input().value = "";
	autosize();
	input().focus();
	state.pendingFiles = [];
	renderAttachPreview(); // 清掉待发附件缩略图
}
input().addEventListener("input", autosize);
// Enter = 换行；发送只走按钮（发送/转向/跟进）
// 感叹号三态切换：普通 → !（喂模型）→ !!（只记日志）→ 普通；状态只在按钮上，不往输入框里写字符
// 手机上点按钮会让焦点离开输入框、软键盘收起——点完后把焦点和光标位置还给输入框
const bangBtn = () => $("#btn-bang");
let caret = { s: 0, e: 0 };
const trackCaret = () => { const t = input(); caret = { s: t.selectionStart ?? 0, e: t.selectionEnd ?? 0 }; };
input().addEventListener("input", trackCaret);
input().addEventListener("click", trackCaret);
input().addEventListener("keyup", trackCaret);
bangBtn().addEventListener("click", () => {
	state.bangMode = (state.bangMode + 1) % 3;
	syncBangUI();
	guardBang();
});
function syncBangUI() {
	const n = state.bangMode;
	const b = bangBtn();
	b.classList.toggle("mode-0", n === 0);
	b.classList.toggle("mode-1", n === 1);
	b.classList.toggle("mode-2", n === 2);
	input().classList.toggle("cmd-1", n === 1);
	input().classList.toggle("cmd-2", n === 2);
	b.setAttribute("aria-label", n === 0 ? "切换指令模式" : n === 1 ? "指令模式一：输出喂给模型" : "指令模式二：只记日志不喂模型");
}
$("#btn-send").onclick = () => {
	if (state.bashRunning) state.ws?.send(JSON.stringify({ type: "bash_abort" }));
	else if (state.streaming || state.compacting) {
		state.compactionAborting = state.compacting; // 压缩中点停止 = 取消压缩, 置位让 error 处理器弹 toast
		state.ws?.send(JSON.stringify({ type: "abort" }));
	}
	else sendText(null);
};
$("#btn-queue").onclick = () => sendText("followUp");
$("#btn-steer").onclick = () => sendText(null);

// 桌面端: Ctrl+Enter(Mac 为 Cmd+Enter)直接发送, 复用发送按钮的全部逻辑
// (bash 运行中→中止, 流式中→中止, 否则发送)。普通 Enter 保持换行(默认行为);
// 移动端没有 Ctrl 键, 不受影响, 仍是 Enter 换行 + 点按钮发送。
input().addEventListener("keydown", (e) => {
	if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
		e.preventDefault();
		$("#btn-send").click();
	}
});

// ---- 文件附加: 图片压缩后喂视觉模型, 非图片只传 base64 让 AI 用 read 读 ----
const MAX_IMAGES = 4;
function fileToBase64(file) {
	return new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => { const s = String(r.result); const i = s.indexOf(","); resolve({ b64: s.slice(i + 1), mime: s.slice(5, i) }); };
		r.onerror = () => reject(r.error || new Error("read failed"));
		r.readAsDataURL(file);
	});
}
// 缩到 maxDim 内 + JPEG 质量递降, 直到解码后 ≤ maxBytes(约 1MB)
async function compressImage(file, maxDim, maxBytes) {
	maxDim = maxDim || 1024; maxBytes = maxBytes || 1048576;
	const url = URL.createObjectURL(file);
	try {
		const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("decode failed")); im.src = url; });
		const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
		const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
		const canvas = document.createElement("canvas");
		canvas.width = w; canvas.height = h;
		canvas.getContext("2d").drawImage(img, 0, 0, w, h);
		let q = 0.82, mime = "image/jpeg", b64;
		for (;;) {
			const dataUrl = canvas.toDataURL(mime, q);
			b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
			if (b64.length * 0.75 <= maxBytes || q <= 0.4) break;
			q -= 0.1;
		}
		return { b64, mime };
	} finally { URL.revokeObjectURL(url); }
}
function renderAttachPreview() {
	const box = document.getElementById("attach-preview");
	if (!box) return;
	if (!state.pendingFiles.length) { box.hidden = true; box.innerHTML = ""; return; }
	box.hidden = false;
	box.innerHTML = "";
	state.pendingFiles.forEach((f, i) => {
		const chip = document.createElement("div");
		chip.className = "attach-chip";
		if (f.isImage && f.preview) { const im = document.createElement("img"); im.src = f.preview; im.alt = f.name; chip.appendChild(im); }
		else { const ic = document.createElement("span"); ic.className = "attach-file-ic"; ic.textContent = "📄"; chip.appendChild(ic); }
		const nm = document.createElement("span"); nm.className = "attach-name"; nm.textContent = f.name; chip.appendChild(nm);
		const rm = document.createElement("button"); rm.className = "attach-rm"; rm.setAttribute("aria-label", "移除 " + f.name); rm.textContent = "×";
		rm.onclick = () => { if (f.preview) URL.revokeObjectURL(f.preview); state.pendingFiles.splice(i, 1); renderAttachPreview(); };
		chip.appendChild(rm);
		box.appendChild(chip);
	});
}
// 双入口选择器: 点回形针弹出「图片 / 文件」。图片走 accept=image/*(相机/相册);
// 文件走纯文档 accept(不含 image/*)—— HyperOS 对含 image/* 的 accept 只给相机/相册,
// 纯文档 accept 才会强制出 DocumentsUI 文件浏览器。
function attachChooser() {
	const c = document.getElementById("file-chooser");
	c.hidden = !c.hidden;
}
async function handleFilesChosen(fileList, fromInput) {
	const sel = Array.from(fileList || []);
	if (fromInput) fromInput.value = ""; // 允许重选同一文件
	for (const file of sel) {
		const isImage = (file.type || "").startsWith("image/");
		if (isImage) {
			if (state.pendingFiles.filter((f) => f.isImage).length >= MAX_IMAGES) { toast(`最多 ${MAX_IMAGES} 张图片`, "error"); continue; }
			try { const c = await compressImage(file); state.pendingFiles.push({ name: file.name, data: c.b64, mime: c.mime, isImage: true, preview: URL.createObjectURL(file) }); }
			catch { toast("图片处理失败: " + file.name, "error"); continue; }
		} else {
			try { const { b64, mime } = await fileToBase64(file); state.pendingFiles.push({ name: file.name, data: b64, mime: mime || "application/octet-stream", isImage: false }); }
			catch { toast("读取失败: " + file.name, "error"); continue; }
		}
	}
	renderAttachPreview();
}
// 回形针: 不再弹「图片/文件」二选一, 直接进文件管理器。点 #file-input-doc(无 accept):
// HyperOS 下强制出 DocumentsUI 文件浏览器, 桌面出原生文件选择器。选到的图片/文档
// 都由 handleFilesChosen 分流(图片压缩喂视觉模型, 文档传 base64 让 AI 用 read 读)。
$("#btn-attach").onclick = () => document.getElementById("file-input-doc").click();
$("#fc-img").onclick = () => { document.getElementById("file-chooser").hidden = true; document.getElementById("file-input-img").click(); };
$("#fc-doc").onclick = () => { document.getElementById("file-chooser").hidden = true; setTimeout(() => document.getElementById("file-input-doc").click(), 0); };
document.getElementById("file-input-img").addEventListener("change", (e) => handleFilesChosen(e.target.files, e.target));
document.getElementById("file-input-doc").addEventListener("change", (e) => handleFilesChosen(e.target.files, e.target));
function refreshSession() {
	if (!state.open) { toast("没有打开的会话"); return; }
	if (state.streaming || state.bashRunning || state.compacting) { toast("会话进行中,先停止再刷新", "error"); return; }
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) { toast("未连接", "error"); return; }
	toast("正在从会话文件重新加载…");
	state.ws.send(JSON.stringify({ type: "refresh" }));
	guardRefresh();
}
function syncRefreshBtn(drift) {
	const b = document.getElementById("btn-refresh");
	if (!b) return;
	b.classList.toggle("drift", drift);
	b.title = drift ? "会话文件已被外部修改,点击重新从磁盘加载" : "会话文件被外部修改过(TUI、压缩、手工编辑)时,重新从磁盘加载。黄色 = 内存节点与文件末尾不一致";
}
// Drift polling: external file writes fire no server event, so while a session
// is open we poll /api/state (cheap tail read server-side) to keep the button's
// yellow indicator current — the mobile equivalent of the TUI footer checking
// on every redraw.
setInterval(async () => {
	if (!state.open || state.screen !== "chat" || state.streaming) return;
	try {
		const res = await fetchWithTimeout("/api/state?token=" + encodeURIComponent(state.token));
		if (!res.ok) return;
		const s = await res.json();
		syncRefreshBtn(!!s.drift);
	} catch { /* transient — next tick retries */ }
}, 4000);
$("#btn-refresh").onclick = refreshSession;
// 压缩按钮是开关: 空闲时点 = 开始压缩; 压缩中再点 = 取消(服务器 abort 命令会调 abortCompaction)
function setCompactBtnBusy(busy) {
	const b = document.getElementById("btn-compact");
	if (!b) return;
	b.classList.toggle("busy", busy);
	b.setAttribute("aria-label", busy ? "停止压缩" : "压缩上下文");
	b.title = busy ? "停止压缩" : "压缩上下文(会先中止当前回合);再点一次取消";
}
// 焦点守卫: 按钮点击不改变键盘的当前状态。
// pointerdown 先于焦点变化触发, 记录点击前输入框是否有焦点;
// 点击后仅当原来有焦点才恢复(键盘不收), 原来没有就不碰(键盘不开)。
function focusGuard(btn) {
	let was = false;
	btn.addEventListener("pointerdown", () => { was = document.activeElement === input(); });
	return () => {
		if (!was) return;
		input().focus();
		try { input().setSelectionRange(caret.s, caret.e); } catch { /* readonly/不支持 */ }
	};
}
const guardBang = focusGuard(bangBtn());
const guardCompact = focusGuard($("#btn-compact"));
const guardRefresh = focusGuard($("#btn-refresh"));
$("#btn-compact").onclick = () => {
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) { toast("未连接", "error"); return; }
	// 取消时置位: 服务器会广播"压缩失败:…压缩取消", 前端据此弹 toast 而非聊天流 sysItem
	state.compactionAborting = state.compacting;
	state.ws.send(JSON.stringify(state.compacting ? { type: "abort" } : { type: "compact" }));
	guardCompact();
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#menu-overlay").classList.add("hidden"); });

// ---------------------------------------------------------------------------
// menu
// ---------------------------------------------------------------------------
function renderMenu() {
	const box = $("#menu-models");
	box.innerHTML = "";
	for (const m of state.models) {
		const b = document.createElement("button");
		const active = state.model && state.model.provider === m.provider && state.model.id === m.id;
		b.className = "model-row" + (active ? " active" : "");
		b.innerHTML = `<span class="m-name"></span><span class="m-id"></span><span class="m-check">${active ? "✓" : ""}</span>`;
		b.querySelector(".m-name").textContent = m.name || m.id;
		b.querySelector(".m-id").textContent = m.provider + "/" + m.id;
		b.onclick = () => {
			state.ws?.send(JSON.stringify({ type: "model", provider: m.provider, id: m.id }));
			$("#menu-overlay").classList.add("hidden");
		};
		box.appendChild(b);
	}
	const chips = $("#menu-thinking");
	chips.innerHTML = "";
	for (const lv of THINKING_LEVELS) {
		const c = document.createElement("button");
		c.className = "chip" + (state.thinkingLevel === lv ? " active" : "");
		c.textContent = lv;
		c.onclick = () => { state.ws?.send(JSON.stringify({ type: "thinking", level: lv })); };
		chips.appendChild(c);
	}
}
$("#chat-menu").onclick = () => { renderMenu(); $("#menu-overlay").classList.remove("hidden"); };
$("#menu-overlay").addEventListener("click", (e) => { if (e.target.id === "menu-overlay") e.target.classList.add("hidden"); });
$("#menu-compact").onclick = () => { state.ws?.send(JSON.stringify({ type: "compact" })); $("#menu-overlay").classList.add("hidden"); };
$("#menu-new").onclick = () => { $("#menu-overlay").classList.add("hidden"); if (confirm("在 " + shortCwd(state.cwd) + " 开始新会话？")) state.ws?.send(JSON.stringify({ type: "new-session" })); };
$("#menu-close").onclick = () => { $("#menu-overlay").classList.add("hidden"); if (confirm("关闭当前会话？")) state.ws?.send(JSON.stringify({ type: "close" })); };

// ---------------------------------------------------------------------------
// history windowing — 长会话内存控制。
// DOM 里只保留一段窗口:开会话时渲染最近 H_WINDOW 条,窗口外的范围用
// 占位块(.h-spacer)表示——estimate 块高为估值,folded 块高为被折叠批次
// 的实测高度。向上/向下滚动到块附近时按批次懒渲染(IO 触发),离开两个
// 视口以上的批次被折叠回占位块。滚动定位用 scrollHeight 增量修正,
// 任何情况下不跳。原始消息数据整体留在 state.h.items(纯 JSON,远小于
// DOM 树),渲染只是其中一段窗口的映射。
// ---------------------------------------------------------------------------
const H_WINDOW = 40;    // 开会话时渲染的条目数
const H_BATCH = 30;     // 每次懒渲染的条目数
const H_ITEM_H = 90;    // 未实测条目的高度估值(px/条)
const H_RECLAIM_VH = 2; // 距视口超过 N 个视口高的批次可被折叠

function hReset(items) {
	const el = chatEl();
	el.innerHTML = "";
	const h = state.h;
	h.items = items || [];
	h.batches = [];
	h.tailSpacer = null;
	state.toolItems.clear();
	state.currentAssistant = null;
	const n = h.items.length;
	h.start = Math.max(0, n - H_WINDOW);
	h.end = n;
	if (h.start > 0) hMakeSpacer("estimate", 0, h.start, h.start * H_ITEM_H, null);
	if (n > h.start) hRenderRange(h.start, n, null, "push");
	// 执行中被中断的工具(历史里没有对应 toolResult)会停在 pulse 加载态。
	// 回放结束后统一标成"中断", 避免加载态永远转。
	for (const item of state.toolItems.values()) {
		if (!item.done) {
			item.el.className = "tool-exec error";
			setToolStatus(item, "error");
			item.bodyEl.textContent = "(中断: 无执行结果)";
		}
	}
	hEnsureIO();
}
function hMakeSpacer(kind, start, count, height, beforeEl) {
	const s = document.createElement("div");
	s.className = "h-spacer";
	s.dataset.kind = kind;
	s.dataset.start = String(start);
	s.dataset.count = String(count);
	s.style.height = Math.max(0, height) + "px";
	s.setAttribute("aria-hidden", "true");
	chatEl().insertBefore(s, beforeEl || null);
	state.h.io?.observe(s);
	return s;
}
function hRenderRange(s, e, beforeEl, batchSide) {
	const frag = document.createDocumentFragment();
	const els = [];
	for (let i = s; i < e; i++) {
		const before = frag.childElementCount;
		applyHistoryItem(state.h.items[i], frag);
		for (let k = before; k < frag.childElementCount; k++) els.push(frag.childNodes[k]);
	}
	chatEl().insertBefore(frag, beforeEl || null);
	const batch = { start: s, end: e, els };
	if (batchSide === "unshift") state.h.batches.unshift(batch); else state.h.batches.push(batch);
	return batch;
}
// 活消息统一入口:尾部存在折叠占位块时先物化它,再追加。
function hAppendNode(node) {
	if (state.h.tailSpacer) hMaterializeTail();
	chatEl().appendChild(node);
	return node;
}
function hMaterializeTail() {
	const sp = state.h.tailSpacer;
	if (!sp || !sp.isConnected) { state.h.tailSpacer = null; return; }
	const start = +sp.dataset.start, count = +sp.dataset.count;
	hRenderRange(start, start + count, sp, "push");
	sp.remove();
	state.h.end = start + count;
	state.h.tailSpacer = null;
	state.h.io?.unobserve(sp);
}
function hFillSpacer(sp) {
	const h = state.h;
	if (!sp.isConnected || sp.dataset.done) return;
	const start = +sp.dataset.start, count = +sp.dataset.count;
	const isEstimate = sp.dataset.kind === "estimate";
	const n = isEstimate ? Math.min(H_BATCH, count) : count;
	const el = chatEl();
	// 占位块整体在视口上方 → 渲染后需修正 scrollTop 钉住当前内容
	const sr = sp.getBoundingClientRect(), er = el.getBoundingClientRect();
	const above = sr.bottom <= er.top + 1;
	const prevTop = el.scrollTop, prevHeight = el.scrollHeight;
	// DOM 中只有占位块在它前面 → 头部填充;否则是尾部填充
	let p = sp.previousElementSibling, headSide = true;
	while (p) { if (!p.classList.contains("h-spacer")) { headSide = false; break; } p = p.previousElementSibling; }
	hRenderRange(start, start + n, sp, headSide ? "unshift" : "push");
	if (isEstimate && count - n > 0) {
		sp.dataset.count = String(count - n);
		sp.style.height = ((count - n) * H_ITEM_H) + "px";
	} else { sp.remove(); h.io?.unobserve(sp); }
	if (headSide) h.start = Math.min(h.start, start);
	else { h.end = Math.max(h.end, start + n); if (h.tailSpacer === sp) h.tailSpacer = null; }
	if (above) el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
}
function hFoldBatch(batch, side) {
	const h = state.h;
	const first = batch.els[0], last = batch.els[batch.els.length - 1];
	const height = batch.els.reduce((s, e) => s + e.offsetHeight, 0) || batch.els.length * H_ITEM_H;
	const before = side === "head" ? first : last.nextElementSibling;
	const sp = hMakeSpacer("folded", batch.start, batch.els.length, height, before);
	for (const e of batch.els) e.remove();
	for (const [id, it] of [...state.toolItems]) if (it.el && batch.els.includes(it.el)) state.toolItems.delete(id);
	h.batches.splice(h.batches.indexOf(batch), 1);
	if (side === "head") h.start = batch.start;
	else { h.end = batch.start; h.tailSpacer = sp; }
	return sp;
}
let reclaimTick = false;
function hMaybeReclaim() {
	if (reclaimTick) return;
	reclaimTick = true;
	requestAnimationFrame(() => { reclaimTick = false; hReclaimStep(); });
}
function hReclaimStep() {
	const el = chatEl(); const h = state.h;
	if (!h.batches.length) return;
	const cr = el.getBoundingClientRect();
	const margin = ((cr.height || el.clientHeight || 600) * H_RECLAIM_VH);
	const b0 = h.batches[0];
	if (b0.els[b0.els.length - 1].getBoundingClientRect().bottom < cr.top - margin) { hFoldBatch(b0, "head"); return; }
	const b1 = h.batches[h.batches.length - 1];
	if (b1 !== b0 && b1.els[0].getBoundingClientRect().top > cr.bottom + margin) hFoldBatch(b1, "tail");
}
function hEnsureIO() {
	if (state.h.io || typeof IntersectionObserver === "undefined") return;
	state.h.io = new IntersectionObserver((entries) => {
		for (const en of entries) if (en.isIntersecting && en.target.classList.contains("h-spacer")) hFillSpacer(en.target);
	}, { root: chatEl(), rootMargin: "480px 0px 480px 0px" });
	for (const s of chatEl().querySelectorAll(".h-spacer")) state.h.io.observe(s);
}
// 测试缝:logic-test 在 jsdom 里无法产生真实布局,用它驱动折叠/填充。
window.__hTest = { reclaimStep: hReclaimStep, fillSpacer: hFillSpacer, attachLongToggle, md: mdToHtml, state: () => state.h, liveRenders: () => liveRenderCount, ws: () => state.ws, onEvent, applyHello, starState: () => starState, piState: () => piIcon.state(), piCur: () => piIcon.cur(), updateSessionLamp, applySessionStatus, sessionStatuses: () => state.sessionStatuses, bashRunning: () => state.bashRunning, onBashStart, makeErrorEl, collapseTrouble };

// ---------------------------------------------------------------------------
// websocket
// ---------------------------------------------------------------------------
function enableDevMode() {
	// dev server: never let a cached Service Worker stand between the
	// phone and the fresh files — unregister everything already active.
	if ("serviceWorker" in navigator) {
		navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
	}
	let b = document.getElementById("dev-badge");
	if (!b) {
		b = document.createElement("div");
		b.id = "dev-badge";
		b.textContent = "DEV · live reload";
		document.body.appendChild(b);
	}
	b.hidden = false;
}
function applyHello(p) {
	state.dev = !!p.dev;
	if (state.dev) enableDevMode();
	state.open = p.state.open;
	state.cwd = p.state.cwd;
	state.sessionFile = p.state.sessionFile;
	state.sessionName = p.state.sessionName;
	state.sessionTitle = p.state.sessionTitle;
	if (renamePending && p.state.sessionTitle === renamePending) renamePending = null; // 断线期间已确认, 静默
	state.model = p.state.model;
	state.thinkingLevel = p.state.thinkingLevel;
	// 多会话: bashRunning 是全局客户端状态, 只被 bash_start/bash_result 改, 不被
	// state 广播重置。切会话后旧会话的 bash_result 不再路由过来, bashRunning 会卡死
	// 在 true → 新会话发送按钮误显示"停止", 点击发 bash_abort 而非消息。必须在
	// 应用新会话快照时清掉(当前查看会话的 live bash 由它自己的 bash_start 重建)。
	state.bashRunning = false;
	state.bashItem = null;
	state.contextUsage = p.state.contextUsage ?? null;
	state.compacting = !!p.state.compacting;
	setCompactBtnBusy(!!p.state.compacting);
	state.models = p.models || [];
	setConn(true);
	if (p.state.open) {
		hReset(p.history || []);
		queueBanner([], []);
		setStreaming(p.state.streaming);
		// 重连: 子态(思考/生成/工具)是事件流, 快照不带, 等下一个事件再拨;
		// 但 streaming 在快照里 —— turn 还在跑就拨"等待"(脉冲), 不能误归空闲
		setStarState(p.state.streaming ? "waiting" : "idle");
		syncRefreshBtn(!!p.state.drift);
		updateHeader();
		show("chat");
		scrollBottom(true);
	} else {
		if (state.screen !== "home") show("home");
	}
}
function applyHistoryItem(item, parent) {
	switch (item.kind) {
		case "user": addUserItem(item.text, parent, item.images); break;
		case "assistant": {
			startAssistantTurn(parent);
			const ia = state.currentAssistant;
			ia.md.innerHTML = "";
			let hasText = false;
			for (const b of item.parts ?? []) {
				if (b.type === "text") { hasText = true; const d = document.createElement("div"); d.innerHTML = mdToHtml(b.text); ia.md.appendChild(d); }
				else if (b.type === "thinking") {
					const det = document.createElement("details");
					det.className = "thinking";
					det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 2 Q11.5 8.5 18 10 Q11.5 11.5 10 18 Q8.5 11.5 2 10 Q8.5 8.5 10 2 Z" fill="currentColor" stroke="none"/></svg><span class="tlabel">思考</span></summary><div class='thinking-body'></div>`;
					det.querySelector(".thinking-body").textContent = b.text;
					ia.md.prepend(det);
				} else if (b.type === "toolCall") {
					makeToolCard(b.toolCallId, b.toolName, b.args, false, false, null, null, parent);
				}
			}
			if (!hasText && !ia.md.children.length) ia.md.textContent = "(空回复)";
			const meta = document.createElement("div");
			meta.className = "msg-meta";
			const bits = [];
			if (item.model) bits.push(item.model);
		if (item.usage?.totalTokens) bits.push(fmtTokens(item.usage.totalTokens) + " tokens" + (item.usage.cost?.total > 0 ? " · " + fmtCost(item.usage.cost.total) : ""));
			if (bits.length) meta.textContent = bits.join(" · ");
			ia.bubble.appendChild(meta);
			if (item.stopReason === "error" || item.stopReason === "aborted") {
				if (!hasText && !ia.md.children.length) {
					troubleErrors.push(item.errorMessage || item.stopReason);
					const prev = (ia.turn.parentNode || chatEl()).querySelector(".trouble-turn");
					if (prev) prev.remove();
					ia.turn.classList.add("trouble-turn");
				}
				ia.turn.appendChild(makeErrorEl(item.stopReason, item.errorMessage));
			} else {
				troubleErrors = [];
			}
			state.currentAssistant = null;
			break;
		}
		case "toolResult": attachToolResult(item); break;
		case "bash": bashItem(item, parent); break;
		case "custom": customItem(item.customType, item.text, parent); break;
		case "compaction": compactionCard(item.summary, item.tokensBefore ? fmtTokens(item.tokensBefore) + " tokens" : "", "上下文压缩", parent); break;
		case "branch": compactionCard(item.summary, "", "分支摘要", parent); break;
		case "system": {
			let text = item.text || "";
			let icon = null;
			if (item.tone === "label") { icon = "pin"; text = text.replace(/^\u{1F4CC}\s*/u, ""); }
			sysItem(icon, text, item.tone === "label" ? "label-pin" : item.tone === "warn" ? "warn" : "", parent);
			break;
		}
	}
}
function connect() {
	if (!state.token) { show("token"); return; }
	// Guard: a half-dead socket (network flap, screen sleep) may still be
	// nominally OPEN when the reconnect timer or a page restore fires. Without
	// this, two live sockets both receive hellos/states and each schedules its
	// own reconnect — the 4-way reconnect storms seen on flaky ZeroTier links.
	const old = state.ws;
	if (old && (old.readyState === WebSocket.CONNECTING || old.readyState === WebSocket.OPEN)) {
		try { old.onclose = null; old.onerror = null; old.close(); } catch {}
	}
	const proto = location.protocol === "https:" ? "wss" : "ws";
	const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(state.token)}`);
	state.ws = ws;
	ws.onopen = () => {
		state.reconnectMs = 500;
		setConn(true);
		// the server automatically sends a hello on connect
	};
	ws.onmessage = (e) => {
		let p;
		try { p = JSON.parse(e.data); } catch { return; }
		if (p.type === "hello") applyHello(p);
		else if (p.type === "event") onEvent(p.event);
		else if (p.type === "state") {
			state.open = p.open; state.cwd = p.cwd; state.model = p.model;
			state.thinkingLevel = p.thinkingLevel; state.sessionName = p.sessionName;
			state.sessionTitle = p.sessionTitle;
			state.sessionFile = p.sessionFile; reportVisibleSession(); state.contextUsage = p.contextUsage ?? null;
			if (p.sessionFile && p.cwd) state.sessionCwd.set(p.sessionFile, p.cwd); // 通知用缓存
			state.compacting = !!p.compacting;
			setCompactBtnBusy(!!p.compacting);
			syncRefreshBtn(!!p.drift);
			setStreaming(p.streaming);
			updateHeader();
		} else if (p.type === "user_prompt") {
			if (p.queued) sysItem(p.queued === "followUp" ? "queue" : "zap", p.queued === "followUp" ? "已排入跟进队列" : "已排入转向队列", "warn");
		} else if (p.type === "bash_start") {
			onBashStart(p);
		} else if (p.type === "bash_chunk") {
			if (state.bashItem) state.bashItem.bodyEl.textContent += p.chunk;
			scrollBottom();
		} else if (p.type === "bash_result") {
			if (state.bashItem) {
				if (!state.bashItem.bodyEl.textContent && p.output) state.bashItem.bodyEl.textContent = p.output;
				finishLiveBash(state.bashItem, p.exitCode, p.cancelled, p.truncated);
			}
			state.bashItem = null;
			state.bashRunning = false;
			syncSendButton();
			setStarState("waiting"); // 指令跑完, 等模型消化输出 → 等待(脉冲)
			scrollBottom();
		} else if (p.type === "closed") {
			state.open = false; state.cwd = null; state.model = null; state.sessionFile = null;
			setStreaming(false);
			setStarState("idle");
			show("home");
		} else if (p.type === "session_status") {
			// P3: 某会话的 streaming 翻转(查看中的或后台的都算)。更新 map + 就地改灯。
			const prev = state.sessionStatuses.get(p.sessionFile);
			const wasRunning = prev ? prev.running : false;
			applySessionStatus(p.sessionFile, !!p.running);
			// 回合真正结束(running true→false 翻转)。若用户此刻没在看这个会话
			// (在别的会话 / 别的屏幕 / 页面后台) → 发系统通知。
			// 即发即弃、不持久化: 杀掉软件重开不会集中弹旧通知(无反弹)。
			if (wasRunning && !p.running) notifySessionEnded(p.sessionFile);
		} else if (p.type === "error") {
			// 压缩取消: 客户端刚发了 abort(state.compactionAborting), 服务器回"压缩失败"错误 → 弹 toast, 不进聊天流
			if (state.compactionAborting && /压缩失败/.test(p.message)) { state.compactionAborting = false; toast("压缩已取消", "warn"); }
			else sysItem("x", p.message, "warn");
		} else if (p.type === "__dev_reload") {
			// dev-only: server's fs.watch fired on a web/ file change.
			// Full reload is safe: token lives in localStorage, the session
			// lives server-side, hello restores the scene after reconnect.
			sysItem("zap", "DEV: " + p.file + " 变更,刷新中…", "warn");
			setTimeout(() => location.reload(), 400);
		}
	};
	ws.onclose = (e) => {
		setConn(false);
		setStreaming(false);
		if (e.code === 4401) { state.token = null; localStorage.removeItem("pi-mobile-token"); show("token"); return; }
		setTimeout(connect, state.reconnectMs);
		state.reconnectMs = Math.min(state.reconnectMs * 1.6, 8000);
	};
	ws.onerror = () => ws.close();
}

// ---------------------------------------------------------------------------
// auth + boot
// ---------------------------------------------------------------------------
function setToken(t) {
	state.token = t;
	localStorage.setItem("pi-mobile-token", t);
}
async function validateToken() {
	try {
		const res = await fetch("/api/state?token=" + encodeURIComponent(state.token));
		if (res.ok) { connect(); return; }
	} catch {}
	show("token");
}
$("#token-go").onclick = () => {
	const t = $("#token-input").value.trim();
	if (!t) return;
	setToken(t);
	connect();
};
$("#token-input").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#token-go").click(); });

const PP_STATUS = {
	ok: { label: "生效中", sub: "转发到当前 WSL" },
	stale: { label: "已失效", sub: "目标 WSL IP 已变化(WSL 重启过)" },
	windows: { label: "Windows 本机", sub: "转发到 Windows 上的服务" },
	external: { label: "外部主机", sub: "转发到其他主机" },
};
async function openPortsScreen() {
	show("ports");
	const list = $("#ports-list");
	list.innerHTML = "";
	list.appendChild(loadingEl());
	$("#ports-warn").classList.add("hidden");
	$("#ports-wslip").textContent = "";
	try {
		const res = await api("/api/portproxy");
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		const { wslIp, rules, firewallRule, firewallLan } = await res.json();
		$("#ports-wslip").textContent = "WSL IP：" + (wslIp || "未知");
		const warn = $("#ports-warn");
		const staleN = rules.filter((r) => r.status === "stale").length;
		if (staleN) {
			warn.textContent = `有 ${staleN} 条规则指向旧的 WSL IP —— 在 Windows 上以管理员重跑 win/portproxy-4780.bat 即可修复`;
			warn.classList.remove("hidden");
		} else if (rules.length && !firewallRule && !firewallLan) {
			warn.textContent = "未找到防火墙放行规则 —— 局域网访问会被 Windows 防火墙拦掉,在 Windows 上以管理员重跑 win/portproxy-4780.bat";
			warn.classList.remove("hidden");
		}
		renderPorts(rules);
	} catch (e) {
		list.innerHTML = "";
		list.appendChild(emptyEl("x", "读取失败：" + e.message));
	}
}
function renderPorts(rules) {
	const list = $("#ports-list");
	list.innerHTML = "";
	if (!rules.length) { list.appendChild(emptyEl("x", "没有任何转发规则")); return; }
	for (const r of rules) {
		const s = PP_STATUS[r.status] || PP_STATUS.external;
		const b = document.createElement("div");
		b.className = "row";
		b.innerHTML = `<span class="row-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13m0 0-3-3m3 3-3 3"/><path d="M20 16H7m0 0 3-3m-3 3 3 3"/></svg></span><span class="row-main"><span class="row-title"></span><span class="row-sub"></span></span><span class="row-badge"><span class="pp-status ${r.status}">${s.label}</span></span>`;
		b.querySelector(".row-title").textContent = `${r.listenAddress}:${r.listenPort} → ${r.connectAddress}:${r.connectPort}`;
		b.querySelector(".row-sub").textContent = s.sub;
		list.appendChild(b);
	}
}

$("#btn-browse").onclick = () => { show("browse"); browse("~"); };
$("#btn-ports").onclick = openPortsScreen;
$("#btn-all-sessions").onclick = () => openSessionsScreen(null, true);
$("#browse-back").onclick = () => show("home");
$("#ports-back").onclick = () => show("home");
$("#browse-open").onclick = () => { if (state.browsePath) openSessionsScreen(state.browsePath, false); };
$("#sessions-back").onclick = () => show("home");
$("#new-session").onclick = () => { if (state.sessionsCwd) startNewSession(state.sessionsCwd); };
$("#chat-home").onclick = () => show("home");

// copy buttons (event delegation)
document.addEventListener("click", (e) => {
	const btn = e.target.closest(".copy-btn");
	if (!btn) return;
	const pre = document.getElementById(btn.dataset.target);
	if (!pre) return;
	navigator.clipboard.writeText(pre.textContent).then(() => {
		btn.classList.add("ok");
		btn.innerHTML = ICON.checkSm;
		setTimeout(() => { btn.classList.remove("ok"); btn.innerHTML = ICON.copy; }, 1200);
	});
});

// 下载按钮(助手用 file: 链接发给用户的文件): 走 /api/file 取回 blob 触发浏览器下载。
// fetchWithTimeout 会自动附加 token;路径由服务端限定在当前会话 cwd 内。
document.addEventListener("click", async (e) => {
	const btn = e.target.closest(".file-dl");
	if (!btn || btn.disabled) return;
	const raw = btn.dataset.filepath;
	if (!raw) return;
	let p = raw;
	try { p = decodeURIComponent(p); } catch {} // 路径可能被 %xx 编码(空格→%20 等), 先还原成原始路径, 避免双重编码 404
	btn.disabled = true;
	try {
		const r = await fetchWithTimeout("/api/file?path=" + encodeURIComponent(p) + "&token=" + encodeURIComponent(state.token));
		if (!r.ok) throw new Error("HTTP " + r.status);
		const blob = await r.blob();
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = p.split("/").pop() || "download";
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(a.href), 2000);
		toast("已开始下载", "ok");
	} catch (err) {
		toast("下载失败: " + (err.message || err), "err");
	} finally {
		btn.disabled = false;
	}
});

// AI 内联图片(file-img): 点击开 lightbox 全屏查看(双指缩放/双击/滑动关闭, 见 lightbox IIFE)
document.addEventListener("click", (e) => {
	const img = e.target.closest(".file-img");
	if (img && img.src) openLightbox(img.src);
});

// 主题初始化:localStorage 优先,其次跟随系统,默认夜间
(function initTheme() {
	let t = null;
	try { t = localStorage.getItem("pi-theme"); } catch { /* ignore */ }
	if (t !== "light" && t !== "dark") t = (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) ? "light" : "dark";
	setTheme(t, false);
})();
for (const b of document.querySelectorAll(".theme-btn")) b.onclick = () => setTheme(currentTheme() === "light" ? "dark" : "light");

// PWA service worker
if ("serviceWorker" in navigator) {
	window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// 会话结束通知权限: 首次用户交互时申请(移动端需手势触发), 只问一次。
// 授予后, 后台会话回合结束会弹系统通知(见 notifySessionEnded)。
// 即发即弃不持久化, 杀掉重开不会集中弹旧通知。
(function initNotifyPerm() {
	if (window.PiMobileAndroid || typeof Notification === "undefined" || Notification.permission !== "default") return;
	const ask = () => {
		try { const p = Notification.requestPermission(); (p && p.then ? p.then(() => {}) : p); } catch {}
		document.removeEventListener("pointerdown", ask);
		document.removeEventListener("keydown", ask);
	};
	document.addEventListener("pointerdown", ask, { once: true, passive: true });
	document.addEventListener("keydown", ask, { once: true });
})();

// boot: token from URL query, then localStorage
const urlToken = new URLSearchParams(location.search).get("token");
if (urlToken) setToken(urlToken);
const saved = localStorage.getItem("pi-mobile-token");
if (!urlToken && saved) setToken(saved);
if (state.token) connect();
else show("token");

// ---------------------------------------------------------------------------
// 图片灯箱: 点聊天里的图片全屏放大。
// 手势: 双指捏合缩放 + 拖动平移; 双击切换放大/还原; 未放大时下滑或点空白关闭。
// ---------------------------------------------------------------------------
(function lightbox() {
	const lb = document.getElementById("lightbox");
	if (!lb) return;
	const img = document.getElementById("lightbox-img");
	let scale = 1, tx = 0, ty = 0, base = 1, pinch0 = 0, pt0 = null, moved = false, lastTap = 0;
	function apply() { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; img.classList.toggle("zoomed", scale > 1.01); }
	function clamp() {
		const r = img.getBoundingClientRect();
		// 放大后不让图片边缘拖出屏幕太多: 限制平移范围 = 溢出量
		const maxX = Math.max(0, (r.width - window.innerWidth) / 2);
		const maxY = Math.max(0, (r.height - window.innerHeight) / 2);
		tx = Math.min(maxX, Math.max(-maxX, tx));
		ty = Math.min(maxY, Math.max(-maxY, ty));
	}
	window.openLightbox = (src) => {
		img.src = src; scale = base = 1; tx = ty = 0; moved = false; apply(); lb.hidden = false;
	};
	function close() { lb.hidden = true; img.removeAttribute("src"); }
	function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
	function mid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }
	lb.addEventListener("touchstart", (e) => {
		if (e.touches.length === 2) { pinch0 = dist(e.touches); pt0 = mid(e.touches); moved = true; }
		else if (e.touches.length === 1) { pt0 = { x: e.touches[0].clientX, y: e.touches[0].clientY }; moved = false; }
	}, { passive: true });
	lb.addEventListener("touchmove", (e) => {
		if (e.touches.length === 2 && pinch0) {
			e.preventDefault();
			const d = dist(e.touches);
			const m = mid(e.touches);
			// 以双指中点为锚缩放, 保持该点下像素不动
			const f = d / pinch0;
			const ns = Math.min(6, Math.max(1, base * f));
			const k = ns / scale;
			tx = m.x - window.innerWidth / 2 - (m.x - window.innerWidth / 2 - tx) * k;
			ty = m.y - window.innerHeight / 2 - (m.y - window.innerHeight / 2 - ty) * k;
			scale = ns; apply(); clamp();
		} else if (e.touches.length === 1 && pt0) {
			const dx = e.touches[0].clientX - pt0.x, dy = e.touches[0].clientY - pt0.y;
			if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
			if (scale > 1.01) { tx += dx; ty += dy; pt0 = { x: e.touches[0].clientX, y: e.touches[0].clientY }; apply(); clamp(); e.preventDefault(); }
			else if (dy > 0) { // 未放大时下滑: 跟手下移 + 淡出, 松手过阈值则关闭
				ty = dy; img.style.opacity = String(Math.max(0, 1 - dy / 240)); apply(); e.preventDefault();
			}
		}
	}, { passive: false });
	lb.addEventListener("touchend", (e) => {
		if (e.touches.length === 0) {
			if (scale <= 1.01 && ty > 120) return close(); // 下滑关闭
			if (scale <= 1.01) { img.style.opacity = ""; ty = 0; apply(); }
			if (!moved) {
				const now = Date.now();
				if (now - lastTap < 300) { // 双击: 切换放大
					scale = base = scale > 1.01 ? 1 : 2.5; if (scale === 1) { tx = ty = 0; } apply(); clamp();
					lastTap = 0;
				} else { lastTap = now; setTimeout(() => { if (lastTap && Date.now() - lastTap >= 300 && scale <= 1.01) close(); }, 320); }
			}
			pt0 = null; pinch0 = 0;
		}
	});
	// 桌面: 滚轮缩放 + 点击关闭
	lb.addEventListener("wheel", (e) => { e.preventDefault(); const f = e.deltaY < 0 ? 1.15 : 1 / 1.15; scale = base = Math.min(6, Math.max(1, scale * f)); apply(); clamp(); }, { passive: false });
	lb.addEventListener("click", (e) => { if (e.target === lb && scale <= 1.01) close(); });
	window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !lb.hidden) close(); });
})();
