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
const PERM_MODES = ["strict", "ask", "allow"];
// 计划模式按钮双形态: 关=列表勾, 开=锁定(只读)
const PLAN_ICON_OFF = '<path d="M9 5.5h11M9 12h11M9 18.5h11"/><path d="m4 5.5 1.5 1.5L8 4.5"/><path d="m4 12 1.5 1.5L8 11.5"/><path d="m4 18.5 1.5 1.5L8 17.5"/>';
const PLAN_ICON_ON = '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><circle cx="12" cy="15" r="1.4" fill="currentColor" stroke="none"/>';
// 计划模式 UI 统一入口: 状态+背景+图标形态一起切; 点击时乐观先切, plan-state 到达后校正
function setPlanUI(on) {
	state.planActive = !!on;
	const pb = $("#btn-plan");
	pb?.classList.toggle("on", state.planActive);
	const svg = pb?.querySelector("svg");
	if (svg) svg.innerHTML = state.planActive ? ((THEME.icons.ui && THEME.icons.ui.planOn) || PLAN_ICON_ON) : ((THEME.icons.ui && THEME.icons.ui.planOff) || PLAN_ICON_OFF);
}

// ---------------------------------------------------------------------------
// theme — 夜间/日间,默认跟随系统,手动切换后持久化
// ---------------------------------------------------------------------------
function currentTheme() { return document.documentElement.dataset.theme || "dark"; }
function setTheme(t, save = true) {
	document.documentElement.dataset.theme = t;
	const m = document.querySelector('meta[name="theme-color"]');
	if (m) m.content = t === "light" ? "#f8f9fb" : "#0a0a0c";
	if (window.PiThemeEngine) window.PiThemeEngine.syncMode();
	if (save) try { localStorage.setItem("pi-theme", t); } catch { /* ignore */ }
	syncThemeBtns();
}
function syncThemeBtns() {
	const t = currentTheme();
	const uiIcons = (typeof THEME !== "undefined" && THEME && THEME.icons && THEME.icons.ui) || {};
	const moonSvg = uiIcons.moon ? I(uiIcons.moon, 20) : ICON.moon;
	const sunSvg = uiIcons.sun ? I(uiIcons.sun, 20) : ICON.sun;
	for (const b of document.querySelectorAll(".theme-btn")) {
		b.innerHTML = t === "light" ? moonSvg : sunSvg;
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
		file: {
			image:   '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.3" cy="9" r="1.7" fill="currentColor" stroke="none"/><path d="M4.5 17.5 9 13.2l3.3 3.1 3.2-3.1 4.5 4.3z" fill="currentColor" stroke="none"/>',
			code:    '<path d="M8.5 7.5 4 12l4.5 4.5"/><path d="M15.5 7.5 20 12l-4.5 4.5"/><path d="M13.3 5.5 10.7 18.5"/>',
			data:    '<path d="M9 5.5C7 5.5 7.5 8 7.5 9.5S7 12.5 5 12.5c2 0 2.5 1.5 2.5 3S7 18.5 9 18.5"/><path d="M15 5.5c2 0 1.5 2.5 1.5 4s.5 3 2.5 3c-2 0-2.5 1.5-2.5 3s.5 3-1.5 3"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
			database:'<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6"/><path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>',
			archive: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/><path d="M6.5 9.5l1.5-.9 1.5.9 1.5-.9 1.5.9 1.5-.9 1.5.9 1.5-.9 1.5.9"/><circle cx="12" cy="9.5" r="1.2" fill="currentColor" stroke="none"/>',
			audio:   '<circle cx="8" cy="17" r="2.6" fill="currentColor" stroke="none"/><path d="M10.6 17V6.5"/><path d="M10.6 6.5c2.8.8 4 2.3 4 4.8"/>',
			video:   '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M10.3 9.2 15 12l-4.7 2.8z" fill="currentColor" stroke="none"/>',
			word:    '<path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.5z"/><path d="M14 4.5V9.5h4.5"/><path d="M8.5 11.5 10 16l1.5-4 1.5 4 1.5-4.5"/>',
			sheet:   '<rect x="4.5" y="5" width="15" height="14" rx="1.5"/><path d="M4.5 9.7h15M4.5 14.3h15"/><path d="M9.5 5v14M14.5 5v14"/>',
			slides:  '<rect x="3.5" y="4.5" width="17" height="11" rx="1.5"/><path d="M12 15.5v3.5M7.5 19h9"/><path d="M7.5 12.5V10M10.75 12.5V8M14 12.5v-4M16.5 12.5V9.5"/>',
			pdf:     '<path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.5z"/><path d="M14 4.5V9.5h4.5"/><rect x="7.3" y="12.3" width="9.4" height="4" rx="0.8" fill="currentColor" stroke="none"/>',
			text:    '<path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.5z"/><path d="M14 4.5V9.5h4.5"/><path d="M8.5 13.5h7M8.5 16.5h4.5"/>',
			font:    '<path d="M6 18.5 12 5.5l6 13"/><path d="M8.3 14h7.4"/>',
			exec:    '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9 18 18M18 6l-2.1 2.1M8.1 15.9 6 18"/>',
			generic: '<path d="M14 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.5z"/><path d="M14 4.5V9.5h4.5"/><path d="M9.9 11.2c0-1.7 1.1-2.7 2.5-2.7s2.3.9 2.3 2.2c0 1.4-1.1 1.7-1.9 2.3-.4.3-.6.6-.6 1.2"/><circle cx="12.2" cy="16.9" r="0.9" fill="currentColor" stroke="none"/>'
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
		stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
		terminal: '<path d="m5.5 7.5 4.5 4.5-4.5 4.5"/><path d="M12.5 16.5h6"/>',
		perm: '<path d="M12 3l7 3v5c0 4.6-3 8.2-7 9.5-4-1.3-7-4.9-7-9.5V6z"/>',
		// 权限三态独立图标：strict（盾牌+锁严格防护）/ ask（盾牌+询问点）/ allow（开放闪电全放行）
		permModes: {
			strict: '<path d="M12 2.8l7 3v5.2c0 4.6-3 8.2-7 9.5-4-1.3-7-4.9-7-9.5V5.8z"/><rect x="9.3" y="10.8" width="5.4" height="4.2" rx="1"/><path d="M10.4 10.8V9.2a1.6 1.6 0 0 1 3.2 0v1.6"/>',
			ask: '<path d="M12 2.8l7 3v5.2c0 4.6-3 8.2-7 9.5-4-1.3-7-4.9-7-9.5V5.8z"/><path d="M10.2 9.4a1.9 1.9 0 0 1 3.6.7c0 1.2-1.8 1.4-1.8 2.4"/><circle cx="12" cy="15.2" r="0.9" fill="currentColor" stroke="none"/>',
			allow: '<path d="M12 2.8l7 3v5.2c0 4.6-3 8.2-7 9.5-4-1.3-7-4.9-7-9.5V5.8z" opacity="0.45"/><path d="M13 7.5 9.2 12.6H12l-.8 4.4 3.8-5.1h-2.8z"/>'
		},
		model: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
		// 思考强度 effort 图标: 电池格纯线稿(描边格无填充), max=满格+静态外圈光环
		effort: [
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/>',
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/>',
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/>',
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/>',
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/>',
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.22"/>',
			'<rect x="2.4" y="5.9" width="17.6" height="12.2" rx="3.4" stroke-width="1.6"/><rect x="20.4" y="10.2" width="1.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="4.50" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="7.05" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="9.60" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="12.15" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="14.70" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="17.25" y="8.1" width="1.95" height="7.8" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.1" opacity="1"/><rect x="1.1" y="4.6" width="20.2" height="14.8" rx="4.4" fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.5"/>'
		],
		// 模型厂家图标(simple-icons, CC0): 内层 path 按 provider/id 关键字匹配; 未命中回退通用芯片图标
		models: {
			openai: '<path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/>',
			anthropic: '<path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z"/>',
			google: '<path d="m11.446 16.122-.957 2.196a1.034 1.034 0 0 1-1.906 0l-.957-2.196a8.455 8.455 0 0 0-4.303-4.358l-2.638-1.17c-.839-.372-.839-1.593 0-1.965L3.24 7.494A8.452 8.452 0 0 0 7.605 2.99L8.576.651a1.033 1.033 0 0 1 1.919 0l.972 2.339a8.452 8.452 0 0 0 4.365 4.504l2.555 1.135c.839.372.839 1.593 0 1.965l-2.638 1.17a8.455 8.455 0 0 0-4.303 4.358Zm8.907 6.922-.27.617a.553.553 0 0 1-1.02 0l-.27-.617a4.77 4.77 0 0 0-2.426-2.459l-.83-.368c-.449-.2-.449-.853 0-1.052l.783-.348a4.769 4.769 0 0 0 2.461-2.541l.277-.667a.554.554 0 0 1 1.029 0l.277.667a4.764 4.764 0 0 0 2.46 2.541l.785.348c.448.199.448.852 0 1.052l-.832.368a4.762 4.762 0 0 0-2.424 2.459Z"/>',
			deepseek: '<path d="M23.748 4.651c-.254-.124-.364.113-.512.233-.051.04-.094.09-.137.137-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.155-.708-.311-.955-.65-.172-.24-.219-.509-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.094.172.187.129.323-.082.28-.18.553-.266.833-.055.179-.137.218-.328.14a5.5 5.5 0 0 1-1.737-1.179c-.857-.828-1.631-1.743-2.597-2.46a12 12 0 0 0-.689-.47c-.985-.957.13-1.743.387-1.836.27-.098.094-.433-.778-.428-.872.003-1.67.295-2.687.685a3 3 0 0 1-.465.136 9.6 9.6 0 0 0-2.883-.101c-1.885.21-3.39 1.1-4.497 2.622C.082 8.776-.231 10.854.152 13.02c.403 2.284 1.568 4.175 3.36 5.653 1.857 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.132-.284 4.994-1.86.47.234.962.328 1.78.398.629.058 1.235-.031 1.705-.129.735-.155.684-.836.418-.961-2.155-1.004-1.682-.595-2.112-.926 1.095-1.295 2.768-3.598 3.284-6.733.05-.346.115-.834.108-1.114-.004-.171.035-.238.23-.257a4.2 4.2 0 0 0 1.545-.475c1.397-.763 1.96-2.016 2.093-3.517.02-.23-.004-.467-.247-.588M11.58 18.168c-2.088-1.642-3.101-2.183-3.52-2.16-.39.024-.32.472-.234.763.09.288.207.487.371.74.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.168-1.361-.801-2.5-1.86-3.301-3.306-.775-1.393-1.225-2.888-1.299-4.482-.02-.385.094-.522.477-.592a4.7 4.7 0 0 1 1.53-.038c2.131.311 3.946 1.264 5.467 2.774.868.86 1.525 1.887 2.202 2.89.72 1.066 1.494 2.082 2.48 2.915.348.291.626.513.892.677-.802.09-2.14.109-3.055-.615zm1.001-6.44a.306.306 0 0 1 .415-.287.3.3 0 0 1 .113.074.3.3 0 0 1 .086.214c0 .17-.136.307-.308.307a.303.303 0 0 1-.306-.307m3.11 1.596c-.2.081-.4.151-.591.16a1.25 1.25 0 0 1-.798-.254c-.274-.23-.47-.358-.551-.758a1.7 1.7 0 0 1 .015-.588c.07-.327-.007-.537-.238-.727-.188-.156-.426-.199-.689-.199a.6.6 0 0 1-.254-.078.253.253 0 0 1-.114-.358 1 1 0 0 1 .192-.21c.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.392.451.462.576.685.915.176.264.336.536.446.848.066.194-.02.353-.25.45"/>',
			kimi: '<path d="M21.765.351C22.998.351 24 1.353 24 2.586S22.998 4.82 21.765 4.82h-1.974c-.15 0-.26-.12-.26-.26V2.586A2.237 2.237 0 0 1 21.765.35M9.41 13.388l8.447-8.377c.16-.16.07-.471-.14-.471h-4.55s-.1.02-.14.06l-9.099 9.029c-.14.14-.35.02-.35-.21V4.81c0-.15-.1-.27-.221-.27H.22c-.12 0-.22.12-.22.27v18.57c0 .15.1.27.22.27h3.137c.12 0 .22-.12.22-.27v-3.79c0-.08.03-.16.08-.21l2.826-2.796c.07-.07.16-.08.241-.03l7.546 5.551a8.9 8.9 0 0 0 4.018 1.493c.12.01.23-.11.23-.27V19.76c0-.14-.08-.25-.19-.26a5.8 5.8 0 0 1-2.355-.942l-6.533-4.73c-.14-.09-.15-.32-.03-.441"/>',
			nvidia: '<path d="M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z"/>',
			perplexity: '<path d="M22.3977 7.0896h-2.3106V.0676l-7.5094 6.3542V.1577h-1.1554v6.1966L4.4904 0v7.0896H1.6023v10.3976h2.8882V24l6.932-6.3591v6.2005h1.1554v-6.0469l6.9318 6.1807v-6.4879h2.8882V7.0896zm-3.4657-4.531v4.531h-5.355l5.355-4.531zm-13.2862.0676 4.8691 4.4634H5.6458V2.6262zM2.7576 16.332V8.245h7.8476l-6.1149 6.1147v1.9723H2.7576zm2.8882 5.0404v-3.8852h.0001v-2.6488l5.7763-5.7764v7.0111l-5.7764 5.2993zm12.7086.0248-5.7766-5.1509V9.0618l5.7766 5.7766v6.5588zm2.8882-5.0652h-1.733v-1.9723L13.3948 8.245h7.8478v8.087z"/>',
			minimax: '<path d="M11.43 3.92a.86.86 0 1 0-1.718 0v14.236a1.999 1.999 0 0 1-3.997 0V9.022a.86.86 0 1 0-1.718 0v3.87a1.999 1.999 0 0 1-3.997 0V11.49a.57.57 0 0 1 1.139 0v1.404a.86.86 0 0 0 1.719 0V9.022a1.999 1.999 0 0 1 3.997 0v9.134a.86.86 0 0 0 1.719 0V3.92a1.998 1.998 0 1 1 3.996 0v11.788a.57.57 0 1 1-1.139 0zm10.572 3.105a2 2 0 0 0-1.999 1.997v7.63a.86.86 0 0 1-1.718 0V3.923a1.999 1.999 0 0 0-3.997 0v16.16a.86.86 0 0 1-1.719 0V18.08a.57.57 0 1 0-1.138 0v2a1.998 1.998 0 0 0 3.996 0V3.92a.86.86 0 0 1 1.719 0v12.73a1.999 1.999 0 0 0 3.996 0V9.023a.86.86 0 1 1 1.72 0v6.686a.57.57 0 0 0 1.138 0V9.022a2 2 0 0 0-1.998-1.997"/>',
			qwen: '<path d="M23.919 14.545 20.817 9.17l1.47-2.544a.56.56 0 0 0 0-.566l-1.633-2.83a.57.57 0 0 0-.49-.283h-6.207L12.487.402a.57.57 0 0 0-.49-.284H8.732a.56.56 0 0 0-.49.284L5.139 5.775h-2.94a.56.56 0 0 0-.49.284L.077 8.887a.56.56 0 0 0 0 .567L3.18 14.83l-1.47 2.545a.56.56 0 0 0 0 .566l1.634 2.83a.57.57 0 0 0 .49.283h6.205l1.47 2.545a.57.57 0 0 0 .49.284h3.266a.57.57 0 0 0 .49-.284l3.104-5.375h2.94a.57.57 0 0 0 .49-.283l1.634-2.828a.55.55 0 0 0-.004-.568M8.733.686l1.634 2.828-1.634 2.828H21.8L20.164 9.17H7.425L5.63 6.06Zm1.306 19.801-6.205-.002 1.634-2.83h3.265L2.201 6.344h3.267q3.182 5.517 6.367 11.032zm10.124-5.66L18.53 12l-6.532 11.315-1.634-2.83c2.129-3.673 4.25-7.351 6.373-11.028h3.592l3.102 5.374z"/>',
			glm: '<path style="fill:none;stroke:currentColor;stroke-width:1.8" stroke-linejoin="miter" d="M5.2 4 L21.2 4 L20.4 8 L10.8 16 L18.8 16 L18.0 20 L2.0 20 L2.8 16 L12.4 8 L4.4 8 Z"/>',
		},
	},
	css: "" // 主题可注入的自定义 CSS: 定义/覆盖任意图标的动画、动效、过渡(如 @keyframes、.file-ic、.pulse 等)
};
// 扩展默认图标集，使 HTML 静态按钮与 JS 动态按钮共享同一套可替换图标源
DEFAULT_THEME.id = "deep-blue";
DEFAULT_THEME.name = "深蓝（默认）";
DEFAULT_THEME.swatch = "#5c85ff";
DEFAULT_THEME.tokens = {
	dark: {
		"--accent": "#5c85ff",
		"--accent-strong": "#3b66f5",
		"--pi-spark": "#38bdf8",
		"--accent-bg": "#152242",
		"--accent-ink": "#ffffff",
		"--accent-soft": "rgba(92, 133, 255, 0.15)"
	},
	light: {
		"--accent": "#1e40af",
		"--accent-strong": "#1d4ed8",
		"--pi-spark": "#0284c7",
		"--accent-bg": "#e8eefc",
		"--accent-ink": "#ffffff",
		"--accent-soft": "rgba(30, 64, 175, 0.10)"
	}
};
DEFAULT_THEME.animations = {};
DEFAULT_THEME.icons.ui = {
	arrowLeft: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
	arrowDown: '<path d="M12 5v14"/><path d="m18 13-6 6-6-6"/>',
	moreV: '<circle cx="12" cy="5.2" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="18.8" r="1.7" fill="currentColor" stroke="none"/>',
	// 过程块图标: 层叠面(表示一条用户消息下逐层堆叠的过程节点)
	process: '<path d="M12 4.2 3.6 8.6 12 13l8.4-4.4L12 4.2Z"/><path d="m3.6 12.6 8.4 4.4 8.4-4.4"/><path d="m3.6 16.6 8.4 4.4 8.4-4.4"/>',
	attach: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
	image: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.7"/><path d="m5 17.5 4.5-4.5 3.5 3.5 2.5-2.5 3.5 3.5"/>',
	doc: '<path d="M14 4.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M14 4.5V9h4.5"/><path d="M9 13h6M9 16.5h4"/>',
	planOff: PLAN_ICON_OFF,
	planOn: PLAN_ICON_ON,
	plus: '<path d="M12 5.5v13M5.5 12h13"/>',
	x: '<path d="M6 6l12 12M18 6 6 18"/>',
	sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4-1.4 1.4"/>',
	moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>',
	// 工具行右侧执行情况标记: ok/error 给内层图形, running 给整段标记(默认 .pulse 呼吸点)
	toolOk: '<path d="m5 13 4 4L19 7"/>',
	toolError: '<path d="M6 6l12 12M18 6 6 18"/>',
	toolRunning: '<span class="pulse"></span>'
};

// 主题制作包的入口有独立槽位，不影响会话菜单里的通用加号。
DEFAULT_THEME.icons.ui.themeAdd = DEFAULT_THEME.icons.ui.plus;
DEFAULT_THEME.icons.ui.themeEdit = '<path d="m5 16 10.5-10.5a2.1 2.1 0 0 1 3 3L8 19l-4 1zM13.7 7.3l3 3"/>';
DEFAULT_THEME.icons.ui.themeDelete = '<path d="M4 7h16"/><path d="M9.5 7V4.6h5V7"/><path d="M6.6 7 7.6 20h8.8L17.4 7"/><path d="M10.4 10.6v5.8M13.6 10.6v5.8"/>';

DEFAULT_THEME.icons.thinking = '<path d="M10 2 Q11.5 8.5 18 10 Q11.5 11.5 10 18 Q8.5 11.5 2 10 Q8.5 8.5 10 2 Z" fill="currentColor" stroke="none"/>';

const THEME_PLUGIN_SCHEMA = {
	version: "2.1",
	tokens: {
		accent: ["--accent", "--accent-strong", "--pi-spark", "--accent-bg", "--accent-ink", "--accent-soft", "--caret"],
		surface: ["--surface-0", "--surface-1", "--surface-2", "--surface-3", "--border", "--border-hover", "--text", "--muted", "--user-bg", "--code-bg"],
		semantic: ["--green", "--red", "--yellow", "--green-bg", "--red-bg", "--yellow-bg", "--red-ink", "--green-soft", "--yellow-soft"],
		common: ["--radius-sm", "--radius", "--radius-md", "--radius-lg", "--radius-pill"]
	},
	iconGroups: ["pi", "thinking", "bang", "refresh", "compact", "steer", "queue", "send", "stop", "terminal", "perm", "permModes", "model", "effort", "ui", "tool", "file", "models"],
	uiIconSlots: Object.keys(DEFAULT_THEME.icons.ui),
	animationSlots: [
		"fabIdle", "fabWaiting", "fabThinking", "fabGenerating", "fabTool",
		"toolIconRunning", "toolIconDone", "toolPulse",
		"thinkingIcon", "thinkingLabel", "thinkingToggle",
		"effortTransition", "permTransition", "compactBusy", "sendReady", "fabClick"
	],
	piMotion: {
		damp: "number (状态切换阻尼系数，默认 12；越大切换越凌厉，越小越柔和)",
		states: ["space", "thinking", "tool", "loading"],
		onClick: "(cur, state) => partialImpulse (点击 π 时的物理冲击态)"
	},
	// 思考强度小部件可选形态（与前端 v2 引擎的 presets 一致）
	thinkSelectorPresets: ["slider", "chip", "vernier", "bars", "arc", "hex"]
};

// ---------------------------------------------------------------------------
// Theme Plugin Engine (运行时主题插件引擎)
// 插件规范：{ id, name, swatch?, tokens?: { dark?, light? }, icons?: {...}, animations?: {...}, css?: string }
// ---------------------------------------------------------------------------
// 内置主题插件: 深蓝底座留在 app.js(引擎回退底座); 其余内置主题按「一主题一文件」
// 外置到 themes/*.js —— 它们在 app.js 之前加载, 经 PI_THEME_PLUGINS_QUEUE 入队,
// 下面一行统一出队注册, 划走隐藏(pi-theme-hidden)与会话内找回(RETIRED_THEMES)语义不变。
const BUILTIN_THEME_PLUGINS = [DEFAULT_THEME, ...(window.PI_THEME_PLUGINS_QUEUE || [])];

const THEME_REGISTRY = new Map();
let themeStateReady = false;
let THEME = deepMerge(DEFAULT_THEME, {});
const TOOL_ICON = {};

function resolveIconPath(iconsObj, path) {
	if (!iconsObj || !path) return null;
	const parts = String(path).split(".");
	let cur = iconsObj;
	for (const p of parts) {
		if (cur && typeof cur === "object" && p in cur) cur = cur[p];
		else return null;
	}
	return typeof cur === "string" ? cur : null;
}

function thinkingIconSvg() {
	const inner = (THEME.icons && THEME.icons.thinking) || DEFAULT_THEME.icons.thinking;
	return `<svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">${inner}</svg>`;
}
function rebuildToolIcons() {
	const t = THEME.icons.tool || {};
	for (const k of ["bash", "read", "write", "edit", "grep", "find", "ls", "default"]) {
		TOOL_ICON[k] = I(t[k] || DEFAULT_THEME.icons.tool[k], 16);
	}
}

function applyThemeTokens() {
	const root = document.documentElement;
	const mode = currentTheme() === "light" ? "light" : "dark";
	const defaults = (DEFAULT_THEME.tokens && DEFAULT_THEME.tokens[mode]) || {};
	const commonOverrides = (THEME.tokens && THEME.tokens.common) || {};
	const modeOverrides = (THEME.tokens && THEME.tokens[mode]) || {};
	// 清理旧插件可能写入的自定义变量，再写入通用形态令牌 + 当前模式的双态色板
	const prevKeys = root.dataset.themeTokenKeys ? root.dataset.themeTokenKeys.split(",") : [];
	for (const k of prevKeys) { if (k) root.style.removeProperty(k); }
	const merged = Object.assign({}, defaults, commonOverrides, modeOverrides);
	const appliedKeys = Object.keys(merged);
	for (const k of appliedKeys) root.style.setProperty(k, merged[k]);
	root.dataset.themeTokenKeys = appliedKeys.join(",");
	root.dataset.themePlugin = THEME.id || "deep-blue";
}

function applyThemeCss() {
	document.documentElement.classList.toggle("theme-default-tool-motion", !THEME.animations?.toolIconRunning);
	let st = document.getElementById("pi-theme-css");
	const parts = [];
	if (THEME.animations && typeof THEME.animations === "object") {
		for (const v of Object.values(THEME.animations)) {
			if (typeof v === "string" && v.trim()) parts.push(v.trim());
		}
	}
	if (THEME.css && typeof THEME.css === "string" && THEME.css.trim()) {
		parts.push(THEME.css.trim());
	}
	const combined = parts.join("\n");
	if (combined) {
		if (!st) {
			st = document.createElement("style");
			st.id = "pi-theme-css";
			(document.head || document.documentElement).appendChild(st);
		}
		st.textContent = combined;
	} else if (st) {
		st.textContent = "";
	}
}

// 应用主题素材: π 形状 + 所有 data-icon 声明式图标 + 输入区按钮图标
function piIconInner(icon) {
	const raw = String(icon || DEFAULT_THEME.icons.pi).trim();
	return raw.startsWith("<") ? raw : `<path d="${esc(raw)}" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>`;
}
function applyThemeIcons() {
	rebuildToolIcons();
	const fab = $("#chat-fab");
	const piG = fab && fab.querySelector("svg g");
	if (piG) piG.innerHTML = piIconInner(THEME.icons.pi);
	const setInner = (sel, inner) => { const el = $(sel); if (el && inner) el.innerHTML = inner; };
	setInner("#btn-bang svg.ic-m0", THEME.icons.bang.m0);
	setInner("#btn-bang svg.ic-m1", THEME.icons.bang.m1);
	setInner("#btn-bang svg.ic-m2", THEME.icons.bang.m2);
	setInner("#btn-refresh svg", THEME.icons.refresh);
	setInner("#btn-compact svg", THEME.icons.compact);
	setInner("#btn-steer svg", THEME.icons.steer);
	setInner("#btn-queue svg", THEME.icons.queue);
	setInner("#btn-terminals svg", THEME.icons.terminal);
	if (themeStateReady && typeof syncPermIcon === "function") syncPermIcon(true);
	setInner("#btn-model svg", THEME.icons.model);
	for (const el of document.querySelectorAll("[data-icon]")) {
		const inner = resolveIconPath(THEME.icons, el.dataset.icon);
		const svg = el.querySelector("svg");
		if (svg && inner) svg.innerHTML = inner;
	}
	// 原地热替换消息流中已渲染的思考图标与工具图标
	const thinkInner = (THEME.icons && THEME.icons.thinking) || DEFAULT_THEME.icons.thinking;
	for (const svg of document.querySelectorAll("details.thinking summary svg.tri")) {
		svg.innerHTML = thinkInner;
	}
	for (const el of document.querySelectorAll("[data-tool-status]")) el.innerHTML = toolStatusInner(el.dataset.toolStatus);
	for (const wrap of document.querySelectorAll("[data-tool-icon]")) {
		const tn = wrap.dataset.toolIcon;
		wrap.innerHTML = TOOL_ICON[tn] || TOOL_ICON.default;
	}
	syncThemeBtns();
	if (themeStateReady) {
		if (typeof setPlanUI === "function") setPlanUI(state.planActive);
		if (typeof syncSendButton === "function") syncSendButton();
		if (typeof syncEffort === "function") syncEffort(true);
		// 排队 dock 的徽标图标也走主题槽位: 换主题时就地重绘
		if (typeof queueBanner === "function" && state.queue) queueBanner(state.queue.steering, state.queue.followUp);
	}
}

function themeExportSnapshot(plugin) {
	const { id, name, swatch, tokens, icons, animations, css, piMotion } = plugin;
	// Only export documented theme fields, not arbitrary metadata on third-party plugins.
	return JSON.parse(JSON.stringify({ id, name, swatch, tokens, icons, animations, css, piMotion },
		(_key, value) => typeof value === "function" ? { source: Function.prototype.toString.call(value) } : value));
}
let themePackPending = false;
async function downloadThemePack(plugin, button) {
	if (themePackPending) return;
	themePackPending = true;
	button.disabled = true;
	try {
		const response = await api("/api/theme-pack", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify(plugin ? { mode: "edit", theme: themeExportSnapshot(plugin) } : { mode: "new" })
		});
		if (response.status === 404) throw new Error("服务器未启用主题制作包，请更新后端后重试");
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || "生成主题制作包失败");
		// HTTP attachment rather than a blob URL: Android DownloadManager must be able to GET it.
		const query = new URLSearchParams({ ticket: result.ticket, path: result.name, token: state.token || "" });
		const link = document.createElement("a");
		link.href = "/api/theme-pack?" + query;
		link.download = result.name;
		document.body.appendChild(link);
		link.click();
		link.remove();
	} catch (e) {
		toast(e.message || "无法下载主题制作包", "error");
	} finally {
		themePackPending = false;
		button.disabled = false;
	}
}
// 主题卡片划出轨道的几何常量与退役快照: 必须声明在 renderThemePluginMenu()/bindThemeSwipe() 之前 ——
// 这两个函数会被 bootThemePlugin() 在脚本求值阶段调用, 常量放后面就是 TDZ 崩溃面。
const THEME_SWIPE_REVEAL = 96; // 编辑 + 删除两个按钮的轨道宽度, 与 styles.css .theme-actions 一致
const THEME_SWIPE_REVEAL_SOLO = 46; // 只有编辑按钮(默认主题不给删除)
const RETIRED_THEMES = new Map(); // 被划走删除的主题: 本次会话内还能一键找回

// 划出操作: 只有「右划」(手指向右拖)会揭示「编辑 + 删除」轨道;
// 「左划」从不揭示 —— 轨道已开时它负责收回, 未开时只是阻尼回弹, 松手弹回原状。
const themeReveal = (row) => Number(row.dataset.reveal) || THEME_SWIPE_REVEAL;
const THEME_SWIPE_BACK_MAX = 18; // 空轨道时左划的最大让位距离, 只做手感阻尼
const clampThemeSwipe = (v, reveal) => {
	if (v < 0) return Math.max(v * 0.18, -THEME_SWIPE_BACK_MAX);
	const a = v <= reveal ? v : reveal + (v - reveal) * 0.25;
	return Math.min(a, reveal * 1.4);
};
function resetThemeDelete(del) {
	if (!del) return;
	del.classList.remove("confirm");
	const label = del.querySelector(".td-label");
	if (label) label.textContent = "删除";
	clearTimeout(del._confirm);
}
function openThemeSwipe(row) {
	const rail = row.querySelector(".theme-actions");
	if (!rail) return;
	rail.dataset.side = "left";
	rail.style.opacity = "1";
	rail.removeAttribute("aria-hidden");
	for (const b of rail.querySelectorAll("button")) b.tabIndex = 0;
	row.classList.add("open");
	row.querySelector(".theme-face").style.transform = `translateX(${themeReveal(row)}px)`;
}
function closeThemeSwipe(row) {
	const rail = row.querySelector(".theme-actions");
	if (rail) {
		resetThemeDelete(rail.querySelector(".theme-delete"));
		rail.style.opacity = "0";
		rail.setAttribute("aria-hidden", "true");
		for (const b of rail.querySelectorAll("button")) b.tabIndex = -1;
	}
	row.classList.remove("open");
	row.querySelector(".theme-face").style.transform = "";
}
function bindThemeSwipe(row, face, rail) {
	let sx = 0, sy = 0, dx = 0, base = 0, axis = null, pid = null, moved = false, draggedAt = 0;
	const reveal = themeReveal(row);
	const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
	face.addEventListener("pointerdown", (e) => {
		if (e.pointerType === "mouse" && e.button !== 0) return;
		sx = e.clientX; sy = e.clientY; dx = 0; axis = null; pid = e.pointerId; moved = false;
		base = row.classList.contains("open") ? reveal : 0; // 已划开时, 左划从当前位置往回收
		// 注意: 这里**不能** setPointerCapture。捕获会把随后的 click 重定向到卡片外壳,
		// 卡片按钮自己的 onclick(切换主题)就永远不触发 —— 桌面鼠标点击"点了没反应"正是这个原因。
		// 捕获推迟到判定为横向滑动之后(见 pointermove)。
	});
	face.addEventListener("pointermove", (e) => {
		if (pid === null || e.pointerId !== pid) return;
		const ddx = e.clientX - sx, ddy = e.clientY - sy;
		if (!axis) {
			if (Math.abs(ddx) < 10) return;
			axis = Math.abs(ddx) > Math.abs(ddy) ? "x" : "y"; // 纵向手势让给面板滚动
			if (axis === "x") {
				row.classList.add("swiping");
				// 确认是横向滑动才抓指针: 轨道露出后卡片可视区很窄, 不抓的话后续 move 会丢
				try { face.setPointerCapture(e.pointerId); } catch { /* 指针已释放 */ }
			}
		}
		if (axis !== "x") return;
		e.preventDefault();
		dx = clampThemeSwipe(base + ddx, reveal);
		moved = true;
		face.style.transform = `translateX(${dx}px)`;
		rail.dataset.side = "left";
		rail.style.opacity = String(Math.min(1, dx / reveal));
	});
	const end = (e) => {
		if (pid === null || (e && e.pointerId !== pid)) return;
		if (axis === "x") {
			row.classList.remove("swiping");
			if (dx >= reveal * 0.45) openThemeSwipe(row);
			else closeThemeSwipe(row);
		}
		if (moved) face.addEventListener("click", swallow, { once: true, capture: true }); // 拖动后不触发点按
		if (moved) draggedAt = Date.now(); // 紧随其后的 click 是拖动副产物, 不能当成点按
		axis = null; pid = null; dx = 0; moved = false;
	};
	face.addEventListener("pointerup", end);
	face.addEventListener("pointercancel", end);
	// 已划开时点卡片任意处先收回, 不切换主题
	face.addEventListener("click", (e) => {
		if (Date.now() - draggedAt < 300) return;
		if (!row.classList.contains("open")) return;
		swallow(e);
		closeThemeSwipe(row);
	}, true);
	// 键盘等价路径: Delete/Backspace 划出, Esc 收回
	row.addEventListener("keydown", (e) => {
		if (e.key === "Delete" || e.key === "Backspace") {
			e.preventDefault();
			openThemeSwipe(row);
			(rail.querySelector(".theme-delete") || rail.querySelector(".theme-edit"))?.focus({ preventScroll: true });
		} else if (e.key === "Escape" && row.classList.contains("open")) closeThemeSwipe(row);
	});
}
function renderThemePluginMenu() {
	const box = $("#menu-themes");
	if (!box) return;
	box.replaceChildren();
	const mode = currentTheme() === "light" ? "light" : "dark";
	for (const plugin of THEME_REGISTRY.values()) {
		const active = plugin.id === THEME.id;
		const deletable = plugin.id !== DEFAULT_THEME.id; // 默认深蓝是回退底座, 不给删除
		const row = document.createElement("div");
		row.className = "theme-tile" + (active ? " active" : "");
		row.dataset.reveal = String(deletable ? THEME_SWIPE_REVEAL : THEME_SWIPE_REVEAL_SOLO);
		const face = document.createElement("div");
		face.className = "theme-face";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "theme-choice";
		btn.setAttribute("aria-pressed", String(active));
		const mark = document.createElement("span");
		mark.className = "theme-choice-mark";
		mark.style.color = plugin.tokens?.[mode]?.["--accent"] || plugin.tokens?.common?.["--accent"] || DEFAULT_THEME.tokens[mode]["--accent"];
		mark.innerHTML = `<svg viewBox="0 0 48 48" width="24" height="24" fill="none" aria-hidden="true" focusable="false">${piIconInner(plugin.icons?.pi)}</svg>`;
		const name = document.createElement("span");
		name.className = "theme-choice-name";
		name.textContent = plugin.name || plugin.id;
		btn.title = name.textContent;
		btn.append(mark, name);
		btn.onclick = () => {
			window.PiThemeEngine.use(plugin.id);
			box.querySelector('.theme-choice[aria-pressed="true"]')?.focus({ preventScroll: true });
		};
		face.append(btn);
		row.append(face);
		const rail = document.createElement("div");
		rail.className = "theme-actions";
		rail.dataset.side = "right";
		rail.setAttribute("aria-hidden", "true");
		rail.style.opacity = "0";
		const edit = document.createElement("button");
		edit.type = "button";
		edit.className = "theme-edit";
		edit.title = `编辑${name.textContent} · 下载制作包`;
		edit.setAttribute("aria-label", edit.title);
		edit.innerHTML = `<span class="ta-ic">${I(THEME.icons.ui.themeEdit, 17)}</span><span class="ta-label">编辑</span>`;
		edit.tabIndex = -1;
		edit.onclick = () => { downloadThemePack(plugin, edit); closeThemeSwipe(row); };
		rail.append(edit);
		if (deletable) {
			const del = document.createElement("button");
			del.type = "button";
			del.className = "theme-delete";
			del.innerHTML = `<span class="ta-ic">${I(THEME.icons.ui.themeDelete, 17)}</span><span class="td-label">删除</span>`;
			del.tabIndex = -1;
			rail.append(del);
			del.addEventListener("click", (e) => {
				e.stopPropagation();
				const label = del.querySelector(".td-label");
				if (!del.classList.contains("confirm")) {
					del.classList.add("confirm");
					label.textContent = "确定？";
					del.title = `再次点击删除「${name.textContent}」`;
					clearTimeout(del._confirm);
					del._confirm = setTimeout(() => { resetThemeDelete(del); closeThemeSwipe(row); }, 4000);
					return;
				}
				resetThemeDelete(del);
				const nm = name.textContent;
				retireTheme(plugin);
				toast(`已删除主题「${nm}」`);
			});
		}
		row.append(rail);
		bindThemeSwipe(row, face, rail);
		box.append(row);
	}
	if (RETIRED_THEMES.size) {
		const back = document.createElement("button");
		back.type = "button";
		back.className = "theme-choice theme-restore";
		back.innerHTML = I(THEME.icons.ui.arrowLeft, 18) + "<span>恢复已删除的主题</span>";
		back.onclick = () => restoreThemes();
		box.append(back);
	}
	const add = document.createElement("button");
	add.type = "button";
	add.className = "theme-choice theme-add";
	add.title = "新建主题 · 下载制作包";
	add.innerHTML = I(THEME.icons.ui.themeAdd, 20) + "<span>新建主题</span>";
	add.onclick = () => downloadThemePack(null, add);
	box.append(add);
}
function validateThemePlugin(plugin) {
	const errors = [];
	const warnings = [];
	if (!plugin || typeof plugin !== "object") {
		return { valid: false, errors: ["插件必须是一个对象"], warnings };
	}
	if (!plugin.id || typeof plugin.id !== "string") warnings.push("缺少字符串字段 id，将自动分配临时 ID");
	if (!plugin.name || typeof plugin.name !== "string") warnings.push("缺少显示名称 name");
	if (plugin.tokens) {
		const allowedTokens = new Set([
			...THEME_PLUGIN_SCHEMA.tokens.accent,
			...THEME_PLUGIN_SCHEMA.tokens.surface,
			...THEME_PLUGIN_SCHEMA.tokens.semantic,
			...THEME_PLUGIN_SCHEMA.tokens.common
		]);
		for (const mode of ["common", "dark", "light"]) {
			const map = plugin.tokens[mode];
			if (!map) continue;
			for (const k of Object.keys(map)) {
				if (!k.startsWith("--")) errors.push(`tokens.${mode} 键名必须以 -- 开头: ${k}`);
				else if (!allowedTokens.has(k)) warnings.push(`tokens.${mode} 包含未在标准清单内的变量: ${k}`);
			}
		}
	}
	if (plugin.animations && typeof plugin.animations === "object") {
		const allowedSlots = new Set(THEME_PLUGIN_SCHEMA.animationSlots);
		for (const slot of Object.keys(plugin.animations)) {
			if (!allowedSlots.has(slot)) warnings.push(`animations 包含非标准动效槽位: ${slot}`);
		}
	}
	if (plugin.widgets !== undefined) {
		if (!plugin.widgets || typeof plugin.widgets !== "object") {
			errors.push("widgets 必须是一个对象");
		} else if (plugin.widgets.thinkSelector !== undefined) {
			const ts = plugin.widgets.thinkSelector;
			if (typeof ts === "string") {
				if (!THEME_PLUGIN_SCHEMA.thinkSelectorPresets.includes(ts)) {
					errors.push(`未知内置 thinkSelector 预设 "${ts}"，可选值: ${THEME_PLUGIN_SCHEMA.thinkSelectorPresets.join(", ")}`);
				}
			} else if (ts && typeof ts === "object") {
				if (ts.type !== "custom" || typeof ts.render !== "function") {
					errors.push("自定义 widgets.thinkSelector 必须为 { type: 'custom', render(ctx) { ... } }");
				}
			} else {
				errors.push("widgets.thinkSelector 必须是预设名称字符串或自定义渲染器对象");
			}
		}
	}
	return { valid: errors.length === 0, errors, warnings };
}

window.PiThemeEngine = {
	schemaVersion: THEME_PLUGIN_SCHEMA.version,
	getSchema() {
		return deepMerge(THEME_PLUGIN_SCHEMA, {});
	},
	validate(plugin) {
		return validateThemePlugin(plugin);
	},
	register(plugin) {
		const check = validateThemePlugin(plugin);
		if (!check.valid) {
			console.warn("[PiThemeEngine] 插件校验失败:", check.errors);
			return false;
		}
		const id = plugin.id || ("custom-" + THEME_REGISTRY.size);
		const entry = Object.assign({ id, name: id }, plugin);
		// 用户划走删除过的主题: 脚本再次加载也不复活, 但保留快照供恢复
		if (hiddenThemeIds().has(id)) {
			RETIRED_THEMES.set(id, entry);
			renderThemePluginMenu(); // 让"恢复已删除的主题"入口在脚本主题被跳过时也出现
			return false;
		}
		THEME_REGISTRY.set(id, entry);
		// Script plugins load after the engine; restore a saved selection when it becomes available.
		if (id === savedThemePluginId() && !window.PI_THEME) this.use(id, false);
		else renderThemePluginMenu();
		return true;
	},
	unregister(id) {
		if (!id || id === DEFAULT_THEME.id) return false;
		const ok = THEME_REGISTRY.delete(id);
		if (ok && THEME.id === id) this.use(DEFAULT_THEME.id, true);
		else if (ok) renderThemePluginMenu();
		return ok;
	},
	list() {
		return Array.from(THEME_REGISTRY.values()).map(p => ({ id: p.id, name: p.name, swatch: p.swatch }));
	},
	getActive() {
		return THEME;
	},
	use(id, save = true) {
		const plugin = THEME_REGISTRY.get(id) || DEFAULT_THEME;
		THEME = deepMerge(DEFAULT_THEME, plugin);
		applyThemeTokens();
		applyThemeIcons();
		applyThemeCss();
		renderThemePluginMenu();
		if (save) {
			try { localStorage.setItem("pi-theme-plugin", THEME.id); } catch { /* ignore */ }
		}
		return THEME;
	},
	syncMode() {
		applyThemeTokens();
		renderThemePluginMenu();
	}
};

for (const p of BUILTIN_THEME_PLUGINS) {
	if (hiddenThemeIds().has(p.id)) RETIRED_THEMES.set(p.id, p);
	else THEME_REGISTRY.set(p.id, p);
}
if (window.PI_THEME && typeof window.PI_THEME === "object") {
	const customId = window.PI_THEME.id || "custom";
	THEME_REGISTRY.set(customId, Object.assign({ id: customId, name: window.PI_THEME.name || "自定义主题" }, window.PI_THEME));
}
function hiddenThemeIds() {
	try { return new Set(JSON.parse(localStorage.getItem("pi-theme-hidden") || "[]")); } catch { return new Set(); }
}
function saveHiddenThemeIds(ids) {
	try { localStorage.setItem("pi-theme-hidden", JSON.stringify([...ids])); } catch { /* 隐私模式: 只在本次会话生效 */ }
}
function retireTheme(plugin) {
	const ids = hiddenThemeIds();
	ids.add(plugin.id);
	saveHiddenThemeIds(ids);
	RETIRED_THEMES.set(plugin.id, plugin);
	window.PiThemeEngine.unregister(plugin.id);
}
function restoreThemes() {
	for (const [id, plugin] of RETIRED_THEMES) THEME_REGISTRY.set(id, plugin);
	RETIRED_THEMES.clear();
	saveHiddenThemeIds([]);
	if (!THEME_REGISTRY.has(THEME.id)) window.PiThemeEngine.use(DEFAULT_THEME.id, true);
	renderThemePluginMenu();
	toast("已恢复被删除的主题");
}
function savedThemePluginId() {
	try { return localStorage.getItem("pi-theme-plugin"); } catch { return null; }
}
(function bootThemePlugin() {
	const savedPlugin = savedThemePluginId();
	const initialId = (window.PI_THEME && (window.PI_THEME.id || "custom")) || (savedPlugin && THEME_REGISTRY.has(savedPlugin) ? savedPlugin : DEFAULT_THEME.id);
	window.PiThemeEngine.use(initialId, false);
})();

// 工具执行状态标记(✓ / ✗ / 运行点)归入主题槽位: icons.ui.toolOk / toolError / toolRunning。
// toolOk、toolError 提供 SVG 内层图形(app.js 包成 15px 描边图标);
// toolRunning 提供整段标记(默认是 .pulse 呼吸点, 也可换成 <svg>…</svg> 扫描线/沙漏等)。
function toolStatusInner(st) {
	const ui = (THEME.icons && THEME.icons.ui) || {};
	const d = DEFAULT_THEME.icons.ui;
	if (st === "ok") return I(ui.toolOk ?? d.toolOk, 15);
	if (st === "error") return I(ui.toolError ?? d.toolError, 15);
	const run = String(ui.toolRunning ?? d.toolRunning).trim();
	return run.startsWith("<") ? run : I(run, 15);
}
// 状态标记统一入口: 带 data-tool-status, 切主题时由 applyThemeIcons() 原地热替换
function paintToolStatus(el, st) {
	el.className = "status " + st;
	el.dataset.toolStatus = st;
	el.innerHTML = toolStatusInner(st);
}
function setToolStatus(item, st) {
	paintToolStatus(item.statusEl, st);
	item.statusEl.setAttribute("aria-label", st === "run" ? "执行中" : st === "ok" ? "成功" : "失败");
}

const TOOL_CYCLE_MS = 480; // 与 styles.css --dur-tool-cycle 同步
const TOOL_CYCLE_MAX_MS = 1600; // 等"至少一轮"的上限: 再长的主题动效也不该拖住完成标记
const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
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
	activeTools: new Set(),
	toolItems: new Map(), // toolCallId -> {el, bodyEl, statusEl, done, isError}
	currentTurn: null,      // 活动回合: 跨工具循环存活, 过程框+正文合并挂载
	reopen: null,           // 刚收尾的回合(可被同一用户消息的后续内容续接)
	assistantParts: new Map(), // "text:<全局块索引>" -> element
	stick: true,
	bangMode: 0,        // 0=普通 1=!（喂模型） 2=!!（只记日志）
	bashRunning: false,
	bashItem: null,
	pendingFiles: [],    // 待发送的附件: [{name, data(base64), mime, isImage, preview?}]
	contextUsage: null,
	queue: { steering: [], followUp: [] },
	suppressUserEcho: false, // 乐观添加的用户气泡待去重: 置真后, 下一次 message_start(user) 回显跳过
	suppressUserEchoText: null, // 待去重那条消息的文本指纹(排队消息投递不匹配, 必须照常渲染)
	planActive: false,      // 计划模式(只读): 头部徽标显示。由 plan-state 消息驱动。
	permissionMode: "ask",  // 工具权限模式 strict/ask/allow: 由 permission-mode 消息驱动。
	terminals: [],         // 当前会话的持久终端列表: 由 terminals 消息驱动, 工具排终端按钮角标/菜单的数据源。
	termBuffers: new Map(), // terminalId -> 已渲染行(实时流增量)
	activeTermId: null,     // 弹层详情页当前终端
	termAutoScroll: true,   // 详情页是否跟随最新输出
	termUnread: 0,          // 未跟随时累计的新行数
	browsePath: null,
	sessionsCwd: null,    // cwd of the session list screen (null = global)
	remoteHistory: null,
	cachedVersion: null,  // 当前会话缓存的历史指纹(hello 回传的 historyVersion),
	                   // 用于判定缓存是否新鲜、免重渲 + 免全量传输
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
// 服务端给非图片上传文件加的附注: "\n📎 用户上传了文件 uploads/NAME,请读取处理。"
// 解析成文件名列表, 并把附注从正文里拿掉 —— 用户气泡里应显示附件芯片, 不是一行文字。
// 回放/恢复时 content 里烘焙了这条附注, 靠它重建附件; 实时发送则直接传 files 参数。
function splitUploadNotes(text) {
	const s = String(text || "");
	const files = [];
	const re = /📎?\s*用户上传了文件\s+uploads\/(.+?),\s*请读取处理。/g;
	let m;
	while ((m = re.exec(s))) files.push(m[1]);
	const clean = s.replace(/[\r\n]*📎?\s*用户上传了文件\s+uploads\/.+?,\s*请读取处理。/g, "").trim();
	return { files, text: clean };
}
function toolResultText(content) {
	return (content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
}

// ---------------------------------------------------------------------------
// markdown (compact, no deps)
// ---------------------------------------------------------------------------
// AI 发来的文件: 按扩展名选图标(左)。图标本体来自主题 THEME.icons.file(可替换), 分类逻辑内置。
// 扩展名 → 文件类型分类键(对应 THEME.icons.file 的键)。未收录的类型落到 generic。
const FILE_EXT_CAT = {
	image:   ["png","jpg","jpeg","jfif","gif","webp","bmp","svg","avif","ico","tiff","tif","heic","heif","apng","raw","psd"],
	code:    ["js","mjs","cjs","ts","tsx","jsx","vue","svelte","java","kt","kts","scala","go","rs","py","pyw","rb","php","swift","m","mm",
		"c","cc","cpp","cxx","h","hpp","cs","dart","lua","pl","pm","r","sh","bash","zsh","fish","ps1","psm1","bat","cmd","ex","exs","clj","groovy"],
	data:    ["json","jsonc","json5","jsonl","ndjson","yaml","yml","xml","toml","ini","cfg","conf","env","properties","plist","edn","proto","graphql"],
	database:["sql","db","sqlite","sqlite3","mdb","accdb","duckdb"],
	archive: ["zip","zipx","tar","gz","tgz","bz2","xz","zst","7z","rar","jar","war","iso","img"],
	audio:   ["mp3","wav","flac","alac","ogg","oga","m4a","aac","wma","opus","aiff","mid","midi"],
	video:   ["mp4","m4v","mov","mkv","webm","avi","wmv","flv","mpg","mpeg","3gp"],
	word:    ["doc","docx","docm","rtf","odt","pages","epub","mobi","azw3"],
	sheet:   ["xlsx","xls","xlsm","csv","tsv","ods","numbers"],
	slides:  ["ppt","pptx","pps","key","odp"],
	pdf:     ["pdf"],
	text:    ["txt","md","markdown","mdx","rst","adoc","org","log","tex","srt","vtt","asc"],
	font:    ["ttf","otc","otf","woff","woff2","eot"],
	exec:    ["exe","msi","msix","app","apk","bin","dmg","pkg","appimage","run","deb","rpm","so","dylib","dll","wasm"]
};
// 没有扩展名但人人皆知的文件名(小写全名匹配)
const FILE_NAME_CAT = {
	makefile: "code", dockerfile: "code", containerfile: "code", gemfile: "code", procfile: "code",
	bashrc: "code", zshrc: "code", profile: "code", vagrantfile: "code", justfile: "code",
	readme: "text", license: "text", copying: "text", changelog: "text", contributing: "text",
	notes: "text", todo: "text", agents: "text",
	".gitignore": "data", ".gitattributes": "data", ".editorconfig": "data", ".npmrc": "data", ".env": "data"
};
function fileIcon(name) {
	const base = String(name || "").split(/[?#]/).pop().split("/").pop().toLowerCase();
	const ext = fileExt(base);
	let cat = FILE_NAME_CAT[base] || "generic";
	if (cat === "generic") for (const [c, list] of Object.entries(FILE_EXT_CAT)) if (ext && list.includes(ext)) { cat = c; break; }
	const inner = (THEME.icons.file && (THEME.icons.file[cat] || THEME.icons.file.generic)) || THEME.icons.file.generic;
	return `<svg class="file-ic" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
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
// 明细渲染: 按时间顺序合并相邻同因 (1,2,1,1 → 1 / 2 / 1×2)
function fillRetryBreakdown(wrap, list = troubleErrors) {
	const bd = wrap.querySelector(".retry-breakdown");
	if (!bd) return;
	const merged = mergeAdjacent(list);
	bd.innerHTML = merged.length
		? merged.map((x, i) => `<div class="bd-row"><span class="bd-idx">${i + 1}</span><span class="bd-msg">${esc(x.msg)}</span>${x.count > 1 ? `<span class="bd-count">×${x.count}</span>` : ""}</div>`).join("")
		: '<div class="bd-row"><span class="bd-msg">(暂无错误明细)</span></div>';
}
// 回放用: 从历史里的连续 error 条目重建重试块(实时事件不落盘, 刷新后只能靠历史重建)
function ensureRetryBlock(ia, errors, label) {
	let wrap = ia.turn.querySelector(".retry-wrap");
	if (!wrap) {
		wrap = document.createElement("div");
		wrap.className = "retry-wrap";
		const summary = document.createElement("div");
		summary.className = "sys warn retry-summary open";
		summary.setAttribute("aria-expanded", "true");
		summary.innerHTML = ICON["refresh"] + "<span></span>";
		const bd = document.createElement("div");
		bd.className = "retry-breakdown";
		summary.addEventListener("click", () => {
			bd.hidden = !bd.hidden;
			summary.classList.toggle("open", !bd.hidden);
			summary.setAttribute("aria-expanded", String(!bd.hidden));
		});
		wrap.append(summary, bd);
		ia.turn.appendChild(wrap);
	}
	wrap.querySelector(".retry-summary span").textContent = label;
	fillRetryBreakdown(wrap, errors);
	return wrap;
}
// 新的错误入库后就地刷新(重试块是 auto_retry_start 时建的, 最后一次错误可能晚于它)
function refreshRetryBreakdown(ia) {
	const wrap = (ia?.turn || chatEl()).querySelector(".retry-wrap");
	if (wrap) fillRetryBreakdown(wrap);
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
function fileExt(name) {
	const base = String(name || "").split(/[?#]/).pop().split("/").pop();
	const dot = base.lastIndexOf(".");
	return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}
function isImage(name) {
	return ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"].includes(fileExt(name));
}
// 链接文字经常是中文描述(「思考吸附」「完整日志」), 类型必须按真实文件名判定
function fileNameFromPath(raw) {
	const clean = unesc(String(raw || "")).split(/[?#]/)[0].split("/").pop() || "";
	try { return decodeURIComponent(clean); } catch { return clean; }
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
		// 图标按真实文件名选(链接文字常是中文描述, 没有扩展名 → 全部落到问号)
		// 内联预览仍按链接文字判定: 保持"file: 链接 = 下载按钮"的既有手感不变
		const file = fileNameFromPath(path) || name;
		// 图片: 直接内联 <img>(走 /api/file 取图, 点击开 lightbox), 不显示图标+名称
		if (isImage(name)) {
			const src = "/api/file?path=" + encodeURIComponent(unesc(path)) + "&token=" + encodeURIComponent(state.token || "");
			return `<img class="file-img" src="${src}" alt="${name}" data-filepath="${path}" loading="lazy">`;
		}
		return `<button class="file-dl" data-filepath="${path}" aria-label="下载 ${name}">${fileIcon(file)}<span class="file-dl-name">${name}</span></button>`;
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
// ---------------------------------------------------------------------------
// session history cache — IndexedDB + LRU。近期活跃会话的历史缓存在本地:
// 打开会话时先渲染缓存(瞬开, 不等服务器往返), 再由 hello 同步(指纹一致则
// 服务端省略完整 history, 省流量)。容量上限: 会话数 + 总字节, 超限按
// LRU(最久未用)淘汰。缓存是只读镜像 —— 服务器始终是事实源, 每次 hello
// 都会校验指纹, 不一致就重渲 + 覆写缓存。
// ---------------------------------------------------------------------------
const CACHE_DB = "pi-mobile-cache";
const CACHE_STORE = "sessions";
const DRAFT_STORE = "drafts"; // 按会话隔离的输入草稿(文字+附件)
const CACHE_MAX_SESSIONS = 10;            // 最多缓存多少个会话
const CACHE_MAX_BYTES = 50 * 1024 * 1024; // 50MB 总上限
let cacheDbPromise = null;
function cacheDb() {
	if (!cacheDbPromise) cacheDbPromise = new Promise((res, rej) => {
		if (!indexedDB) return rej(new Error("no indexedDB"));
		const req = indexedDB.open(CACHE_DB, 2);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE, { keyPath: "sessionFile" });
			if (!db.objectStoreNames.contains(DRAFT_STORE)) db.createObjectStore(DRAFT_STORE, { keyPath: "sessionFile" });
		};
		req.onsuccess = () => res(req.result);
		req.onerror = () => rej(req.error);
	});
	return cacheDbPromise;
}
async function sessionCacheGet(sessionFile) {
	if (!sessionFile) return null;
	try {
		const db = await cacheDb();
		return await new Promise((res) => {
			const r = db.transaction(CACHE_STORE, "readonly").objectStore(CACHE_STORE).get(sessionFile);
			r.onsuccess = () => res(r.result || null);
			r.onerror = () => res(null);
		});
	} catch { return null; }
}
async function sessionCacheSave(sessionFile, history, version, meta) {
	if (!sessionFile) return;
	try {
		const db = await cacheDb();
		const entry = { sessionFile, history, historyVersion: version, historyPage: meta?.historyPage ? {
			sessionFile: meta.historyPage.sessionFile, before: meta.historyPage.before, total: meta.historyPage.total,
		} : null, cwd: meta?.cwd, sessionTitle: meta?.sessionTitle, lastUsed: Date.now() };
		await new Promise((res, rej) => {
			const tx = db.transaction(CACHE_STORE, "readwrite");
			tx.objectStore(CACHE_STORE).put(entry);
			tx.oncomplete = () => res();
			tx.onerror = () => rej(tx.error);
		});
		await sessionCacheEvict();
	} catch { /* 缓存写失败不阻断主流程 */ }
}
// LRU 淘汰: 读全部 → 按 lastUsed 升序(最旧在前) → 从最旧开始删, 直到
// (会话数 ≤ MAX_SESSIONS 且 总字节 ≤ MAX_BYTES)。size 用 history 序列化长度近似。
async function sessionCacheEvict() {
	try {
		const db = await cacheDb();
		const all = await new Promise((res) => {
			const r = db.transaction(CACHE_STORE, "readonly").objectStore(CACHE_STORE).getAll();
			r.onsuccess = () => res(r.result || []);
			r.onerror = () => res([]);
		});
		all.sort((a, b) => (a.lastUsed || 0) - (b.lastUsed || 0));
		const sizeOf = (e) => { try { return JSON.stringify(e.history).length; } catch { return 0; } };
		let bytes = all.reduce((s, e) => s + sizeOf(e), 0);
		const toDelete = [];
		for (const e of all) {
			if (all.length - toDelete.length <= CACHE_MAX_SESSIONS && bytes <= CACHE_MAX_BYTES) break;
			toDelete.push(e.sessionFile);
			bytes -= sizeOf(e);
		}
		if (!toDelete.length) return;
		await new Promise((res, rej) => {
			const tx = db.transaction(CACHE_STORE, "readwrite");
			const store = tx.objectStore(CACHE_STORE);
			for (const k of toDelete) store.delete(k);
			tx.oncomplete = () => res();
			tx.onerror = () => rej(tx.error);
		});
	} catch { /* 淘汰失败不阻断 */ }
}
function sameVersion(a, b) { return !!a && !!b && a.count === b.count && a.tailId === b.tailId && a.format === b.format; }
// 只刷 lastUsed(不重写 history), 保证 LRU 反映真实使用顺序 —— 频繁打开但
// 历史未变的会话不该因 lastUsed 陈旧被误淘汰。每次打开会话时调用。
async function sessionCacheTouch(sessionFile) {
	if (!sessionFile) return;
	try {
		const db = await cacheDb();
		await new Promise((res, rej) => {
			const tx = db.transaction(CACHE_STORE, "readwrite");
			const store = tx.objectStore(CACHE_STORE);
			const g = store.get(sessionFile);
			g.onsuccess = () => { if (g.result) store.put({ ...g.result, lastUsed: Date.now() }); };
			tx.oncomplete = () => res();
			tx.onerror = () => rej(tx.error);
		});
	} catch { /* touch 失败不阻断 */ }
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
	// 缓存: 先取该会话的历史(异步, 通常几毫秒), 打开后瞬开渲染。没有则 null。
	const stored = await sessionCacheGet(s.path);
	const cached = stored?.historyVersion?.format === "paged-v1" ? stored : null;
	sessionCacheTouch(s.path); // 刷新 LRU 时间戳(本次打开即"最近使用")
	try {
		const res = await api("/api/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cwd, sessionFile: s.path }) });
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		enterChat(await res.json(), cached?.history ?? null, cached?.historyVersion ?? null, cached?.historyPage ?? null);
	} catch (e) { toast("打开会话失败：" + e.message, "error"); }
}
async function startNewSession(cwd) {
	pushRecent(cwd);
	try {
		const res = await api("/api/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cwd }) });
		if (!res.ok) throw new Error((await res.json()).error || res.status);
		enterChat(await res.json());
	} catch (e) { toast("打开目录失败：" + e.message, "error"); }
}
function enterChat(opened, cachedHistory = null, cachedVersion = null, historyPage = null) {
	if (!opened.sessionFile || state.ws?.readyState !== WebSocket.OPEN) throw new Error("会话连接未就绪，请重试");
	state.remoteHistory = historyPage;
	// 瞬开: 有缓存历史就先渲染(不等 hello 往返)。hello 到达后指纹一致则
	// 不再重渲(applyHello 里判); 不一致才重渲 + 覆写缓存。
	state.cachedVersion = cachedVersion || null;
	$("#chat-messages").innerHTML = "";
	state.items = [];
	state.toolItems.clear();
	state.currentTurn = null;
	state.assistantParts.clear();
	if (cachedHistory) hReset(cachedHistory);
	show("chat");
	// HTTP open resolves the file; WS open binds this connection to exactly that file.
	state.ws.send(JSON.stringify({ type: "open", cwd: opened.cwd, sessionFile: opened.sessionFile }));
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
// ---------------------------------------------------------------------------
// 吸附头: 顶栏下常驻一条 —— 1:1 复刻当前滚过顶部的块标题(思考/压缩/工具输出),
// 没有展开块时退回"上一条用户提问"的单行缩写。点按折叠该块 / 滚回该提问。
// ---------------------------------------------------------------------------
const stickyIds = new WeakMap();
let stickySeq = 0, stickyTarget = null, stickyUser = null, stickyKey = "", stickyRaf = 0;
const stickyHead = () => $("#sticky-head");
function stickyId(el) {
	let id = stickyIds.get(el);
	if (!id) { id = "s" + (++stickySeq); stickyIds.set(el, id); }
	return id;
}
function stickyPick() {
	const el = chatEl();
	if (!el) return null;
	const areaTop = el.getBoundingClientRect().top;
	let pick = null;
	// 文档顺序: 越靠后的块越"当前", 多个同时越过顶部时取最后一个
	for (const d of el.querySelectorAll("details.thinking[open], details.compaction-card[open], details.tool-exec[open]")) {
		const sum = d.querySelector("summary");
		if (!sum) continue;
		const sr = sum.getBoundingClientRect(), dr = d.getBoundingClientRect();
		if (sr.top >= areaTop - 0.5) continue; // 标题还在视口内, 没被顶走
		if (dr.bottom <= areaTop + 8) continue; // 整块已经滚过去
		if (d.classList.contains("tool-exec") && dr.height < 200) continue; // 短输出不占吸附位
		pick = d;
	}
	return pick;
}
function stickyUserPick(pick) {
	if (pick) return null;
	const el = chatEl();
	const areaTop = el.getBoundingClientRect().top;
	let user = null;
	for (const m of el.querySelectorAll(".msg-user")) {
		if (m.getBoundingClientRect().top <= areaTop + 0.5) user = m;
	}
	return user;
}
function updateStickyHead() {
	const head = stickyHead();
	if (!head) return;
	const pick = stickyPick();
	const user = stickyUserPick(pick);
	const key = pick ? "b:" + stickyId(pick) : user ? "u:" + stickyId(user) : "";
	stickyTarget = pick;
	stickyUser = user;
	if (key === stickyKey) return;
	stickyKey = key;
	head.innerHTML = "";
	if (!key) { head.hidden = true; return; }
	if (pick) {
		// 同 class + 不设 open 的 details 壳: 只显示 summary 一行, 样式与块内完全一致
		const wrap = document.createElement("details");
		wrap.className = pick.className + " sticky-clone";
		wrap.open = true; // 让三角/图标保持"已展开"姿态, 与块内一致(克隆体没有正文, 不占高)
		const sum = pick.querySelector("summary").cloneNode(true);
		sum.setAttribute("aria-hidden", "true");
		sum.setAttribute("tabindex", "-1");
		wrap.appendChild(sum);
		head.appendChild(wrap);
	} else {
		const row = document.createElement("div");
		row.className = "sticky-user";
		const text = document.createElement("span");
		text.className = "su-text";
		text.textContent = (user.querySelector(".user-text")?.textContent || user.textContent || "").replace(/\s+/g, " ").trim() || "(图片/附件)";
		row.appendChild(text);
		head.appendChild(row);
	}
	head.hidden = false;
	setStickyOffset();
}
function setStickyOffset() {
	const head = stickyHead();
	const h = head && !head.hidden ? head.getBoundingClientRect().height : 0;
	document.documentElement.style.setProperty("--sticky-h", (h ? Math.round(h) : 0) + "px");
}
function scheduleStickyHead() {
	if (stickyRaf) return;
	stickyRaf = (window.requestAnimationFrame || ((f) => setTimeout(f, 50)))(() => {
		stickyRaf = 0;
		updateStickyHead();
	});
}
function resetStickyHead() {
	stickyKey = "";
	stickyTarget = stickyUser = null;
	const head = stickyHead();
	if (!head) return;
	head.hidden = true;
	head.innerHTML = "";
	setStickyOffset();
}
const jumpBtn = () => $("#btn-jump");
stickyHead().addEventListener("click", (e) => {
	e.preventDefault(); // 别让克隆壳自己 toggle
	if (stickyTarget && stickyTarget.isConnected) stickyTarget.open = false;
	else if (stickyUser && stickyUser.isConnected) stickyUser.scrollIntoView({ block: "start", behavior: "smooth" });
	scheduleStickyHead();
});
chatEl().addEventListener("scroll", scheduleStickyHead, { passive: true });
chatEl().addEventListener("toggle", (e) => {
	const det = e.target;
	// toggle 是异步派发的: 元素已被重建(脱离聊天流)时这条事件已无意义, 忽略以免误记账
	if (det?.classList?.contains("thinking") && det.isConnected && det.dataset.thinkKey) rememberThinking(det, det.open);
	scheduleStickyHead();
}, true);
new MutationObserver(scheduleStickyHead).observe(chatEl(), {
	childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["open", "class"],
});
window.addEventListener("resize", scheduleStickyHead);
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
	scheduleStickyHead();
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
	// 上滑预取更早消息: 不依赖 IntersectionObserver(占位块重建后可能丢失观察),
	// 直接用占位块底边距视口顶的距离判断, 在 1500px 内就加载下一批。
	// 这就是用户期望的“上滑/到顶再拉就加载历史消息”。
	hLoadOlderTop();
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

function addUserItem(text, parent, images, files) {
	// 运行中插话(转向 steering / 跟进 follow-up): 这条用户消息属于当前 run,
	// 气泡就地并入当前回合, **不许**把回合切开 —— 切开会让同一个 run 渲染成两个回合,
	// 出现「过程块 ×1 紧跟 过程块 ×6」这种看着像 bug 的相邻块。
	const ia = state.currentTurn;
	if (ia && !parent) { /* 就地并入, 下面统一按 ia 挂载 */ }
	else if (!parent) {
		// 回合已收尾: 这是新的一条用户消息 → 作废可续接回合, 开新纪元
		state.reopen = null;
		turnEpoch++;
	}
	const d = document.createElement("div");
	d.className = "msg-user";
	// 上传文件附注 → 附件芯片。files 显式传入(实时发送)优先; 否则从 text 里解析附注(回放/恢复)。
	const parsed = files && files.length ? { files, text: String(text || "").trim() } : splitUploadNotes(text);
	const imgs = images && images.length ? images : [];
	const fls = parsed.files;
	if (imgs.length) {
		const box = document.createElement("div");
		box.className = "user-imgs";
		imgs.forEach((im) => {
			const el = document.createElement("img");
			el.src = "data:" + im.mimeType + ";base64," + im.data;
			el.className = "user-img";
			el.alt = "图片";
			el.addEventListener("click", () => openLightbox(el.src));
			box.appendChild(el);
		});
		d.appendChild(box);
	}
	if (fls.length) {
		const fbox = document.createElement("div");
		fbox.className = "user-files";
		fls.forEach((name) => {
			const chip = document.createElement("div");
			chip.className = "user-file-chip";
			chip.innerHTML = fileIcon(name) + '<span class="user-file-name"></span>';
			chip.querySelector(".user-file-name").textContent = name;
			fbox.appendChild(chip);
		});
		d.appendChild(fbox);
	}
	if (parsed.text) {
		const t = document.createElement("div");
		t.className = "user-text";
		t.textContent = parsed.text;
		d.appendChild(t);
	}
	state.items.push({ kind: "user", text: parsed.text });
	if (parent) { parent.appendChild(d); return; }
	if (ia) {
		// 运行中插话: 气泡落在回合内的时序位置; 之前的过程块就地收口,
		// 插话之后的节点另开新块 —— 时序与用户看到的一致, 也不会出现无理由的相邻块
		ia.turn.appendChild(d);
		closeBox(ia);
		scrollBottom();
		return;
	}
	hAppendNode(d);
	scrollBottom();
}
// 时序提示(重试/压缩/错误说明)的落点: 有活动回合就留在回合内,
// 否则 hAppendNode 会把提示排到回合之后, 后续节点再插进回合 → 顺序错乱
function appendFlowEl(el) {
	const ia = state.currentTurn;
	if (ia) { ia.turn.appendChild(el); scrollBottom(); return; }
	hAppendNode(el);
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
	appendFlowEl(d);
}
// 压缩卡片: 可折叠的 markdown 摘要(对齐 pi TUI 的 CompactionSummaryMessage:
// 默认收起, 展开后格式化全文)。几何同思考块: 无气泡、三角形旋转、左边竖线。
// 实时路径可能同时收到 compaction_end 事件与 entry_appended 兜底 → 同一张卡片会画两遍。
// 会话级卡片(parent=null)按"标签+meta+摘要前缀"去重; 回放批次卡片不去重(历史里允许重复)。
let lastSessionCardSig = "";
function compactionCard(summary, metaText, label, parent, deferredItem) {
	if (!parent) {
		const sig = label + "|" + (metaText || "") + "|" + String(summary || "").slice(0, 96);
		if (sig === lastSessionCardSig) return null;
		lastSessionCardSig = sig;
	}
	const det = document.createElement("details");
	det.className = "compaction-card";
	det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M7.5 5.5v9l7-4.5z" fill="currentColor" stroke="none"/></svg><span class="cc-label"></span><span class="cc-meta"></span></summary><div class="cc-body md"></div>`;
	det.querySelector(".cc-label").textContent = label;
	const meta = det.querySelector(".cc-meta");
	meta.textContent = metaText || "";
	if (!metaText) meta.remove();
	det.querySelector(".cc-body").innerHTML = mdToHtml(summary || "");
	// 大摘要只带了 summary 时先显示卡片; 用户展开才视为"加载完整压缩摘要"。
	if (deferredItem?.kind === "deferred") {
		let loading = false, loaded = false;
		det.addEventListener("toggle", async () => {
			if (!det.open || loaded || loading) return;
			loading = true;
			const original = meta.textContent;
			meta.innerHTML = '<span class="cc-spin" aria-label="正在加载"></span><span>正在加载完整摘要…</span>';
			try {
				const query = new URLSearchParams({ sessionFile: state.sessionFile, item: deferredItem.historyId });
				const response = await api("/api/history?" + query);
				const data = await response.json();
				if (!response.ok) throw new Error(data.error || response.status);
				const index = state.h.items.indexOf(deferredItem);
				if (index >= 0) state.h.items[index] = data.item;
				det.querySelector(".cc-body").innerHTML = mdToHtml(data.item.summary || summary || "");
				meta.textContent = original;
				loaded = true;
				saveHistoryPage();
			} catch (error) {
				meta.textContent = original;
				toast("加载完整摘要失败：" + error.message, "error");
			} finally { loading = false; }
		});
	}
	if (parent) { parent.appendChild(det); return det; }
	hAppendNode(det);
	scrollBottom();
	return det;
}
// Let the current cycle finish even if the tool result arrives before the first paint.
function armToolMotion(icon) {
	if (!icon || prefersReducedMotion()) return;
	icon.classList.add("tool-motion");
}
// 工具跑得比一轮动画还快时, 先把这一轮放完再落定 ok/error —— 否则动画来不及出现。
// 主题自带的运行动效(挂在图标子元素上)同样计入: animationiteration 会冒泡到这里。
function afterToolCycle(icon, fn) {
	if (!icon || !icon.classList.contains("tool-motion") || prefersReducedMotion()) return fn();
	let timer = 0;
	const finish = () => {
		icon.removeEventListener("animationiteration", finish);
		clearTimeout(timer);
		icon.classList.remove("tool-motion");
		fn();
	};
	// 主题自带动效的单轮时长由各自 CSS 决定(可能比默认 480ms 长): 取最短的一轮,
	// 到边界(animationiteration 会冒泡)立刻落定; 定时器只是兜底, 防止动画被挂起卡住状态。
	const running = typeof icon.getAnimations === "function" ? icon.getAnimations({ subtree: true }) : [];
	const cycles = running.map((a) => Number(a.effect?.getComputedTiming?.().duration) || TOOL_CYCLE_MS);
	const cycle = cycles.length ? Math.min(TOOL_CYCLE_MAX_MS, Math.max(TOOL_CYCLE_MS, Math.min(...cycles))) : TOOL_CYCLE_MS;
	timer = setTimeout(finish, cycle + 120);
	if (running.length) icon.addEventListener("animationiteration", finish);
}
// 实时 bash 卡片（! / !! 指令模式，流式回显）
// 注意: bang 指令是**用户自己下发的**指令, 输出就是他要看的结果 → 按正文级内容处理
// (flowNode, 与终端输出卡/计划卡同类), 不进会自动折叠的过程框, 否则命令一跑完结果就看不见了。
// 卡片默认展开: 命令执行与输出实时可见。
function bangNeedsCmdBlock(cmd) {
	return /[\n\r]/.test(cmd) || cmd.length > 80; // 标题装不下的长命令: 正文顶部给完整可复制的一版
}
function bangOneLine(cmd) {
	return String(cmd || "").replace(/\s+/g, " ").trim();
}
function liveBashItem(command, excluded) {
	const card = document.createElement("details");
	card.className = "tool-exec bash running";
	card.open = true; // 用户要看的输出: 默认展开
	const head = document.createElement("summary");
	head.className = "tool-summary";
	head.innerHTML = `${ICON.terminal}<span class="tool-label">${excluded ? "!!" : "!"} bash</span><span class="tool-args"></span><span class="status" role="status"></span>`;
	head.querySelector(".tool-args").textContent = bangOneLine(command); // 标题: 单行回显(超出省略号)
	const body = document.createElement("div");
	body.className = "tool-body";
	const outEl = document.createElement("div");
	outEl.className = "tool-out"; // 输出容器: 与标题分开, 长命令块不会把输出挤掉
	const item = { card, head, bodyEl: body, outEl, statusEl: head.querySelector(".status"), iconEl: head.querySelector(".ic") };
	if (bangNeedsCmdBlock(command)) {
		const cmdEl = document.createElement("div");
		cmdEl.className = "tool-cmd";
		cmdEl.textContent = command; // 完整命令(可复制), 与执行 AI bash 工具卡同一形态
		body.appendChild(cmdEl);
	}
	body.appendChild(outEl);
	armToolMotion(item.iconEl);
	setToolStatus(item, "run");
	card.append(head, body);
	flowNode(card); // 体级: 不进过程框, 结果永远可见
	return item;
}
function finishLiveBash(item, exitCode, cancelled, truncated) {
	const bad = cancelled || exitCode !== 0;
	afterToolCycle(item.iconEl, () => {
		item.card.className = "tool-exec bash " + (bad ? "error" : "ok");
		setToolStatus(item, bad ? "error" : "ok");
	});
	if (truncated) {
		const note = document.createElement("div");
		note.className = "tool-trunc";
		note.textContent = "（输出过长已截断）";
		item.bodyEl.insertAdjacentElement("afterend", note);
	}
}
function customItem(customType, text, parent, instant) {
	// 协作类自定义条目用专门的卡片渲染进过程框(计划/协作问答是过程节点)。
	// 注意: 此处忽略 parent —— 过程节点一律进过程框, 否则回放时会被挂到主聊天流的 batch 容器里。
	// 计划 / 协作问答是正文级内容(用户要看、要批), 不进会折叠的过程框
	if (customType === "proposed-plan") {
		setPlanUI(true); // 提交计划 = 仍处在计划模式(历史回放也按此恢复按钮形态)
		return planCard(text, null, "提出的计划", instant);
	}
	if (customType === "approved-plan") {
		// pi 的 approved-plan 正文是「The user approved this plan…」+ 计划全文 —— 计划刚才
		// 已经在上一张卡里展示过, 再整段渲染就是重复。这里只留一行状态标记。
		setPlanUI(false); // 批准即退出计划模式(不等服务器回包)
		return planApprovedItem(null, "已批准执行");
	}
	if (customType === "collaboration-question") return collabQuestionCard(text, null);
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
	paintToolStatus(head.querySelector(".status"), m.cancelled ? "error" : "ok");
	head.querySelector(".tool-args").textContent = bangOneLine(m.command); // 标题: 单行回显, 与实时一致
	const body = document.createElement("div");
	body.className = "tool-body";
	if (bangNeedsCmdBlock(m.command)) {
		const cmdEl = document.createElement("div");
		cmdEl.className = "tool-cmd";
		cmdEl.textContent = m.command; // 完整命令(可复制)
		body.appendChild(cmdEl);
	}
	body.appendChild(document.createTextNode(m.output || "(无输出)"));
	card.open = true; // 用户下发的指令: 输出默认可见
	card.append(head, body);
	if (parent && parent.nodeType === Node.ELEMENT_NODE) { parent.appendChild(card); scheduleLongToggle(body); return; }
	flowNode(card); // 体级: 不进过程框(过程框会折叠, 把结果藏起来)
	scheduleLongToggle(body);
}
function makeToolCard(toolCallId, name, args, done, isError, text, details, parent, live = false) {
	if (state.toolItems.has(toolCallId)) return state.toolItems.get(toolCallId);
	const card = document.createElement("details");
	card.className = "tool-exec " + (done ? (isError ? "error" : "ok") : "running");
	const head = document.createElement("summary");
	head.className = "tool-summary";
	head.innerHTML = `<span class="tool-ic-wrap" data-tool-icon="${esc(name)}">${TOOL_ICON[name] || TOOL_ICON.default}</span><span class="tool-label">${esc(name)}</span><span class="tool-args"></span><span class="status" role="status"></span>`;
	const argsEl = head.querySelector(".tool-args");
	// 折叠态统一用目的摘要(执行中与执行完毕同一套样式)。原始命令不进标题 —— 压成一行
	// 再截断既看不全也不好看; 它放在展开后的正文顶部(执行中就能看到)。
	argsEl.textContent = describePurpose(name, args);
	const body = document.createElement("div");
	body.className = "tool-body";
	const item = { el: card, bodyEl: body, statusEl: head.querySelector(".status"), iconEl: head.querySelector(".tool-ic-wrap"), done: false, isError: false, name, args, toolCallId, command: name === "bash" ? (args?.command || "") : null, headCmd: false, outEl: null };
	// 执行中的 bash: 正文顶部先挂上完整命令 + 一块输出容器, 这样随时展开都能看到完整指令
	if (!done && name === "bash" && item.command) {
		const cmdEl = document.createElement("div");
		cmdEl.className = "tool-cmd";
		cmdEl.textContent = item.command;
		const outEl = document.createElement("div");
		outEl.className = "tool-out";
		outEl.textContent = "(等待输出…)";
		body.append(cmdEl, outEl);
		item.outEl = outEl;
	}
	state.toolItems.set(toolCallId, item);
	setToolStatus(item, "run");
	if (live) armToolMotion(item.iconEl); // 卡片尚未入 DOM, 只能直接从 head 取图标
	if (done) finishToolCard(item, text, details, isError); // done=false 时保持 running/pulse 加载态, 等 tool_execution_end/attachToolResult 才完成
	card.append(head, body);
	if (parent) { parent.appendChild(card); }
	else { hAppendNode(card); scrollBottom(); }
	return item;
}
// 运行中的 bash: 折叠态标题直接显示发出去的命令本体(空白压扁, CSS 限 3 行)。
// 目的摘要("运行 npm 脚本 · …")是完成后的归档写法, 但执行中它回答不了"到底在跑什么"。
const TOOL_CMD_HEAD_MAX = 320;
function toolHeadCommand(name, args, running) {
	if (!running || name !== "bash") return "";
	const one = String(args?.command || "").replace(/\s+/g, " ").trim();
	if (!one) return "";
	return one.length > TOOL_CMD_HEAD_MAX ? one.slice(0, TOOL_CMD_HEAD_MAX) + "…" : one;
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
// 提取命令里的路径, 缩短为最后 1~2 段, 去重, 作为目的描述的上下文
function extractPaths(cmd) {
	const re = /(?:^|\s)([~./][\w./-]+|\b\w[\w-]*\.\w{1,5}\b)/g;
	const seen = new Set(); const out = [];
	let m;
	while ((m = re.exec(cmd))) {
		let p = m[0].trim().replace(/^["'`(]/, "");
		if ([".", "..", "-", "--"].includes(p)) continue;
		if (/^\d+$/.test(p.split("/").pop())) continue;
		const parts = p.split("/").filter(Boolean);
		if (!parts.length) continue; // 全是分隔符(如 //), 无有效路径段, 跳过
		const short = parts.length > 1 ? parts.slice(-2).join("/") : parts[0];
		if (short.length > 40) continue;
		if (!seen.has(short)) { seen.add(short); out.push(short); }
	}
	return out.slice(0, 3);
}
// 把 bash 命令解析成一句人话目的描述(折叠态显示); 识别不出就退回命令前几个词
function purposeFromCommand(cmd) {
	cmd = String(cmd || "").trim();
	if (!cmd) return "";
	let a = "";
	if (/\b(python3?|python)\b/.test(cmd)) a = "执行 Python 脚本";
	else if (/\bnode(\.exe)?\b/.test(cmd)) a = "运行 Node 脚本";
	else if (/\bnpm\s+(install|ci)\b/.test(cmd)) a = "安装依赖";
	else if (/\bnpm\s+(run|start)\b/.test(cmd)) a = "运行 npm 脚本";
	else if (/\b(pnpm|yarn)\s+(install|add)\b/.test(cmd)) a = "安装依赖";
	else if (/\bpip3?\s+install\b/.test(cmd)) a = "安装 Python 包";
	else if (/\bgit\s+commit\b/.test(cmd)) a = "git 提交";
	else if (/\bgit\s+push\b/.test(cmd)) a = "git 推送";
	else if (/\bgit\s+pull\b/.test(cmd)) a = "git 拉取";
	else if (/\bgit\s+fetch\b/.test(cmd)) a = "git 抓取";
	else if (/\bgit\s+merge\b/.test(cmd)) a = "git 合并";
	else if (/\bgit\s+branch\b/.test(cmd)) a = "git 分支";
	else if (/\bgit\s+log\b/.test(cmd)) a = "查看 git 日志";
	else if (/\bgit\s+diff\b/.test(cmd)) a = "查看 git 差异";
	else if (/\bgit\s+status\b/.test(cmd)) a = "查看 git 状态";
	else if (/\bgit\b/.test(cmd)) a = "git 操作";
	else if (/\bcurl\b/.test(cmd)) a = "请求 URL";
	else if (/\bwget\b/.test(cmd)) a = "下载文件";
	else if (/\bssh\b/.test(cmd)) a = "远程连接";
	else if (/\bscp\b/.test(cmd)) a = "远程拷贝";
	else if (/^\s*ls\b/.test(cmd)) a = "列出文件";
	else if (/^\s*cat\b/.test(cmd) || /^\s*head\b/.test(cmd) || /^\s*tail\b/.test(cmd)) a = "查看文件内容";
	else if (/\bgrep\b/.test(cmd)) a = "搜索文本";
	else if (/\bfind\b/.test(cmd)) a = "查找文件";
	else if (/\bmkdir\b/.test(cmd)) a = "创建目录";
	else if (/\brm\b/.test(cmd)) a = "删除文件";
	else if (/\bmv\b/.test(cmd)) a = "移动 / 重命名";
	else if (/\bcp\b/.test(cmd)) a = "复制文件";
	else if (/\bchmod\b/.test(cmd)) a = "修改权限";
	else if (/\bchown\b/.test(cmd)) a = "修改所有者";
	else if (/\btouch\b/.test(cmd)) a = "创建空文件";
	else if (/\bmake\b/.test(cmd) || /\bcargo\s+build\b/.test(cmd) || /\bgo\s+build\b/.test(cmd) || /\bjavac\b/.test(cmd)) a = "编译构建";
	else if (/\bcargo\s+run\b/.test(cmd) || /\bgo\s+run\b/.test(cmd)) a = "运行程序";
	else if (/\bjava\b/.test(cmd)) a = "运行 Java 程序";
	else if (/\bdocker\s+compose\b|\bdocker-compose\b/.test(cmd)) a = "Docker Compose";
	else if (/\bdocker\b/.test(cmd)) a = "Docker 操作";
	else if (/\bsed\b/.test(cmd)) a = "文本替换";
	else if (/\bawk\b/.test(cmd)) a = "文本处理";
	else if (/\bwc\b/.test(cmd)) a = "统计行数/字数";
	else if (/\bdu\b/.test(cmd) || /^\s*df\b/.test(cmd)) a = "查看磁盘占用";
	else if (/\bwhich\b/.test(cmd)) a = "查找命令位置";
	else if (/\becho\b/.test(cmd)) a = "输出文本";
	else if (/\bzip\b/.test(cmd)) a = "压缩文件";
	else if (/\bunzip\b/.test(cmd)) a = "解压文件";
	else if (/\btar\b/.test(cmd)) a = "打包 / 解包";
	else if (/\bkill\b/.test(cmd)) a = "终止进程";
	const paths = extractPaths(cmd);
	if (a && paths.length) return `${a} · ${paths.join(" / ")}`;
	if (a) return a;
	return cmd.split(/\s+/).slice(0, 3).join(" ");
}
// 折叠态显示: bash 用目的描述, 其他工具用简短参数
function describePurpose(name, args) {
	if (name === "bash") return purposeFromCommand(args?.command);
	return describeArgs(name, args);
}
function finishToolCard(item, text, details, isError) {
	item.done = true;
	item.isError = isError;
	renderToolBody(item, text, details);
	afterToolCycle(item.iconEl, () => {
		if (!item.done) return;
		item.el.className = "tool-exec " + (isError ? "error" : "ok");
		setToolStatus(item, isError ? "error" : "ok");
		// 收尾时收回成一行目的摘要, 与状态灯同一刻切换, 不产生第二次跳动
		if (item.headCmd) {
			item.headCmd = false;
			const el = item.el.querySelector(".tool-args");
			if (el) el.textContent = describePurpose(item.name, item.args);
		}
	});
}
function renderToolBody(item, text, details) {
	const { bodyEl, name } = item;
	bodyEl.innerHTML = "";
	item.outEl = null; // 定稿输出直接铺在 body 里(命令块仍在最上方), 不再需要临时容器
	bodyEl.classList.remove("long");
	// bash: 顶部先放原始命令(仅展开可见, 折叠时只显示目的描述)
	if (name === "bash" && item.command) {
		const cmd = document.createElement("div");
		cmd.className = "tool-cmd";
		cmd.textContent = item.command;
		bodyEl.appendChild(cmd);
	}
	if (name === "edit" && details?.diff) {
		renderDiff(bodyEl, details.diff);
	} else if (name === "edit" && details?.patch) {
		bodyEl.appendChild(document.createTextNode(String(details.patch)));
	} else {
		bodyEl.appendChild(document.createTextNode(text || "(无输出)"));
	}
	scheduleLongToggle(bodyEl); // 正文定稿后重新量高: 长输出折叠 + 可用的展开按钮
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
	// 幂等重建: 正文每次重写都会重挂按钮, 并保留用户已经点开阅读的状态
	const wasOpen = bodyEl.style.maxHeight === "none";
	const prev = bodyEl.nextElementSibling;
	if (prev && prev.classList?.contains("expand-btn")) prev.remove();
	bodyEl.classList.remove("long");
	bodyEl.style.maxHeight = "";
	bodyEl.style.overflowY = "";
	if (bodyEl.scrollHeight > 240) {
		bodyEl.classList.add("long");
		const btn = document.createElement("button");
		btn.className = "expand-btn";
		btn.innerHTML = `${ICON.chevDown}<span>展开完整输出</span>`;
		const setOpen = (open) => {
			bodyEl.style.maxHeight = open ? "none" : "";
			bodyEl.style.overflowY = open ? "auto" : "";
			btn.classList.toggle("open", open);
			btn.setAttribute("aria-expanded", open ? "true" : "false");
			btn.querySelector("span").textContent = open ? "收起" : "展开完整输出";
		};
		btn.onclick = () => setOpen(bodyEl.style.maxHeight !== "none");
		bodyEl.insertAdjacentElement("afterend", btn);
		setOpen(wasOpen);
	}
}
// 历史窗口化时正文先落在 DocumentFragment 里(没有布局, scrollHeight 恒 0),
// 量不出高度; 入 DOM 之后再补挂展开按钮。全局一个轮询, 处理完自动停。
const longPending = new Set();
let longTimer = 0;
function scheduleLongToggle(bodyEl) {
	if (bodyEl.isConnected) { attachLongToggle(bodyEl); return; }
	longPending.add(bodyEl);
	if (longTimer) return;
	longTimer = setInterval(() => {
		for (const el of [...longPending]) {
			longPending.delete(el);
			if (el.isConnected) attachLongToggle(el);
		}
		if (!longPending.size) { clearInterval(longTimer); longTimer = 0; }
	}, 250);
}

// ---------------------------------------------------------------------------
// 过程展示框: 当前回合的过程节点(思考/工具/压缩/计划/协作问答)。
// 懒创建; 流式期间只露最近 3 个节点, 旧节点上移淡出(DOM 保留, 展开时回来);
// 回合结束(agent_settled → settleTurn)自动收成一行展开按钮。
// 框的展开/收起与框内各 details 节点的展开/收起互不联动:
// 节点槽用 grid 0fr/1fr 行高动画, 1fr 态下节点内部展开即时伸展, 互不干扰。
// ---------------------------------------------------------------------------
const PROCESS_WINDOW = 3;
let processBoxSeq = 0;
function makeProcessBox(instant, done) {
	processBoxSeq++;
	const box = document.createElement("div");
	box.className = "process-box" + (instant ? " instant" : "") + (done ? " done" : "");
	// 图标走主题槽位 ui.process, data-icon 声明式热替换(切主题不重建)
	const ui = (THEME.icons && THEME.icons.ui) || {};
	const d = DEFAULT_THEME.icons.ui;
	// 无文字标签、无右侧箭头: 只用一枚主题图标 + 节点计数(aria-label 供读屏)
	box.innerHTML =
		`<button class="process-toggle" type="button" aria-expanded="false" aria-controls="pw-${processBoxSeq}" aria-label="过程">` +
		`<span class="pt-ic" data-icon="ui.process">${I(ui.process ?? d.process, 16)}</span>` +
		`<span class="pt-count"></span></button>` +
		`<div class="process-window" id="pw-${processBoxSeq}"></div>`;
	const win = box.querySelector(".process-window");
	const toggle = box.querySelector(".process-toggle");
	toggle.addEventListener("click", () => {
		// 展开/收起都保持"按钮那一行"在屏幕上的位置不变: 用户视角停在原处,
		// 不会被拽到最底部(这是原来 scrollBottom() 造成的突兀跳动)。
		const anchor = toggle;
		const expanded = box.classList.toggle("expanded");
		toggle.setAttribute("aria-expanded", String(expanded));
		const slots = [...win.children];
		if (expanded) slots.forEach((s) => s.classList.remove("evicted"));
		else if (box.classList.contains("done")) slots.forEach((s) => s.classList.add("evicted")); // 已收起回合: 全部收回
		else slots.slice(0, -PROCESS_WINDOW).forEach((s) => s.classList.add("evicted"));
		anchorScrollOf(anchor);
		// 用户主动改变了视图 → 解除"贴底跟随", 否则下一个流式事件又把他拽回底部
		if (!atBottom()) state.stick = false;
	});
	return { box, win };
}
// 滚动锚定: 在随后的一小段布局变化里(过程块展开/收起的高度过渡), 逐帧补偿 scrollTop,
// 让 el 在视口里的位置保持不动。否则"已在底部 → 展开 → 收起"会被 scrollBottom 猛地拽回底部。
function anchorScrollOf(el, ms = 420) {
	const chat = chatEl();
	if (!chat || !el || !el.isConnected) return;
	const startTop = el.getBoundingClientRect().top;
	const t0 = (window.performance || Date).now();
	const raf = window.requestAnimationFrame || ((f) => setTimeout(() => f((window.performance || Date).now()), 16));
	const tick = () => {
		if (!el.isConnected) return;
		const d = el.getBoundingClientRect().top - startTop;
		if (Math.abs(d) > 0.5) chat.scrollTop += d; // 元素往下跑了 d, 就把视口也往下推 d
		if ((window.performance || Date).now() - t0 < ms) raf(tick);
	};
	raf(tick);
}
function sessionSlot() {
	if (state.currentTurn) settleTurn(true);
	state.reopen = null;
	return null;
}
function ensureProcessBox(ia, instant) {
	if (ia.box) return ia.box;
	closeBody(ia); // 过程节点出现 → 当前正文段收口(去掉光标), 后续正文另开新段
	const { box, win } = makeProcessBox(!!instant, false);
	ia.turn.appendChild(box); // 按时序追加: 一条用户消息下的内容是「过程块/正文/过程块/正文…」
	ia.box = box;
	ia.boxes.push(box);
	return box;
}
// 过程节点的挂载点: 当前回合开口的过程框; 无活动回合时建独立收起框(孤儿节点, 如
// 空闲期触发的上下文压缩)。返回 .node-inner; instant=true 跳过入场动画(历史回放)。
function processSlot(instant) {
	const ia = state.currentTurn;
	const box = ia ? ensureProcessBox(ia, instant) : (() => { const m = makeProcessBox(true, true); hAppendNode(m.box); return m.box; })();
	const win = box.querySelector(".process-window");
	const slot = document.createElement("div");
	slot.className = "node-slot" + (instant ? " instant" : "");
	const inner = document.createElement("div");
	inner.className = "node-inner";
	slot.appendChild(inner);
	win.appendChild(slot);
	if (!instant) {
		// 入场: 0fr+透明+下方偏移 → 双 rAF 后移除 .enter → 丝滑滑入
		slot.classList.add("enter");
		const raf = window.requestAnimationFrame || ((f) => setTimeout(f, 30));
		raf(() => raf(() => slot.classList.remove("enter")));
	}
	if (box.classList.contains("done")) slot.classList.add("evicted"); // 孤儿收起框: 新节点默认收着
	box.querySelector(".pt-count").textContent = win.children.length ? "×" + win.children.length : "";
	// 滑动窗口: 非展开且非已完成时, 只保留最近 3 个可见, 更旧的向上移走
	if (!box.classList.contains("expanded") && !box.classList.contains("done")) {
		const visible = [...win.children].filter((s) => !s.classList.contains("evicted"));
		visible.slice(0, Math.max(0, visible.length - PROCESS_WINDOW)).forEach((s) => s.classList.add("evicted"));
	}
	return inner;
}
function addProcessNode(node, instant) {
	processSlot(instant).appendChild(node);
	scrollBottom();
}
// ---------------------------------------------------------------------------
// assistant streaming
// ---------------------------------------------------------------------------
// 一条用户消息 = 一个回合。重试 / 断线重连 / 漂移刷新之后, 内容还属于同一条用户消息,
// 必须续接回上一个回合, 否则会出现「过程块 ×7 紧跟过程块 ×2」这种被切断的假分段。
let turnEpoch = 0;
function startAssistantTurn(parent) {
	if (state.currentTurn) return state.currentTurn;
	// 续接上一个回合: 仅在实时路径、且期间没有新的用户消息、且那个回合还挂在文档里
	if (!parent && state.reopen && state.reopen.epoch === turnEpoch && state.reopen.ia.turn.isConnected) {
		const ia = state.reopen.ia;
		state.reopen = null;
		advancePartOffset(ia); // 续接进来的新消息 contentIndex 又从 0 起, 必须换一块键位
		reopenTurn(ia);
		state.currentTurn = ia;
		return ia;
	}
	const turn = document.createElement("div");
	turn.className = "turn";
	if (parent) { parent.appendChild(turn); }
	else { hAppendNode(turn); scrollBottom(); }
	// 回合内容按时序交替: 过程块(思考/工具/…) 与 正文段。两者都懒创建:
	// 纯正文回合不会出现过程框; 纯工具回合不会出现空气泡。
	pendingText.clear();
	state.currentTurn = { turn, thinking: new Map(), partOffset: 0, box: null, body: null, boxes: [], bodies: [], placeholder: null };
	state.assistantParts.clear();
	return state.currentTurn;
}
// 收口当前开口的过程框: 中道收起为一行展开按钮(节点上移淡出, DOM 保留)。
function closeBox(ia, instant) {
	const box = ia.box;
	if (!box) return;
	ia.box = null;
	if (box.classList.contains("done")) return;
	if (instant) box.classList.add("instant");
	box.classList.add("done");
	box.querySelectorAll(".node-slot").forEach((s, i) => {
		// 级联延迟封顶(否则几十个节点的回合要等一两秒才收完)
		if (!instant) s.style.transitionDelay = (Math.min(i, 8) * 45) + "ms";
		s.classList.add("evicted");
	});
}
// 收口当前正文段: 去掉流式光标(内容保留)。
function closeBody(ia) {
	const body = ia.body;
	if (!body) return;
	ia.body = null;
	if (body.cursor && body.cursor.parentNode) body.cursor.remove();
}
// 开/复用正文段: 正文出现时先把开口过程框收口, 再把新段追加到回合末尾。
function openBody(ia, instant) {
	if (ia.body) return ia.body;
	closeBox(ia, instant); // 正文打断过程节点序列: 当前过程框收口, 后续节点另开新框
	const bubble = document.createElement("div");
	bubble.className = "assistant-bubble";
	const md = document.createElement("div");
	md.className = "md";
	const cursor = document.createElement("span");
	cursor.className = "cursor";
	md.append(cursor);
	bubble.appendChild(md);
	ia.turn.appendChild(bubble);
	const body = { bubble, md, cursor };
	ia.body = body;
	ia.bodies.push(body);
	return body;
}
// 同一回合内后续 assistant 消息的 contentIndex 重新从 0 起跳 —— 抬高索引基准,
// 让新消息的 text/thinking 块不覆盖前一块消息的块键(否则第二段正文会拼进第一段)。
function advancePartOffset(ia) {
	let max = -1;
	// assistantParts 是 Map: 必须用 keys() 遍历, Object.keys(Map) 永远返回空数组
	for (const k of state.assistantParts.keys()) max = Math.max(max, +k.split(":")[1]);
	for (const k of ia.thinking.keys()) max = Math.max(max, k);
	ia.partOffset = max + 1;
}
function assistantTextEl(contentIndex) {
	const ia = state.currentTurn;
	const gi = ia.partOffset + contentIndex;
	const key = "text:" + gi;
	if (state.assistantParts.has(key)) return state.assistantParts.get(key);
	const body = openBody(ia); // 正文出现 → 当前过程框收口, 正文开新段
	// 光标既可能被 closeBody 摘掉, 也可能被"光标跟随"挪进 <p>/<code> 里 —— 两种情况下它都
	// 不是 body.md 的直接子节点, 不能拿来当 insertBefore 的参照(会抛 DOMException)
	if (body.cursor.parentNode !== body.md) body.md.appendChild(body.cursor);
	const el = document.createElement("div");
	el.className = "md-part";
	// text part: .raw accumulates raw text (data, hidden); .rendered shows live markdown
	const raw = document.createElement("span");
	raw.className = "raw";
	const rendered = document.createElement("div");
	rendered.className = "md rendered";
	el.append(raw, rendered);
	state.assistantParts.set(key, el);
	// 同一段正文内按全局块索引保序; 别的段里的块不参与(它们早就落在各自位置上)
	const idx = (k) => +k.split(":")[1];
	const prevKeys = [...state.assistantParts.keys()].filter((k) => k !== key).sort((a, b) => idx(a) - idx(b));
	let inserted = false;
	for (const k of prevKeys) {
		const e2 = state.assistantParts.get(k);
		if (e2.parentNode !== body.md) continue;
		if (idx(k) > gi) { body.md.insertBefore(el, e2); inserted = true; break; }
	}
	if (!inserted) body.md.insertBefore(el, body.cursor);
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
		const ia = state.currentTurn;
		if (ia && ia.body) {
			const rendered = ia.body.md.querySelectorAll(".md-part .rendered");
			const last = rendered[rendered.length - 1];
			if (last) {
				const block = last.lastElementChild;
				let target = block || last;
				if (block) {
					if (block.classList.contains("codeblock")) target = block.querySelector("code") || block.querySelector("pre") || block;
					else if (block.tagName === "UL" || block.tagName === "OL") target = block.lastElementChild || block; // 进最后一个 <li>
				}
				target.appendChild(ia.body.cursor);
			}
		}
		if (dirtyParts.size) liveRenderCount += dirtyParts.size;
		dirtyParts.clear();
	};
	liveRaf = (window.requestAnimationFrame || ((f) => setTimeout(f, 60)))(run);
}
const pendingText = new Map(); // "text:<全局块索引>" -> 还没见到可见字符的累积文本
function assistantAppend(contentIndex, type, delta) {
	const ia = state.currentTurn;
	if (type === "thinking") {
		const gi = ia.partOffset + contentIndex;
		let det = ia.thinking.get(gi);
		if (!det) {
			det = document.createElement("details");
			det.className = "thinking streaming";
			det.innerHTML = `<summary>${thinkingIconSvg()}<span class="tlabel">思考中…</span></summary><div class='thinking-body'></div>`;
			addProcessNode(det); // 思考是过程节点: 进过程框(首个节点懒创建框 + 入场动画)
			ia.thinking.set(gi, det);
		}
		det.querySelector(".thinking-body").textContent += delta;
	} else {
		const key = "text:" + (ia.partOffset + contentIndex);
		if (!state.assistantParts.has(key) && !delta.trim()) {
			// 纯空白开头的正文块先攒着: 不为它新建正文段, 否则会把过程块白白切断
			pendingText.set(key, (pendingText.get(key) || "") + delta);
			return;
		}
		const el = assistantTextEl(contentIndex);
		// 必须是"累加": 之前为了带上空白前缀错写成赋值, 结果每个 delta 都把前文覆盖掉,
		// 流式过程里正文只剩最新一小段(看着像"开头那段反复替换"), 直到 message_end 才补全。
		const prefix = pendingText.get(key) || "";
		pendingText.delete(key);
		el.querySelector(".raw").textContent += prefix + delta;
		scheduleLiveRender(el);
	}
	scrollBottom();
}
// 用户手动展开过的思考块: 以「消息时间戳:块序号」为键记住, 重建/回放都不许把它关掉
const OPENED_THINKING = new Set();
const OPENED_THINKING_MAX = 300;
function rememberThinking(det, open) {
	const key = det.dataset.thinkKey;
	if (!key) return;
	if (open) {
		OPENED_THINKING.add(key);
		while (OPENED_THINKING.size > OPENED_THINKING_MAX) OPENED_THINKING.delete(OPENED_THINKING.values().next().value);
	} else OPENED_THINKING.delete(key);
}
function thinkingKey(stamp, index) {
	return (stamp ?? "turn") + ":" + index;
}
function finishAssistant(m) {
	let ia = state.currentTurn;
	if (!ia) {
		// 断线重连后可能只收到 message_end(没有前置 message_start): 错误消息必须能落地,
		// 否则红色报错会凭空消失、只剩一句(空回复)。startAssistantTurn 会优先续接原回合。
		if (m.stopReason === "error" || m.stopReason === "aborted") ia = startAssistantTurn();
		else return;
	}
	// 并入当前回合(不再整气泡重建、不再清回合): 工具循环里的后续消息继续挂同一 .turn。
	// text 块流式期间已增量渲染进各自的正文段, 这里只按最终全文重渲一次;
	// 思考块住在过程框里: 同步最终文本、退流式态, 保留用户展开状态; 工具卡无需动作。
	for (let bi = 0; bi < (m.content ?? []).length; bi++) {
		const b = m.content[bi];
		const gi = ia.partOffset + bi;
		if (b.type === "text") {
			// 注意: 不得为空白正文新建正文段 —— 那会把开口的过程框提前收口
			const key = "text:" + gi;
			const el = state.assistantParts.get(key);
			if (el) {
				const raw = el.querySelector(".raw");
				if (raw.textContent !== b.text) { raw.textContent = b.text; scheduleLiveRender(el); }
			} else if (b.text && b.text.trim()) {
				const fresh = assistantTextEl(bi);
				fresh.querySelector(".raw").textContent = b.text;
				scheduleLiveRender(fresh);
			}
		} else if (b.type === "thinking") {
			const det = ia.thinking.get(gi);
			if (det) {
				det.querySelector(".thinking-body").textContent = b.thinking || "";
				det.classList.remove("streaming");
				const tlabel = det.querySelector(".tlabel");
				if (tlabel) tlabel.textContent = "思考";
			}
		}
		// toolCall: 卡片已由 toolcall_end / tool_execution_start 建好, 无动作
	}
	closeBody(ia); // 本条消息写完: 正文段收光标; 过程框保持开口(下一条消息的思考可并入同一框)
	// 模型名 + token 数 + 花费(msg-meta)不再渲染 —— 回合元信息全部交给过程框与底部状态。
	if (m.stopReason === "error" || m.stopReason === "aborted") {
		// 错误明细永远记账(供重试块展开看"报过哪些错、各几次")——不再只在
		// "整回合空手而归"时才记, 否则跑过工具的回合就永远看不到明细
		troubleErrors.push(m.errorMessage || m.stopReason);
		refreshRetryBreakdown(ia);
		const turnText = ia.bodies.some((b) => b.md.textContent.trim());
		if (!turnText && !ia.boxes.length) {
			// 整回合空手而归 = 连接故障: 折叠旧故障回合, 只留最新
			const prev = chatEl().querySelector(".trouble-turn");
			if (prev) prev.remove();
			ia.turn.classList.add("trouble-turn");
			dropPlaceholder(ia); // 故障回合不留"(空回复)"占位
		}
		// 同一回合只保留最新一条错误条(逐次重试不刷屏), 明细在重试块里展开看
		const prevErr = ia.turn.querySelector(".msg-error");
		if (prevErr) prevErr.remove();
		ia.turn.appendChild(makeErrorEl(m.stopReason, m.errorMessage));
	} else {
		// 正常消息(有内容或非错误) → 连接恢复, 清空故障日志
		troubleErrors = [];
	}
	// 空回复/is-blank 判定推迟到 settleTurn(需要整回合视角)。
	scrollBottom();
}
// 回合真结束: agent_settled(pi 的 run-active 标志清零)才收; 自动重试(willRetry)
// 是同回合延续, agent_end 不收。兑底: 新 user 消息 / 会话关闭时也强制收。
// 重新打开一个已被 settle 的回合: 撤掉占位正文, 把最后一个过程块重新开口并恢复窗口态。
function dropPlaceholder(ia) {
	if (!ia.placeholder) return;
	if (ia.placeholder.bubble && ia.placeholder.bubble.parentNode) ia.placeholder.bubble.remove();
	ia.bodies = ia.bodies.filter((b) => b !== ia.placeholder);
	if (ia.body === ia.placeholder) ia.body = null;
	ia.placeholder = null;
}
function reopenTurn(ia) {
	dropPlaceholder(ia);
	const lastBox = ia.boxes[ia.boxes.length - 1] || null;
	if (lastBox) {
		lastBox.classList.remove("done");
		lastBox.classList.remove("instant"); // 续接的是实时内容, 恢复过渡动画
		lastBox.querySelectorAll(".node-slot").forEach((sl) => { sl.style.transitionDelay = ""; });
		ia.box = lastBox;
		applyWindow(lastBox);
	}
	// 末尾正好有一段正文(被切断的回答): 让它继续接下去, 而不是另起一段
	const lastBody = ia.bodies[ia.bodies.length - 1];
	if (lastBody && ia.turn.lastElementChild === lastBody.bubble) {
		lastBody.md.appendChild(lastBody.cursor);
		ia.body = lastBody;
	}
}
// 窗口态: 非展开时只露最近 PROCESS_WINDOW 个节点
function applyWindow(box) {
	const win = box.querySelector(".process-window");
	const slots = [...win.children];
	if (box.classList.contains("expanded")) slots.forEach((sl) => sl.classList.remove("evicted"));
	else slots.slice(0, Math.max(0, slots.length - PROCESS_WINDOW)).forEach((sl) => sl.classList.add("evicted"));
}
function settleTurn(instant) {
	const ia = state.currentTurn;
	if (!ia) return;
	closeBody(ia);
	const anyText = ia.bodies.some((b) => b.md.textContent.trim());
	const anyNodes = ia.boxes.some((b) => b.querySelector(".node-slot"));
	if (!anyText && !anyNodes) {
		// 整回合既无正文也无过程节点: 占位说明(除非已标为连接故障, 那里有错误条)
		if (!ia.turn.classList.contains("trouble-turn")) {
			const body = openBody(ia);
			body.cursor.remove();
			body.md.textContent = "(空回复)";
			ia.placeholder = body;
			ia.body = null; // 占位正文不算"开口的正文段", 否则后续正文会往已移除的光标位置插
		}
	}
	// 所有开口/中道过程框一并收口为一行展开按钮
	closeBox(ia, instant);
	// 实时收尾的回合记下来: 若随后还有同一条用户消息的内容(重试/重连/刷新后继续),
	// startAssistantTurn 会续接回这个回合, 而不是另起一个
	if (!instant) state.reopen = { ia, epoch: turnEpoch };
	state.currentTurn = null;
}
function addToolFromToolCall(toolCallId, name, args, parentToolCallId) {
	// 卡片已存在(如 toolcall_end 时提前创建) → 直接返回, 不得再占槽, 否则过程框里留空槽
	if (state.toolItems.has(toolCallId)) return state.toolItems.get(toolCallId);
	// 嵌套工具调用(parentToolCallId 存在) → 渲染进父卡的 .tool-nested 容器;
	// 否则进当前回合的过程框(过程节点)。
	const container = parentToolCallId ? nestedContainer(parentToolCallId) : processSlot();
	makeToolCard(toolCallId, name, args, false, false, null, null, container, true);
}
function attachToolResult(m) {
	const item = state.toolItems.get(m.toolCallId);
	if (!item) return;
	finishToolCard(item, toolResultText(m.content), m.details, m.isError);
	scrollBottom();
}
// 排队 dock: 输入区上沿的胶囊(⚡ 转向 / 📑 跟进 各一枚徽标 + 首条预览),
// 点胶囊展开浮层列出全部待执行消息。空队列整体折叠, 不占布局。
function queueBanner(steering, followUp) {
	const sArr = Array.isArray(steering) ? steering : [];
	const fArr = Array.isArray(followUp) ? followUp : [];
	state.queue = { steering: sArr, followUp: fArr };
	const dock = $("#queue-dock");
	const sum = $("#queue-pill-summary");
	const list = $("#queue-list");
	const pop = $("#queue-pop");
	const pill = $("#queue-pill");
	if (!dock || !sum || !list) return;
	if (!sArr.length && !fArr.length) {
		dock.classList.add("hidden");
		if (pop) pop.classList.remove("open");
		if (pill) pill.setAttribute("aria-expanded", "false");
		return;
	}
	dock.classList.remove("hidden");
	if (pop) pop.classList.remove("hidden"); // 老版本标记里带 hidden, 兜底去掉(否则 display:none 吞掉过渡)
	const steerSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(THEME.icons && THEME.icons.steer) || DEFAULT_THEME.icons.steer}</svg>`;
	const queueSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(THEME.icons && THEME.icons.queue) || DEFAULT_THEME.icons.queue}</svg>`;
	const chips = [];
	if (sArr.length) chips.push(`<span class="qp-badge is-steer">${steerSvg}<span>${sArr.length}</span></span>`);
	if (fArr.length) chips.push(`<span class="qp-badge is-queue">${queueSvg}<span>${fArr.length}</span></span>`);
	const headText = sArr[0] || fArr[0] || "";
	sum.innerHTML = chips.join(`<span class="qp-sep">·</span>`) + (headText ? `<span class="qp-preview">${esc(headText)}</span>` : "");
	// 浮层列表: 转向在前(会插进当前回合), 跟进在后(本轮结束后执行)
	list.innerHTML = "";
	const appendRows = (arr, kind) => {
		for (const txt of arr) {
			const row = document.createElement("div");
			row.className = "qp-item " + (kind === "steering" ? "is-steer" : "is-queue");
			row.setAttribute("role", "listitem");
			const textEl = document.createElement("span");
			textEl.className = "qp-item-text";
			textEl.textContent = txt;
			const right = document.createElement("span");
			right.className = "qp-item-right";
			const iconWrap = document.createElement("span");
			iconWrap.className = "qp-kind-icon";
			iconWrap.title = kind === "steering" ? "转向插话（优先插入当前回合）" : "跟进排队（本轮结束后执行）";
			iconWrap.innerHTML = kind === "steering" ? steerSvg : queueSvg;
			right.append(iconWrap);
			row.append(textEl, right);
			list.appendChild(row);
		}
	};
	appendRows(sArr, "steering");
	appendRows(fArr, "followUp");
}
// 胶囊点击: 展开/收起浮层(点空白处收起)
// ⚡ 转向发射反馈: 闪电图标放电 + 排队胶囊闪光
function triggerSteerLightningFx() {
	const btn = $("#btn-steer");
	if (btn) {
		btn.classList.remove("is-firing");
		void btn.offsetWidth;
		btn.classList.add("is-firing");
	}
	const pill = $("#queue-pill");
	if (pill) {
		pill.classList.remove("steer-flash");
		void pill.offsetWidth;
		pill.classList.add("steer-flash");
	}
}
function bindQueueDock() {
	const pill = $("#queue-pill");
	const pop = $("#queue-pop");
	if (!pill || !pop || pill.dataset.bound) return;
	pill.dataset.bound = "1";
	const closePop = () => {
		if (!pop.classList.contains("open")) return;
		pop.classList.remove("open");
		pill.setAttribute("aria-expanded", "false");
	};
	pill.addEventListener("click", (e) => {
		e.stopPropagation();
		const open = !pop.classList.contains("open");
		pop.classList.toggle("open", open);
		pill.setAttribute("aria-expanded", String(open));
	});
	document.addEventListener("click", (e) => {
		if (!pop.classList.contains("open")) return;
		if (e.target.closest("#queue-dock")) return;
		closePop();
	});
	chatEl().addEventListener("scroll", closePop, { passive: true });
}

// ---------------------------------------------------------------------------
// 交互协作 UI: 通用对话框 / 后台任务栏 / 计划模式 / 嵌套工具
// ---------------------------------------------------------------------------
// 通用对话框状态: 服务端 MobileUIContext 弹出, 按 id 回答案。select/confirm/input/editor 四种。
let dialogId = null;
let dialogType = null; // "select" | "confirm" | "input" | "editor" | "question"
function showUiDialog(kind, payload) {
	dialogId = payload.id;
	dialogType = kind;
	const ov = $("#pending-dialog");
	const title = ov.querySelector(".dt-text");
	const body = ov.querySelector(".dialog-body");
	const own = ov.querySelector(".dialog-own");
	own.classList.add("hidden"); // 默认藏"其他内容"输入框
	title.textContent = payload.title || "";
	body.innerHTML = "";
	if (kind === "select") {
		// PI 的 select 选项已自带 [编号选项..., "Write my own answer", "Skip question"]。
		// 渲染中文标签, 但回传原始英文 label(保持 PI 端 choice===skip/other 的匹配)。
		const localize = { "Write my own answer": "自己填写", "Write an answer": "填写回答", "Skip question": "跳过" };
		for (const label of (payload.options || [])) {
			if (label === "Write my own answer" || label === "Write an answer") {
				// "自己填写"不直接回传, 改为展开"其他内容"输入框(参考 Claude UI)。
				const b = document.createElement("button");
				b.className = "dialog-opt dialog-opt-own";
				b.innerHTML = `<span class="opt-label">其他内容</span>`;
				b.onclick = () => {
					own.classList.remove("hidden");
					const inp = own.querySelector(".dialog-own-input");
					inp.value = ""; inp.focus();
				};
				body.appendChild(b);
			} else if (label === "Skip question") {
				const b = document.createElement("button");
				b.className = "dialog-opt dialog-opt-skip";
				b.innerHTML = `<span class="opt-label">跳过</span>`;
				b.onclick = () => answerDialog("ui-select-answer", label);
				body.appendChild(b);
			} else {
				const b = document.createElement("button");
				b.className = "dialog-opt";
				b.innerHTML = `<span class="opt-label"></span>`;
				b.querySelector(".opt-label").textContent = label;
				b.onclick = () => answerDialog("ui-select-answer", label);
				body.appendChild(b);
			}
		}
		// "其他内容"发送按钮: 回传自由文本。
		own.querySelector(".dialog-own-send").onclick = () => {
			const v = own.querySelector(".dialog-own-input").value.trim();
			if (v) answerDialog("ui-select-answer", v);
		};
		own.querySelector(".dialog-own-input").addEventListener("keydown", (e) => {
			if (e.key === "Enter") own.querySelector(".dialog-own-send").click();
		});
	} else if (kind === "question") {
		// 新的 TUI 无关问答接口: 选项/多选/稍后回答/草稿。
		const selected = new Set();
		// 恢复草稿(稍后回答重开时)。
		if (payload.draft) {
			for (const idx of payload.draft.selectedOptions) selected.add(idx);
			const ownInp = own.querySelector(".dialog-own-input");
			if (payload.draft.customAnswer) { ownInp.value = payload.draft.customAnswer; own.classList.remove("hidden"); }
		}
		const opts = payload.options || [];
		for (let i = 0; i < opts.length; i++) {
			const b = document.createElement("button");
			b.className = "dialog-opt" + (payload.multiSelect ? " dialog-opt-check" : "");
			const mark = payload.multiSelect ? `<span class="check-mark">${selected.has(i) ? "☑" : "☐"}</span>` : `<span class="opt-num">${i + 1}</span>`;
			b.innerHTML = `${mark}<span class="opt-label"></span>`;
			b.querySelector(".opt-label").textContent = opts[i].label;
			if (opts[i].description) {
				const desc = document.createElement("span");
				desc.className = "opt-desc"; desc.textContent = opts[i].description;
				b.appendChild(desc);
			}
			if (payload.multiSelect) {
				b.onclick = () => {
					if (selected.has(i)) { selected.delete(i); b.querySelector(".check-mark").textContent = "☐"; }
					else { selected.add(i); b.querySelector(".check-mark").textContent = "☑"; }
				};
			} else {
				// 单选: 直接提交。
				b.onclick = () => answerQuestion({ status: "answered", answer: opts[i].label, option: i + 1 });
			}
			body.appendChild(b);
		}
		// "其他内容"(自由文本)。
		const ownBtn = document.createElement("button");
		ownBtn.className = "dialog-opt dialog-opt-own";
		ownBtn.innerHTML = `<span class="opt-label">其他内容</span>`;
		ownBtn.onclick = () => { own.classList.remove("hidden"); own.querySelector(".dialog-own-input").focus(); };
		body.appendChild(ownBtn);
		// "跳过"。
		const skipBtn = document.createElement("button");
		skipBtn.className = "dialog-opt dialog-opt-skip";
		skipBtn.innerHTML = `<span class="opt-label">跳过</span>`;
		skipBtn.onclick = () => answerQuestion({ status: "skipped" });
		body.appendChild(skipBtn);
		// "稍后回答"(仅 background 问题)。
		if (payload.canDefer) {
			const deferBtn = document.createElement("button");
			deferBtn.className = "dialog-opt dialog-opt-defer";
			deferBtn.innerHTML = `<span class="opt-label">稍后回答</span>`;
			deferBtn.onclick = () => {
				answerQuestion({
					status: "deferred",
					draft: {
						selectedOptions: [...selected],
						customAnswer: own.querySelector(".dialog-own-input").value.trim(),
						text: "",
					},
				});
			};
			body.appendChild(deferBtn);
		}
		// 多选提交按钮。
		if (payload.multiSelect) {
			const submitBtn = document.createElement("button");
			submitBtn.className = "dialog-opt dialog-opt-submit";
			submitBtn.innerHTML = `<span class="opt-label">提交</span>`;
			submitBtn.onclick = () => {
				const customAnswer = own.querySelector(".dialog-own-input").value.trim();
				answerQuestion({
					status: "answered",
					answer: customAnswer || [...selected].map((i) => opts[i].label).join(", "),
					options: [...selected].map((i) => i + 1),
					customAnswer: customAnswer || undefined,
				});
			};
			body.appendChild(submitBtn);
		}
		// "其他内容"发送按钮。
		own.querySelector(".dialog-own-send").onclick = () => {
			const v = own.querySelector(".dialog-own-input").value.trim();
			if (v) answerQuestion({ status: "answered", answer: v, customAnswer: v });
		};
		own.querySelector(".dialog-own-input").addEventListener("keydown", (e) => {
			if (e.key === "Enter") own.querySelector(".dialog-own-send").click();
		});
	} else if (kind === "confirm") {
		const row = document.createElement("div"); row.className = "dialog-actions";
		row.innerHTML = `<button class="ghost" data-v="0">否</button><button class="primary" data-v="1">是</button>`;
		row.querySelector('[data-v="0"]').onclick = () => answerDialog("ui-confirm-answer", false);
		row.querySelector('[data-v="1"]').onclick = () => answerDialog("ui-confirm-answer", true);
		body.appendChild(row);
	} else if (kind === "input") {
		const inp = document.createElement("input"); inp.className = "dialog-input"; inp.placeholder = payload.placeholder || "输入…";
		const row = document.createElement("div"); row.className = "dialog-actions";
		row.innerHTML = `<button class="ghost">取消</button><button class="primary">确定</button>`;
		row.children[0].onclick = () => answerDialog("ui-input-answer", undefined);
		row.children[1].onclick = () => answerDialog("ui-input-answer", inp.value);
		inp.addEventListener("keydown", (e) => { if (e.key === "Enter") answerDialog("ui-input-answer", inp.value); });
		body.append(inp, row);
		ov.classList.remove("hidden"); setTimeout(() => inp.focus(), 60);
		return;
	} else if (kind === "editor") {
		const ed = document.createElement("textarea"); ed.className = "dialog-editor"; ed.value = payload.prefill || "";
		const row = document.createElement("div"); row.className = "dialog-actions";
		row.innerHTML = `<button class="ghost">取消</button><button class="primary">保存</button>`;
		row.children[0].onclick = () => answerDialog("ui-editor-answer", undefined);
		row.children[1].onclick = () => answerDialog("ui-editor-answer", ed.value);
		body.append(ed, row);
	}
	ov.classList.remove("hidden");
}
function answerDialog(msgType, value) {
	if (!dialogId) return;
	try { state.ws?.send(JSON.stringify({ type: msgType, id: dialogId, value })); } catch {}
	$("#pending-dialog").classList.add("hidden");
	dialogId = null;
	dialogType = null;
}
function answerQuestion(answer) {
	if (!dialogId) return;
	try { state.ws?.send(JSON.stringify({ type: "ui-question-answer", id: dialogId, answer })); } catch {}
	$("#pending-dialog").classList.add("hidden");
	dialogId = null;
	dialogType = null;
}
// 终端栏: 渲染持久终端列表(新形状 state=open/closing/exited + commandState;
// 兼容旧服务器推的 shell-tasks 任务形状 state=running/finished)。点终端拉输出。
// 归一化终端/任务状态 → {cls(样式类), suffix(名称后缀)}。兼容两种服务器形状:
// 新: state=open/closing/exited + commandState=running/finished + exitCode/signal
// 旧: state=running/success/failed/stopped + exitCode
function terminalChip(t) {
	if (t.state === "running") return { cls: "running", suffix: " …" };
	if (t.state === "closing") return { cls: "closing", suffix: "" };
	if (t.state === "open") return { cls: t.commandState === "running" ? "running" : "idle", suffix: "" };
	if (t.state === "exited") {
		const ok = t.exitCode == null || t.exitCode === 0;
		return { cls: ok ? "success" : "failed", suffix: " · " + (t.signal != null ? "signal " + t.signal : "exit " + (t.exitCode != null ? t.exitCode : 0)) };
	}
	if (t.state === "success") return { cls: "success", suffix: t.exitCode != null ? " · " + t.exitCode : "" };
	if (t.state === "failed" || t.state === "stopped") return { cls: t.state, suffix: "" };
	return { cls: t.state || "idle", suffix: "" };
}
function renderShellBar(terminals) {
	const bar = $("#shell-bar"); const tasksEl = $("#shell-tasks");
	tasksEl.innerHTML = "";
	if (!terminals || !terminals.length) { bar.classList.add("hidden"); return; }
	bar.classList.remove("hidden");
	for (const t of terminals) {
		const { cls, suffix } = terminalChip(t);
		const el = document.createElement("button");
		el.className = "sb-task " + cls;
		el.innerHTML = `<span class="st"></span><span class="sb-name"></span>`;
		el.querySelector(".sb-name").textContent = t.name + suffix;
		el.title = (t.description || "") + (t.command ? "\n$ " + t.command : "");
		el.onclick = () => state.ws?.send(JSON.stringify({ type: "terminal-view", id: t.id }));
		tasksEl.appendChild(el);
	}
}
// 正文级板块(计划卡 / 批准标记 / 协作问答)的落点: 属于用户必须看见并审阅的内容,
// 不能塞进会收口折叠的过程框。有活动回合就落在回合内的时序位置(并收口前面的过程块),
// 回放时落在当前批次的 fragment 里, 都没有才追加到聊天流末尾。
let flowHost = null; // 回放批次容器, 仅 hRenderRange 期间非空
function flowNode(el, instant) {
	const ia = state.currentTurn;
	if (ia) {
		closeBox(ia, instant);
		ia.turn.appendChild(el);
		scrollBottom();
		return el;
	}
	if (flowHost) { flowHost.appendChild(el); return el; }
	hAppendNode(el);
	scrollBottom();
	return el;
}
// 计划卡(提出的计划/已批准的, markdown 可折叠)。计划模式状态由 #btn-plan 高亮体现, 不再在头部挂徽标
function planCard(markdown, parent, label) {
	const det = document.createElement("details");
	det.className = "plan-card"; det.open = true;
	det.innerHTML = `<summary><svg class="ic ic-tri" viewBox="0 0 20 20" width="14" height="14" style="transition:transform .15s"><path d="M7.5 5.5v9l7-4.5z" fill="currentColor" stroke="none"/></svg><span class="pc-label"></span></summary><div class="pc-body md"></div>`;
	det.querySelector(".pc-label").textContent = label || "提出的计划";
	det.querySelector(".pc-body").innerHTML = mdToHtml(markdown || "");
	if (parent) { parent.appendChild(det); return det; }
	flowNode(det);
	return det;
}
// 计划批准标记: 单行、无正文(批准后计划内容不再重复展示)
function planApprovedItem(parent, label) {
	const row = document.createElement("div");
	row.className = "plan-approved";
	const ui = (THEME.icons && THEME.icons.ui) || {};
	const d = DEFAULT_THEME.icons.ui;
	row.innerHTML = `<span class="pa-ic" data-icon="ui.toolOk">${I(ui.toolOk ?? d.toolOk, 15)}</span><span class="pa-label"></span>`;
	row.querySelector(".pa-label").textContent = label || "已批准执行";
	if (parent) parent.appendChild(row);
	else flowNode(row);
	return row;
}
// 协作问题卡: 回放 collaboration-question 自定义条目(问题 + 回答)。
function collabQuestionCard(text, parent) {
	const d = document.createElement("details");
	d.className = "compaction-card";
	d.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M7.5 5.5v9l7-4.5z" fill="currentColor" stroke="none"/></svg><span class="cc-label">协作问答</span></summary><div class="cc-body md"></div>`;
	d.querySelector(".cc-body").innerHTML = mdToHtml(text || "");
	if (parent) { parent.appendChild(d); return d; }
	flowNode(d);
	return d;
}
// 嵌套工具卡: 在父工具卡内找一个 .tool-nested 容器(没有就建), 返回它。子调用渲染进这里。
function nestedContainer(parentToolCallId) {
	const parent = state.toolItems.get(parentToolCallId);
	if (!parent || !parent.el) return undefined;
	let box = parent.el.querySelector(".tool-nested");
	if (!box) { box = document.createElement("div"); box.className = "tool-nested"; parent.el.appendChild(box); }
	return box;
}
// 终端输出卡: 点终端后服务端回 terminal-output, 渲染成可折叠卡片进聊天流。
// 状态图标跟其他工具一致: running=黄点脉冲 / success=勾勾 / failed=叉叉 / 空闲=无状态点。
function shellOutputCard(p) {
	// 状态归一化: 新形状(commandState/state+exitCode)与旧形状(state=running/success/failed/stopped)都兼容。
	let st = "idle";
	if (p.commandState === "running" || p.state === "running") st = "running";
	else if (p.commandState === "finished" || p.state === "exited" || p.state === "success" || p.state === "failed" || p.state === "stopped")
		st = (p.commandState === "finished" || p.state === "exited" || p.state === "success") && (p.exitCode == null || p.exitCode === 0) ? "ok" : "failed";
	const det = document.createElement("details");
	det.className = "tool-exec " + (st === "running" ? "running" : st === "ok" ? "ok" : st === "failed" ? "error" : "");
	const head = document.createElement("summary");
	head.className = "tool-summary";
	head.innerHTML = `${ICON.terminal}<span class="tool-label">terminal</span><span class="tool-args"></span><span class="status" role="status"></span>`;
	head.querySelector(".tool-args").textContent = p.name || p.command || "";
	const stEl = head.querySelector(".status");
	if (st === "running") paintToolStatus(stEl, "run");
	else if (st === "ok") { paintToolStatus(stEl, "ok"); stEl.setAttribute("aria-label", "success"); }
	else if (st === "failed") { paintToolStatus(stEl, "error"); stEl.setAttribute("aria-label", "exit " + (p.exitCode != null ? p.exitCode : "failed")); }
	const body = document.createElement("div");
	body.className = "tool-body";
	body.textContent = p.output || "(无输出)";
	body.style.whiteSpace = "pre-wrap";
	body.style.fontFamily = "var(--mono)";
	body.style.fontSize = "12px";
	det.append(head, body);
	hAppendNode(det);
	scrollBottom();
}

// ---------------------------------------------------------------------------
// event reducer
// ---------------------------------------------------------------------------
function onEvent(ev) {
	switch (ev.type) {
		case "agent_start": setStreaming(true); setStarState("waiting"); break; // turn 开始, 等模型首个 token → 等待(脉冲)
		case "agent_end": {
			// 本轮结束。若 pi 预告要自动重试(willRetry), 保持停止键 + 等待脉冲,
			// 让重试间隙(报错→下一次重试)也能点停止; 不重试才归位。
			state.activeTools.clear();
			if (!ev.willRetry) { setStreaming(false); setStarState("idle"); }
			else setStarState("waiting");
			state.suppressUserEcho = false; // 兜底: 本轮结束仍未消费的抑制位清零
			state.suppressUserEchoText = null;
			break;
		}
		case "agent_settled": settleTurn(); state.activeTools.clear(); setStreaming(false); setStarState("idle"); break; // pi's true end-of-turn signal (run-active flag cleared)
		case "message_start": {
			const m = ev.message;
			if (m.role === "user") {
				// 去重: 若这是 sendText 已乐观渲染的那条(回显), 跳过, 避免同一条出现两次。
				// 必须按文本指纹判定: 排队消息(转向/跟进)真实投递时也会走到这里, 若无脑吞掉,
				// 用户卡片就永远不出现 —— 那正是"只有真发给 AI 才出卡片"要保证的事。
				const incoming = userText(m.content);
				if (state.suppressUserEcho) {
					const pending = state.suppressUserEchoText || "";
					const parsed = splitUploadNotes(incoming).text;
					const same = !pending || parsed === pending || incoming.startsWith(pending);
					state.suppressUserEcho = false;
					state.suppressUserEchoText = null;
					if (same) break; // 自己那条的回显 → 跳过
				}
				addUserItem(incoming, undefined, userImages(m.content));
			}
			else if (m.role === "assistant") {
			if (state.currentTurn) advancePartOffset(state.currentTurn); // 工具循环内的下一条消息: 索引基准抬升
			startAssistantTurn();
		}
			else if (m.role === "toolResult") attachToolResult(m);
			else if (m.role === "bashExecution") bashItem(m);
			else if (m.role === "custom") customItem(m.customType, userText(m.content));
			break;
		}
		case "message_update": {
			const ae = ev.assistantMessageEvent;
			if (!ae) break;
			if ((ae.type === "text_delta" || ae.type === "thinking_delta" || ae.type === "toolcall_end") && !state.currentTurn) startAssistantTurn();
			if (ae.type === "text_delta") { assistantAppend(ae.contentIndex, "text", ae.delta); setStarState("generating"); }
			else if (ae.type === "thinking_start") setStarState("thinking");
			else if (ae.type === "thinking_delta") { assistantAppend(ae.contentIndex, "thinking", ae.delta); setStarState("thinking"); }
			else if (ae.type === "toolcall_end") { addToolFromToolCall(ae.toolCall.id, ae.toolCall.name, ae.toolCall.arguments, ae.toolCall.parentToolCallId); setStarState("tool"); }
			break;
		}
		case "message_end": {
			const m = ev.message;
			if (m.role === "assistant") finishAssistant(m);
			else if (m.role === "toolResult") attachToolResult(m);
			break;
		}
		case "tool_execution_start": state.activeTools.add(ev.toolCallId); addToolFromToolCall(ev.toolCallId, ev.toolName, ev.args, ev.parentToolCallId); setStarState("tool"); break;
		case "tool_execution_update": {
			let item = state.toolItems.get(ev.toolCallId);
			if (!item) item = makeToolCard(ev.toolCallId, ev.toolName, ev.args, false, false, null, null, processSlot(), true);
			const pr = ev.partialResult;
			if (pr) {
				const t = typeof pr === "string" ? pr : Array.isArray(pr?.content) ? toolResultText(pr.content) : "";
				if (t) {
					const target = item.outEl || item.bodyEl;
					target.textContent = t;
					attachLongToggle(item.bodyEl);
					scrollBottom();
				}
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
			state.activeTools.delete(ev.toolCallId);
			setStarState(state.activeTools.size ? "tool" : "waiting");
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
			if (ev.result?.summary) compactionCard(ev.result.summary, ev.result.tokensBefore ? fmtTokens(ev.result.tokensBefore) + " tokens" : "", "上下文压缩", sessionSlot());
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
			if (seq.length) {
				// 明细默认展开: 报错列表必须一眼可见, 点一下才收起(不是点开才出现)
				const bd = document.createElement("div");
				bd.className = "retry-breakdown";
				summary.classList.add("open");
				summary.setAttribute("aria-expanded", "true");
				summary.addEventListener("click", () => {
					bd.hidden = !bd.hidden;
					summary.classList.toggle("open", !bd.hidden);
					summary.setAttribute("aria-expanded", String(!bd.hidden));
				});
				d.appendChild(bd);
				fillRetryBreakdown(d);
			}
			collapseTrouble("retry", d);
			appendFlowEl(d);
			break;
		}
		// 重试成功不再插一条"✓ 重试成功"系统提示(用户明确不要); 只有失败才需要报出来
		case "auto_retry_end": if (!ev.success) sysItem("x", "重试失败：" + (ev.finalError || ""), "warn"); break;
		case "summarization_retry_scheduled": sysItem("refresh", `摘要重试 ${ev.attempt}/${ev.maxAttempts}…`, "warn"); break;
		case "summarization_retry_attempt_start": sysItem("refresh", "正在重试摘要生成…", "warn"); break;
		case "summarization_retry_finished": break; // 重试序列结束(成败由 branch_summary/compaction_end 事件承载), 仅清等待态
		case "entry_appended": {
			const e = ev.entry;
			if (e.type === "custom_message" && e.display) customItem(e.customType, userText(e.content));
			else if (e.type === "label" && e.label) sysItem("pin", e.label, "label-pin");
			else if (e.type === "model_change") sysItem(null, "模型 → " + e.provider + "/" + e.modelId);
			else if (e.type === "thinking_level_change") { /* 思考级别切换不进聊天流, effort 图标已表达 */ }
			else if (e.type === "compaction") compactionCard(e.summary, e.tokensBefore ? fmtTokens(e.tokensBefore) + " tokens" : "", "上下文压缩", sessionSlot()); // 兜底: 若未来 pi 为压缩条目发 entry_appended, 也走卡片
			else if (e.type === "branch_summary") compactionCard(e.summary, "", "分支摘要", sessionSlot());
			break;
		}
		case "session_info_changed": state.sessionName = ev.name; if (ev.name) state.sessionTitle = ev.name;
		if (renamePending && ev.name === renamePending) { toast("已改名为「" + ev.name + "」"); renamePending = null; }
		updateHeader(); break;		case "thinking_level_changed": state.thinkingLevel = ev.level; updateHeader(); syncEffort(); break;
	}
}

// 思考级别切换不进聊天流: effort 图标已表达当前级别
// ---------------------------------------------------------------------------
// header / streaming state
// ---------------------------------------------------------------------------
let devReloadPending = false;
function setStreaming(on) {
	state.streaming = on;
	// 回合结束: 若之前有被推迟的 DEV 刷新, 补一次
	if (!on && devReloadPending) { devReloadPending = false; setTimeout(() => location.reload(), 300); }
	syncSendButton();
}
// 发送按钮统一 busy 语义: bashRunning / streaming / compacting 三者任一为真即"停止"态。
// 压缩也是一种"进行中"——压缩中按钮变停止, 点它发 abort(服务器 abort 处理器兼顾 abortCompaction)。
function syncSendReady() {
	const send = $("#btn-send");
	if (!send) return;
	const inp = $("#chat-input");
	const hasText = !!(inp && inp.value.trim().length > 0);
	const hasFiles = !!(state.pendingFiles && state.pendingFiles.length > 0);
	const busy = !!(state.bashRunning || state.streaming || state.compacting);
	send.classList.toggle("ready", !busy && (hasText || hasFiles));
}
function syncSendButton() {
	const busy = state.bashRunning || state.streaming || state.compacting;
	const send = $("#btn-send");
	send.innerHTML = busy ? I(THEME.icons.stop, 22) : I(THEME.icons.send, 22);
	send.className = "send-btn" + (busy ? " is-stop" : "");
	const label = state.bashRunning ? "停止指令" : state.streaming ? "停止生成" : state.compacting ? "取消压缩" : "发送";
	send.setAttribute("aria-label", label);
	send.title = label;
	$("#screen-chat").classList.toggle("streaming", state.streaming || state.compacting);
	syncSendReady();
	syncAdvBar();
}

// 从 WS 处理器抽出, 让确定性测试走同一条 bash_start 路径(置位 bashRunning + 建 live item)。
function onBashStart(p) {
	state.bashRunning = true;
	// bang 指令先于模型消息到达: 没有活动回合就先建, bash 卡才能进本回合的过程框
	if (!state.currentTurn) startAssistantTurn();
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
const STAR_TO_PI = { idle: "space", waiting: "loading", thinking: "thinking", generating: "loading", tool: "tool" };

// 呼吸π核引擎: 参数阻尼插值, 任意两态切换无缝过渡, 静止态自动休眠。
// 直接操作 HTML 里已有的 <g>/<path>/<circle>, 不重建 DOM(规格书铁律)。
const piIcon = (function () {
	const btn = $("#chat-fab");
	const svg = btn && btn.querySelector("svg");
	const g = svg && svg.querySelector("g");
	const dot = svg && svg.querySelector(".pi-spark");
	// A theme may draw π with polygons or other SVG primitives, without any path.
	if (!g) return { setState() {}, state: () => "space", cur: () => ({}) };
	const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
	let state = "space";
	let cur = { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 };
	let rafId = null, lastTs = null, time = 0;
	const DEFAULT_DAMP = 12; // ~0.25-0.35s 丝滑收敛
	function getDamp() {
		const pm = typeof THEME !== "undefined" && THEME && THEME.piMotion;
		return (pm && typeof pm.damp === "number" && pm.damp > 0) ? pm.damp : DEFAULT_DAMP;
	}
	function defaultTarget(st, t) {
		if (st === "thinking") { const s = Math.sin(t * 3.6); return { sx: 1 + s * 0.16, sy: 1 - s * 0.14, rot: 0, lw: 4.6, spark: 0 }; }
		if (st === "tool") { const p = t * 5.2; return { sx: 1, sy: 1, rot: Math.sin(p) * 0.16, lw: 4.6, spark: 0.5 - 0.5 * Math.cos(p) }; }
		if (st === "loading") { return { sx: 1, sy: 1, rot: 0, lw: 4.6 + Math.sin(t * 5.5) * 1.4, spark: 0 }; }
		return { sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 }; // space
	}
	function target(t) {
		const pm = typeof THEME !== "undefined" && THEME && THEME.piMotion;
		const customFn = pm && pm.states && typeof pm.states[state] === "function" ? pm.states[state] : null;
		if (customFn) {
			const res = customFn(t, defaultTarget(state, t));
			if (res && typeof res === "object") return Object.assign({ sx: 1, sy: 1, rot: 0, lw: 4.6, spark: 0 }, res);
		}
		return defaultTarget(state, t);
	}
	function render() {
		const deg = (cur.rot * 180) / Math.PI;
		g.setAttribute("transform", `translate(24 25) rotate(${deg.toFixed(3)}) scale(${cur.sx.toFixed(4)} ${cur.sy.toFixed(4)}) translate(-24 -25)`);
		const activePath = g.querySelector("[data-pi-stroke]") || g.querySelector("path");
		if (activePath && !activePath.hasAttribute("data-fixed-stroke")) activePath.setAttribute("stroke-width", cur.lw.toFixed(3));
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
		const alpha = 1 - Math.exp(-getDamp() * dt); // 帧率无关指数阻尼（支持主题插件覆写 piMotion.damp）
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
	let tapTimer = null;
	function triggerClick() {
		if (btn) {
			btn.classList.remove("pi-tap");
			void btn.offsetWidth;
			btn.classList.add("pi-tap");
			clearTimeout(tapTimer);
			tapTimer = setTimeout(() => btn.classList.remove("pi-tap"), 460);
		}
		if (reduced) return;
		const pm = typeof THEME !== "undefined" && THEME && THEME.piMotion;
		const customClick = (pm && typeof pm.onClick === "function" ? pm.onClick : (pm && pm.states && typeof pm.states.onClick === "function" ? pm.states.onClick : null));
		const impulse = customClick ? customClick(cur, state) : { sx: 1.24, sy: 0.78, rot: -0.1, lw: 5.4, spark: 1.0 };
		if (impulse && typeof impulse === "object") Object.assign(cur, impulse);
		render();
		startLoop();
	}
	if (btn) btn.addEventListener("click", triggerClick);
	render(); // 初始静止 π
	return { setState, triggerClick, state: () => state, cur: () => cur };
})();

function setStarState(s) {
	if (state.activeTools.size && s !== "idle") s = "tool";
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
	// 头部只放会话名; 模型/权限/终端挪到输入区工具排(renderComposerTools)
	$("#chat-title").textContent = state.sessionTitle || "新会话";
	renderComposerTools();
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
	const isQueued = !!state.streaming; // 运行中发送 = 排队(转向或跟进), 此时不进聊天流
	const isSteer = queue !== "followUp" && isQueued; // 转向插话(⚡)
	if (files.length) msg.files = files.map((f) => ({ name: f.name, data: f.data, mime: f.mime, isImage: f.isImage }));
	state.ws.send(JSON.stringify(msg));
	// 排队中(运行中发起的转向/跟进)不渲染气泡: 它还没被 pi 消费, 先在 queue dock 里等着;
	// 等 pi 真正把它作为 user 消息发回来(message_start)时再落到聊天流, 位置才是真实的。
	// bang(!/!!)走 bash 卡, 不出气泡。非排队时乐观渲染, 并用 suppressUserEcho 抵消回显。
	if (isQueued) { /* 只进 dock, 不渲染 */ }
	else if (!bang) {
		const imgs = files.filter((f) => f.isImage).map((f) => ({ data: f.data, mimeType: f.mime }));
		const fls = files.filter((f) => !f.isImage).map((f) => f.name);
		addUserItem(text, null, imgs.length ? imgs : undefined, fls.length ? fls : undefined);
		state.suppressUserEcho = true;
		state.suppressUserEchoText = text; // 指纹: 只有匹配这条的回显才跳过
	}
	if (isSteer) triggerSteerLightningFx(); // ⚡ 给出"已经插进去了"的即时反馈
	if (!bang) setStarState("waiting"); // 普通模型提示: 按下即等待(脉冲), 覆盖发送→agent_start 的间隙; !/!! 指令走 bash_start→tool
	state.bangMode = 0;
	syncBangUI();
	input().value = ""; syncSendReady();
	clearDraft();
	autosize();
	input().focus();
	state.pendingFiles = [];
	renderAttachPreview(); // 清掉待发附件缩略图
}
input().addEventListener("input", autosize);
// 草稿持久化: 按会话隔离, 存 IndexedDB(drafts store) —— 文字 + 附件(图片/文件 base64)。
// 刷新/重进/切屏不丢失; 发送后清空; 切会话时旧会话草稿落盘、新会话草稿恢复。
const DRAFT_KEY = "pi-draft"; // 旧全局键, 清掉以免残留
function draftKey() { return state.sessionFile || "__global__"; }
function draftPut(rec) {
	try {
		cacheDb().then((db) => new Promise((res) => {
			const tx = db.transaction(DRAFT_STORE, "readwrite");
			tx.objectStore(DRAFT_STORE).put(rec);
			tx.oncomplete = () => res(); tx.onerror = () => res();
		})).catch(() => {});
	} catch {}
}
function saveDraft() {
	const text = input().value;
	const files = (state.pendingFiles || []).map((f) => ({ name: f.name, data: f.data, mime: f.mime, isImage: f.isImage }));
	if (!text && !files.length) { clearDraft(); return; }
	draftPut({ sessionFile: draftKey(), text, files, at: Date.now() });
}
function clearDraft() {
	try {
		cacheDb().then((db) => new Promise((res) => {
			const tx = db.transaction(DRAFT_STORE, "readwrite");
			tx.objectStore(DRAFT_STORE).delete(draftKey());
			tx.oncomplete = () => res(); tx.onerror = () => res();
		})).catch(() => {});
	} catch {}
	try { localStorage.removeItem(DRAFT_KEY); } catch {}
}
async function restoreDraft(sessionFile) {
	const key = sessionFile || "__global__";
	try {
		const db = await cacheDb();
		const rec = await new Promise((res) => {
			const r = db.transaction(DRAFT_STORE, "readonly").objectStore(DRAFT_STORE).get(key);
			r.onsuccess = () => res(r.result || null); r.onerror = () => res(null);
		});
		if (!rec) { input().value = ""; syncSendReady(); autosize(); state.pendingFiles = []; renderAttachPreview(); return; }
		input().value = rec.text || "";
		autosize();
		state.pendingFiles = (rec.files || []).map((f) => ({
			name: f.name, data: f.data, mime: f.mime, isImage: f.isImage,
			preview: f.isImage ? `data:${f.mime};base64,${f.data}` : null,
		}));
		renderAttachPreview();
	} catch {}
}
input().addEventListener("input", saveDraft);
// 兑底: 页面隐藏/卸载前再存一次, 防最后一次输入没触发 input 就丢了
window.addEventListener("pagehide", saveDraft);
window.addEventListener("visibilitychange", () => { if (document.hidden) saveDraft(); });
// Enter = 换行；发送只走按钮（发送/转向/跟进）
// 感叹号三态切换：普通 → !（喂模型）→ !!（只记日志）→ 普通；状态只在按钮上，不往输入框里写字符
// 手机上点按钮会让焦点离开输入框、软键盘收起——点完后把焦点和光标位置还给输入框
const bangBtn = () => $("#btn-bang");
let caret = { s: 0, e: 0 };
const trackCaret = () => { const t = input(); caret = { s: t.selectionStart ?? 0, e: t.selectionEnd ?? 0 }; };
input().addEventListener("input", () => { trackCaret(); syncSendReady(); });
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
	const inp = input();
	b.classList.toggle("mode-0", n === 0);
	b.classList.toggle("mode-1", n === 1);
	b.classList.toggle("mode-2", n === 2);
	inp.classList.toggle("cmd-1", n === 1);
	inp.classList.toggle("cmd-2", n === 2);
	inp.removeAttribute("placeholder");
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
	syncSendReady();
	const box = document.getElementById("attach-preview");
	if (!box) return;
	if (!state.pendingFiles.length) { box.hidden = true; box.innerHTML = ""; return; }
	box.hidden = false;
	box.innerHTML = "";
	state.pendingFiles.forEach((f, i) => {
		const chip = document.createElement("div");
		chip.className = "attach-chip";
		if (f.isImage && f.preview) { const im = document.createElement("img"); im.src = f.preview; im.alt = f.name; chip.appendChild(im); }
		else { chip.insertAdjacentHTML("beforeend", fileIcon(f.name)); } // 类型图标(与上传芯片/AI发送一致), 不再用通用 📄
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
// 桌面端: Ctrl+V 直接把剪贴板里的图片/文件粘进输入框(走同一条 handleFilesChosen 分流)。
// 只拦有文件项的粘贴, 纯文本粘贴不受影响(仍正常粘进输入框)。
input().addEventListener("paste", (e) => {
	const items = e.clipboardData && e.clipboardData.items;
	if (!items) return;
	const files = [];
	for (const it of items) {
		if (it.kind === "file") { const f = it.getAsFile(); if (f) files.push(f); }
	}
	if (files.length) {
		e.preventDefault();
		handleFilesChosen(files, null);
	}
});
// 桌面端: 把文件直接拖进页面即可挂到输入框(手机触屏无此交互)。
// 必须 preventDefault, 否则浏览器会导航去打开拖进来的文件, 看起来就是"拖了没反应"。
{
	const veil = document.getElementById("drop-veil");
	let depth = 0;
	const hasFiles = (e) => {
		const t = e.dataTransfer && e.dataTransfer.types;
		return !!t && Array.prototype.indexOf.call(t, "Files") >= 0;
	};
	const show = (on) => { if (veil) veil.hidden = !on; };
	window.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; show(true); });
	window.addEventListener("dragover", (e) => {
		if (!hasFiles(e)) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
		show(true);
	});
	window.addEventListener("dragleave", (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) show(false); });
	window.addEventListener("drop", (e) => {
		if (!hasFiles(e)) return;
		e.preventDefault();
		depth = 0; show(false);
		handleFilesChosen(e.dataTransfer.files, null);
	});
}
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
	syncAdvBar();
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
	syncAdvBar();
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
const planBtnEl = $("#btn-plan");
if (planBtnEl) planBtnEl.onclick = () => {
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) { toast("未连接", "error"); return; }
	const b = planBtnEl;
	b.classList.remove("pulse"); void b.offsetWidth; b.classList.add("pulse");
	state.ws.send(JSON.stringify({ type: "plan-mode" }));
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#menu-overlay").classList.add("hidden"); });

// ---------------------------------------------------------------------------
// menu
// ---------------------------------------------------------------------------
// ---- 输入区工具排: 模型+思考浮动菜单 / 权限 chips / 终端弹出菜单 ----
// 思考级别镜像 pi getSupportedThinkingLevels: 非 reasoning 只 off; xhigh/max 必须在 thinkingLevelMap 里显式列出才显; map 里 null 剔除; 其余档默认显。
// 这样 35B(无 map) 不会显出 xhigh/max(点了会被 pi clamp 回 high, 看似无反应)。
function supportedThinkingLevels(m) {
	if (!m || m.reasoning === false) return ["off"];
	const map = m.thinkingLevelMap || {};
	const lvs = THINKING_LEVELS.filter((lv) => {
		const mapped = map[lv];
		if (mapped === null) return false;
		if (lv === "xhigh" || lv === "max") return mapped !== undefined;
		return true;
	});
	return lvs.length ? lvs : ["off"];
}
// 工具排总渲染: 模型按钮标签 + 权限 chips + 模型浮动菜单 + 终端角标。由 updateHeader 驱动。
// 旧壳兜底: 若手机拿到的 index.html 还是旧的(无工具排), 由 app.js 动态补建, 保证新 app.js 总能渲染这排
const COMPOSER_TOOLS_HTML = `
<div class="composer-tools">
	<div class="ct-cell">
		<button id="btn-terminals" class="ct-btn" aria-label="持久终端" title="持久终端">
			<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5.5 7.5 4.5 4.5-4.5 4.5"/><path d="M12.5 16.5h6"/></svg>
			<span id="term-badge" class="ct-badge hidden">0</span>
		</button>
		<div id="term-menu" class="ct-pop ct-pop-term hidden" role="menu" aria-label="持久终端"></div>
	</div>
	<div class="ct-cell">
		<button id="btn-perm" class="ct-btn ct-perm-btn" aria-label="权限模式" title="权限模式">
			<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.2-7 9.5-4-1.3-7-4.9-7-9.5V6z"/></svg>
			<span id="perm-btn-label" class="ct-perm-label">询问</span>
		</button>
		<div id="perm-pop" class="ct-pop ct-pop-perm hidden" role="menu" aria-label="权限模式"></div>
	</div>
	<div class="ct-cell ct-model-cell">
		<button id="btn-model" class="ct-btn ct-model-btn" aria-label="模型与思考级别" title="模型与思考级别">
			<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/></svg>
			<span id="model-vendor-mark" class="m-vendor pv" hidden aria-hidden="true"></span>
			<span id="model-btn-label" class="ct-model-label">模型</span>
		</button>
		<div id="model-pop" class="ct-pop ct-pop-model hidden" role="menu" aria-label="模型">
			<div class="mp-title">模型</div>
			<div id="mp-models" class="menu-models"></div>
		</div>
	</div>
	<div class="ct-cell ct-think-cell">
		<button id="btn-think" class="ct-btn ct-think-btn" type="button" title="思考强度">
			<span id="think-btn-label" class="ct-think-label"></span>
		</button>
		<div id="think-pop" class="ct-pop ct-pop-think hidden" role="menu" aria-label="思考强度"></div>
	</div>
</div>`;
let ctBound = false;
function ensureComposerTools() {
	if (document.querySelector(".composer-tools")) return; // 静态行已存在
	const footer = document.querySelector("#screen-chat footer");
	if (!footer) return;
	footer.insertAdjacentHTML("beforeend", COMPOSER_TOOLS_HTML);
}
function bindComposerTools() {
	if (ctBound) return;
	ctBound = true;
	ensureComposerTools(); // 确保工具行存在(静态或动态注入), 避免绑定到 null
	// 模型按钮: 弹/收浮动小菜单(模型+思考级别)
	$("#btn-model").onclick = () => {
		const willOpen = $("#model-pop").classList.contains("hidden");
		closeCtPops(willOpen ? "#model-pop" : null);
		if (willOpen) {
			renderModelPop(true);
			$("#model-pop").classList.remove("hidden");
			if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: "model-catalog" }));
		}
	};
	$("#btn-think").onclick = () => {
		const willOpen = $("#think-pop").classList.contains("hidden");
		closeCtPops(willOpen ? "#think-pop" : null);
		if (willOpen) { renderThinkPop(); $("#think-pop").classList.remove("hidden"); }
	};
	// 终端按钮: 打开后台终端弹层(列表页); 老的首层菜单不再使用
	$("#btn-terminals").onclick = () => {
		closeCtPops(null);
		openTerminalModal();
	};
	// 权限按钮: 点开展开菜单选择权限模式
	$("#btn-perm").onclick = () => {
		const willOpen = $("#perm-pop").classList.contains("hidden");
		closeCtPops(willOpen ? "#perm-pop" : null);
		if (willOpen) { renderPermPop(); $("#perm-pop").classList.remove("hidden"); }
	};
	// 点工具排以外收掉所有浮动菜单
	document.addEventListener("click", (e) => {
		if (e.target.closest(".ct-cell")) return;
		closeCtPops(null);
	});
}
function renderComposerTools() {
	ensureComposerTools();
	bindComposerTools();
	const m = state.model;
	$("#model-btn-label").textContent = m ? (m.name || m.id) : "模型";
	const modelLabel = m ? `模型：${m.name || m.id}` : "选择模型";
	$("#btn-model").title = modelLabel;
	$("#btn-model").setAttribute("aria-label", modelLabel);
	// 模型按钮上的厂家标识: 官方 PNG 换掉通用芯片, 主题线稿仍走 svg
	const vk = modelVendorKey(m);
	const vmark = $("#model-vendor-mark");
	const vsvg = $("#btn-model").querySelector("svg");
	const vasset = !vendorThemedInner(vk || "") && vk && PROVIDER_MARKS[vk];
	if (vmark) {
		vmark.hidden = !vasset;
		if (vasset) vmark.style.setProperty("--pv", `url('icons/providers/${vasset}-96.png')`);
	}
	if (vsvg) vsvg.style.display = vasset ? "none" : "";
	if (!vasset) {
		const inner = (vk && ((THEME.icons.models || {})[vk])) || null;
		if (vsvg) vsvg.innerHTML = inner || THEME.icons.model;
		$("#btn-model").classList.toggle("has-vendor", !!inner);
	}
	$("#think-btn-label").textContent = state.thinkingLevel || "off";
	// 权限为单按钮（三态独立图标 + 叠层切换动效），点开展开菜单选择
	const permShort = { strict: "严格", ask: "询问", allow: "放行" };
	const pMode = state.permissionMode || "ask";
	$("#perm-btn-label").textContent = permShort[pMode] || "权限";
	const permBtn = $("#btn-perm");
	permBtn.classList.toggle("perm-strict", pMode === "strict");
	permBtn.classList.toggle("perm-ask", pMode === "ask");
	permBtn.classList.toggle("perm-allow", pMode === "allow");
	permBtn.setAttribute("aria-label", `权限模式：${$("#perm-btn-label").textContent}`);
	syncPermIcon();
	renderModelPop();
	renderThinkPop();
	updateTermBadge();
	syncEffort();
}
// 收掉所有浮动小菜单(except 为要保留打开的那个)
function closeCtPops(except) {
	for (const id of ["#model-pop", "#term-menu", "#perm-pop", "#think-pop"]) {
		if (id !== except) $(id)?.classList.add("hidden");
	}
}
// 权限菜单: 三档单选, 点即切换并收起
function getPermModeInner(mode) {
	const pm = (THEME.icons && THEME.icons.permModes) || {};
	const defPm = DEFAULT_THEME.icons.permModes || {};
	return pm[mode] || defPm[mode] || THEME.icons.perm || DEFAULT_THEME.icons.perm;
}
function syncPermIcon(rebuild = false) {
	const host = $("#perm-icon");
	if (!host) return;
	const cur = (themeStateReady && state.permissionMode) || "ask";
	if (rebuild || host.childElementCount !== PERM_MODES.length) {
		host.innerHTML = PERM_MODES.map((m) =>
			`<svg data-pm="${m}" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${getPermModeInner(m)}</svg>`
		).join("");
	}
	for (const svg of host.querySelectorAll("svg[data-pm]")) {
		svg.classList.toggle("on", svg.dataset.pm === cur);
	}
}
function syncAdvBar() {
	const bar = $("#composer-adv");
	if (!bar || !themeStateReady) return;
	const streaming = !!(state.streaming || state.compacting);
	const drift = !!$("#btn-refresh")?.classList.contains("drift");
	const highCtx = !!(state.contextUsage && state.contextUsage.percent >= 70);
	const showCompact = !!(state.compacting || highCtx);
	$("#btn-refresh")?.classList.toggle("cond-on", drift);
	$("#btn-compact")?.classList.toggle("cond-on", showCompact);
	$("#btn-steer")?.classList.toggle("cond-on", streaming);
	$("#btn-queue")?.classList.toggle("cond-on", streaming);
	bar.classList.toggle("open", drift || showCompact || streaming);
}
function renderPermPop() {
	const box = $("#perm-pop");
	box.innerHTML = "";
	const grid = document.createElement("div");
	grid.className = "perm-grid";
	for (const [mode, label] of [["strict", "严格"], ["ask", "询问"], ["allow", "全放行"]]) {
		const active = state.permissionMode === mode;
		const b = document.createElement("button");
		b.type = "button";
		b.className = "perm-tile perm-opt-" + mode + (active ? " active" : "");
		b.setAttribute("role", "menuitemradio");
		b.setAttribute("aria-checked", active ? "true" : "false");
		b.innerHTML = `<span class="perm-tile-ic">${I(getPermModeInner(mode), 22)}</span><span class="perm-tile-label"></span>`;
		b.querySelector(".perm-tile-label").textContent = label;
		b.onclick = () => {
			state.permissionMode = mode;
			state.ws?.send(JSON.stringify({ type: "permission-mode", mode }));
			$("#perm-pop").classList.add("hidden");
			renderComposerTools();
		};
		grid.appendChild(b);
	}
	box.appendChild(grid);
}
let renderedModelList;
function renderModelPop(reopen = false) {
	const listBox = $("#mp-models");
	const currentVendor = modelVendorKey(state.model) || "";
	const signature = JSON.stringify(state.models.map(m => [m.provider, m.id, m.name, modelVendorKey(m)]));
	const isActive = (provider, id) => state.model?.provider === provider && state.model?.id === id;
	const applySelection = (button, active) => {
		button.classList.toggle("active", active);
		button.setAttribute("aria-pressed", String(active));
		button.querySelector(".m-check").textContent = active ? "✓" : "";
	};
	if (renderedModelList?.signature === signature && renderedModelList.theme === THEME) {
		for (const button of listBox.querySelectorAll(".model-row")) applySelection(button, isActive(button.dataset.provider, button.dataset.modelId));
		if (reopen) for (const group of listBox.children) if (group.dataset.vendor === currentVendor) group.open = true;
		return;
	}
	const folded = new Map([...listBox.children].map(group => [group.dataset.vendor, group.open]));
	const pop = $("#model-pop");
	const scrollTop = pop.scrollTop;
	renderedModelList = { signature, theme: THEME };
	listBox.replaceChildren();
	const groups = [];
	const byKey = new Map();
	for (const m of state.models || []) {
		const k = modelVendorKey(m);
		if (!byKey.has(k)) { const g = { key: k, models: [] }; byKey.set(k, g); groups.push(g); }
		byKey.get(k).models.push(m);
	}
	for (const g of groups) {
		const det = document.createElement("details");
		det.className = "mp-vendor-group";
		det.dataset.vendor = g.key || "";
		det.open = (reopen && det.dataset.vendor === currentVendor) || (folded.get(det.dataset.vendor) ?? det.dataset.vendor === currentVendor);
		const label = g.key ? (VENDOR_LABEL[g.key] || g.key) : "其他";
		det.innerHTML = `<summary>${vendorIconHtml(g.key)}<span class="mp-group-label"></span><span class="mp-count">${g.models.length}</span></summary><div class="mp-model-list"></div>`;
		det.querySelector(".mp-group-label").textContent = label;
		const modelList = det.querySelector(".mp-model-list");
		for (const m of g.models) {
			const b = document.createElement("button");
			b.className = "model-row";
			b.dataset.provider = m.provider;
			b.dataset.modelId = m.id;
			b.innerHTML = `${vendorIconHtml(modelVendorKey(m))}<span class="m-name"></span><span class="m-check" aria-hidden="true"></span>`;
			applySelection(b, isActive(m.provider, m.id));
			b.querySelector(".m-name").textContent = m.name || m.id;
			b.onclick = () => {
				if (state.ws?.readyState !== WebSocket.OPEN) return toast("未连接", "error");
				state.ws.send(JSON.stringify({ type: "model", provider: m.provider, id: m.id }));
			};
			modelList.appendChild(b);
		}
		listBox.appendChild(det);
	}
	pop.scrollTop = scrollTop;
}
function curModelFull() {
	const m = state.model;
	if (!m) return null;
	return (state.models || []).find((x) => x.provider === m.provider && x.id === m.id) || m;
}

// 官方厂家标识: 单色 PNG(512 原始稿裁边后重采样到 96), 用 CSS mask 以 currentColor 上色,
// 因此昼/夜主题与选中态(强调色)自动跟随, 不需要两套图。键 = 厂家键, 值 = 文件名(不含后缀)。
const PROVIDER_MARKS = {
	openai: "openai", anthropic: "anthropic", google: "gemini", deepseek: "deepseek",
	kimi: "moonshot", minimax: "minimax", qwen: "qwen", glm: "zhipu", hunyuan: "hunyuan", meta: "meta",
};
// 主题若显式改写了某厂家的线稿, 就尊重主题; 否则用官方 PNG 标识
function vendorThemedInner(key) {
	const inner = (THEME.icons.models || {})[key];
	return inner && inner !== DEFAULT_THEME.icons.models[key] ? inner : null;
}
const vendorSvgHtml = (inner) => `<span class="m-vendor"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${inner}</svg></span>`;
// 厂家标识 HTML: 主题覆盖 → 官方 PNG → 内置线稿兜底 → 都没有则不显示
function vendorIconHtml(key) {
	if (!key) return "";
	const themed = vendorThemedInner(key);
	if (themed) return vendorSvgHtml(themed);
	const asset = PROVIDER_MARKS[key];
	if (asset) return `<span class="m-vendor pv" style="--pv:url('icons/providers/${asset}-96.png')" aria-hidden="true"></span>`;
	const inner = (THEME.icons.models || {})[key];
	return inner ? vendorSvgHtml(inner) : "";
}
// 模型厂家识别: provider/id/name 关键字 → 厂家键(供 vendorIconHtml / 分组用); 未命中返回 null
const VENDOR_RULES = [
	["openai", ["openai", "gpt-", "o1", "o3", "o4", "chatgpt", "dall-e", "whisper"]],
	["anthropic", ["anthropic", "claude"]],
	["google", ["google", "gemini", "bard", "gemma"]],
	["deepseek", ["deepseek", "r1", "v3"]],
	["kimi", ["kimi", "moonshot"]],
	["nvidia", ["nvidia"]],
	["perplexity", ["perplexity", "pplx"]],
	["minimax", ["minimax", "abab"]],
	["hunyuan", ["hunyuan", "混元", "tencent"]],
	["meta", ["meta", "llama"]],
	["qwen", ["qwen", "tongyi", "通义"]],
	["glm", ["glm", "zhipu", "智谱", "chatglm"]],
];
function modelVendorKey(m) {
	if (!m) return null;
	const map = (THEME.icons && THEME.icons.models) || {};
	const known = (v) => !!map[v] || !!PROVIDER_MARKS[v];
	const prov = (m.provider || "").toLowerCase();
	const idn = (m.id || "").toLowerCase();
	const nam = (m.name || "").toLowerCase();
	for (const [vendor, kws] of VENDOR_RULES) {
		if (!known(vendor)) continue;
		if (kws.some((k) => idn.includes(k)) || kws.some((k) => nam.includes(k))) return vendor;
	}
	for (const [vendor, kws] of VENDOR_RULES) {
		if (!known(vendor)) continue;
		if (kws.some((k) => prov.includes(k))) return vendor;
	}
	return null;
}
const VENDOR_LABEL = { openai: "OpenAI", anthropic: "Claude", google: "Google", deepseek: "DeepSeek", kimi: "Kimi", nvidia: "NVIDIA", perplexity: "Perplexity", minimax: "MiniMax", qwen: "Qwen", glm: "GLM", hunyuan: "腾讯混元", meta: "Meta" };
// effort 图标: 一档一个; 内层 path 来自主题契约(icons.effort), 描边色/线宽逐档由 app 提供
const EFFORT_COLORS = ["#94a3b8", "#60a5fa", "#34d399", "#a3e635", "#facc15", "#fb923c", "#ef4444"];
const EFFORT_W = [1.6, 1.8, 2, 2.4, 2.8, 3.2, 3.6];
const EFFORT_ICONS = EFFORT_COLORS.map((c, i) =>
	`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${EFFORT_W[i]}" stroke-linecap="round" stroke-linejoin="round">${(THEME.icons.effort || [])[i] || ""}</svg>`
);
function effortTier(lv) {
	const i = THINKING_LEVELS.indexOf(lv);
	return i < 0 ? 0 : i;
}
function activeEffortIcons() {
	const base = (DEFAULT_THEME.icons && DEFAULT_THEME.icons.effort) || [];
	const custom = THEME.icons && Array.isArray(THEME.icons.effort) ? THEME.icons.effort : null;
	if (!custom || !custom.length) return base.length ? base : EFFORT_ICONS;
	return Array.from({ length: Math.max(7, custom.length) }, (_, i) => custom[i] != null ? custom[i] : (base[i] || ""));
}
function activeEffortColors() {
	const custom = THEME.icons && Array.isArray(THEME.icons.effortColors) ? THEME.icons.effortColors : null;
	if (!custom || !custom.length) return EFFORT_COLORS;
	return Array.from({ length: 7 }, (_, i) => custom[i] || EFFORT_COLORS[i]);
}
function activeEffortWidths() {
	const custom = THEME.icons && Array.isArray(THEME.icons.effortWidths) ? THEME.icons.effortWidths : null;
	if (!custom || !custom.length) return EFFORT_W;
	return Array.from({ length: 7 }, (_, i) => typeof custom[i] === "number" ? custom[i] : (EFFORT_W[i] || 1.8));
}
function setEffortEl(box, lv, rebuild = false) {
	if (!box) return;
	const icons = activeEffortIcons();
	const widths = activeEffortWidths();
	const tier = effortTier(lv || "off");
	box.classList.toggle("max", tier === icons.length - 1);
	if (rebuild || box.childElementCount !== icons.length) {
		box.innerHTML = "";
		icons.forEach((inner, idx) => {
			const d = document.createElement("span");
			d.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${widths[idx] || 1.8}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
			if (d.firstChild) box.appendChild(d.firstChild);
		});
	}
	[...box.children].forEach((c, i) => c.classList.toggle("on", i === tier));
}
// 把当前思考档位刷到所有 .effort 图标组(底栏按钮、弹窗预览等)
function syncEffort(rebuild = false) {
	const lv = state.thinkingLevel || "off";
	document.querySelectorAll(".effort").forEach((box) => setEffortEl(box, lv, rebuild));
}
// 思考强度插件化渲染器集合: 支持 6 种内置预设 + 第三方主题自定义 render(ctx)
let thinkPopCleanup = null;
const THINK_WIDGET_RENDERERS = {
	chip(ctx) {
		const { container, levels, initialIndex, colors, onPreview, onCommit } = ctx;
		container.className = "tw-stage tw-chip";
		const NS = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(NS, "svg");
		svg.setAttribute("class", "tw-chip-svg");
		svg.setAttribute("viewBox", "0 0 212 156");
		const cx = 106, cy = 78;
		const halo = document.createElementNS(NS, "circle");
		halo.setAttribute("class", "tw-chip-halo");
		halo.setAttribute("cx", cx); halo.setAttribute("cy", cy);
		halo.setAttribute("r", "22"); halo.setAttribute("fill", "none");
		halo.setAttribute("stroke-dasharray", "3 4"); halo.setAttribute("stroke-width", "1.2");
		svg.appendChild(halo);

		const BRANCHES = [
			{ tier: 1, d: "M 88 78 L 72 78", nx: 69, ny: 78, nr: 3.3 },
			{ tier: 1, d: "M 124 78 L 140 78", nx: 143, ny: 78, nr: 3.3 },
			{ tier: 2, d: "M 106 60 L 106 42", nx: 106, ny: 39, nr: 3.6 },
			{ tier: 2, d: "M 106 96 L 106 114", nx: 106, ny: 117, nr: 3.6 },
			{ tier: 3, d: "M 120 64 L 134 50 L 149 50", nx: 152, ny: 50, nr: 3.8 },
			{ tier: 3, d: "M 92 92 L 78 106 L 63 106", nx: 60, ny: 106, nr: 3.8 },
			{ tier: 4, d: "M 92 64 L 78 50 L 59 50", nx: 56, ny: 50, nr: 4.0 },
			{ tier: 4, d: "M 120 92 L 134 106 L 153 106", nx: 156, ny: 106, nr: 4.0 },
			{ tier: 5, d: "M 124 71 L 146 71 L 160 57 L 175 57", nx: 178, ny: 57, nr: 4.2 },
			{ tier: 5, d: "M 88 85 L 66 85 L 52 99 L 37 99", nx: 34, ny: 99, nr: 4.2 },
			{ tier: 6, d: "M 114 60 L 114 40 L 130 24 L 158 24", nx: 162, ny: 24, nr: 4.6 },
			{ tier: 6, d: "M 98 96 L 98 116 L 82 132 L 54 132", nx: 50, ny: 132, nr: 4.6 },
			{ tier: 6, d: "M 124 85 L 148 85 L 164 101 L 182 101", nx: 186, ny: 101, nr: 4.4 },
			{ tier: 6, d: "M 88 71 L 64 71 L 48 55 L 30 55", nx: 26, ny: 55, nr: 4.4 }
		];
		const branchEls = BRANCHES.map((b) => {
			const path = document.createElementNS(NS, "path");
			path.setAttribute("class", "tw-chip-trace");
			path.setAttribute("d", b.d);
			path.setAttribute("stroke-width", "2.1");
			path.setAttribute("stroke-dasharray", "130");
			svg.appendChild(path);
			const node = document.createElementNS(NS, "circle");
			node.setAttribute("class", "tw-chip-node");
			node.setAttribute("cx", b.nx); node.setAttribute("cy", b.ny);
			node.setAttribute("r", String(b.nr)); node.setAttribute("stroke-width", "1.8");
			svg.appendChild(node);
			return { ...b, path, node };
		});

		const chip = document.createElementNS(NS, "g");
		chip.setAttribute("class", "tw-chip-core");
		const outer = document.createElementNS(NS, "rect");
		outer.setAttribute("x", cx - 17); outer.setAttribute("y", cy - 17);
		outer.setAttribute("width", "34"); outer.setAttribute("height", "34"); outer.setAttribute("rx", "6");
		outer.setAttribute("fill", "var(--surface-1)"); outer.setAttribute("stroke-width", "2.2");
		const inner = document.createElementNS(NS, "rect");
		inner.setAttribute("x", cx - 8.5); inner.setAttribute("y", cy - 8.5);
		inner.setAttribute("width", "17"); inner.setAttribute("height", "17"); inner.setAttribute("rx", "3");
		inner.setAttribute("stroke-width", "1.8");
		const dot = document.createElementNS(NS, "circle");
		dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); dot.setAttribute("r", "2.8");
		chip.append(outer, inner, dot);
		svg.appendChild(chip);
		container.appendChild(svg);

		const maxIdx = Math.max(1, levels.length - 1);
		const draw = (idx) => {
			const tier = effortTier(levels[idx] || "off");
			const col = colors[Math.min(colors.length - 1, tier)] || "var(--accent)";
			halo.setAttribute("r", String(22 + tier * 10));
			halo.setAttribute("stroke", tier === 0 ? "var(--border)" : col);
			halo.setAttribute("opacity", tier === 0 ? "0.4" : "0.35");
			outer.setAttribute("stroke", tier === 0 ? "var(--muted)" : col);
			inner.setAttribute("stroke", tier === 0 ? "var(--muted)" : col);
			inner.setAttribute("fill", tier === 0 ? "transparent" : col + "33");
			dot.setAttribute("fill", tier === 0 ? "var(--muted)" : col);
			chip.style.transform = `scale(${1 + tier * 0.024})`;
			branchEls.forEach((b) => {
				const on = b.tier <= tier;
				b.path.setAttribute("stroke", on ? col : "var(--border)");
				b.path.setAttribute("stroke-dashoffset", on ? "0" : "130");
				b.path.setAttribute("opacity", on ? (b.tier === tier ? "1" : "0.72") : "0.28");
				b.node.setAttribute("r", on ? String(b.nr) : "2");
				b.node.setAttribute("fill", on ? "var(--surface-1)" : "var(--surface-3)");
				b.node.setAttribute("stroke", on ? col : "var(--border)");
				b.node.setAttribute("opacity", on ? "1" : "0.35");
			});
		};
		draw(initialIndex);

		let dragging = false, last = initialIndex;
		const pick = (clientX, clientY) => {
			const r = svg.getBoundingClientRect();
			const ox = r.left + r.width / 2, oy = r.top + r.height / 2;
			const dist = Math.hypot(clientX - ox, clientY - oy);
			const maxD = Math.min(r.width, r.height) * 0.48;
			const t = Math.min(1, Math.max(0, (dist - 14) / Math.max(18, maxD - 14)));
			return Math.round(t * maxIdx);
		};
		container.addEventListener("pointerdown", (e) => { dragging = true; try { container.setPointerCapture(e.pointerId); } catch {} last = pick(e.clientX, e.clientY); draw(last); onPreview(levels[last]); });
		container.addEventListener("pointermove", (e) => { if (!dragging) return; const idx = pick(e.clientX, e.clientY); if (idx !== last) { last = idx; draw(idx); onPreview(levels[idx]); } });
		container.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; last = pick(e.clientX, e.clientY); draw(last); onCommit(levels[last]); });
		container.addEventListener("pointercancel", () => { dragging = false; ctx.onCancel(); });
	},
	vernier(ctx) {
		const { container, levels, initialIndex, colors, onPreview, onCommit } = ctx;
		container.className = "tw-stage tw-vernier";
		const SLOT_W = 56;
		container.innerHTML = `<div class="tw-vernier-reticle"></div><div class="tw-vernier-rail"></div>`;
		const rail = container.querySelector(".tw-vernier-rail");
		const slots = levels.map((lv) => {
			const el = document.createElement("div");
			el.className = "tw-v-slot";
			el.innerHTML = `<span class="tw-v-label">${esc(lv)}</span><div class="tw-v-ticks"><i></i><i></i><i class="maj"></i><i></i><i></i></div>`;
			rail.appendChild(el);
			return el;
		});
		let curIdx = initialIndex;
		const maxIdx = Math.max(0, levels.length - 1);
		const offsetFor = (i) => -(i * SLOT_W + SLOT_W / 2);
		const draw = (idx, customX) => {
			rail.style.transform = `translateX(${customX != null ? customX : offsetFor(idx)}px)`;
			const c = colors[Math.min(colors.length - 1, effortTier(levels[idx] || "off"))] || "var(--accent)";
			slots.forEach((s, i) => {
				s.classList.toggle("active", i === idx);
				s.querySelector(".tw-v-label").style.color = i === idx ? c : "";
			});
		};
		draw(curIdx);
		let dragging = false, startX = 0, baseOffset = offsetFor(curIdx), lastIdx = curIdx;
		const clampX = (x) => Math.max(offsetFor(maxIdx) - 16, Math.min(offsetFor(0) + 16, x));
		const idxFromX = (x) => Math.min(maxIdx, Math.max(0, Math.round((-x - SLOT_W / 2) / SLOT_W)));
		container.addEventListener("pointerdown", (e) => { dragging = true; try { container.setPointerCapture(e.pointerId); } catch {} rail.classList.add("dragging"); startX = e.clientX; baseOffset = offsetFor(curIdx); });
		container.addEventListener("pointermove", (e) => {
			if (!dragging) return;
			const nx = clampX(baseOffset + (e.clientX - startX));
			const idx = idxFromX(nx);
			draw(idx, nx);
			if (idx !== lastIdx) { lastIdx = idx; onPreview(levels[idx]); }
		});
		container.addEventListener("pointerup", (e) => {
			if (!dragging) return;
			dragging = false; rail.classList.remove("dragging");
			if (Math.abs(e.clientX - startX) < 5) {
				const r = container.getBoundingClientRect();
				curIdx = Math.min(maxIdx, Math.max(0, curIdx + Math.round((e.clientX - (r.left + r.width / 2)) / SLOT_W)));
			} else {
				curIdx = idxFromX(clampX(baseOffset + (e.clientX - startX)));
			}
			lastIdx = curIdx; draw(curIdx); onCommit(levels[curIdx]);
		});
		container.addEventListener("pointercancel", () => { dragging = false; rail.classList.remove("dragging"); draw(curIdx); ctx.onCancel(); });
	},
	bars(ctx) {
		const { container, levels, initialIndex, colors, onPreview, onCommit } = ctx;
		container.className = "tw-stage tw-bars";
		const n = levels.length;
		const cols = levels.map((_, i) => {
			const h = n <= 1 ? 65 : Math.round(22 + (i / (n - 1)) * 56);
			const col = document.createElement("div");
			col.className = "tw-bar-col";
			col.innerHTML = `<div class="tw-bar-pillar" style="height:${h}%"></div><span class="tw-bar-tick"></span>`;
			container.appendChild(col);
			return col;
		});
		const draw = (idx) => {
			const tier = effortTier(levels[idx] || "off");
			const c = colors[Math.min(colors.length - 1, tier)] || "var(--accent)";
			cols.forEach((col, i) => {
				const lit = (i <= idx && idx > 0) || (idx === 0 && i === 0);
				col.classList.toggle("lit", lit);
				col.classList.toggle("cur", i === idx);
				const p = col.querySelector(".tw-bar-pillar");
				p.style.background = lit ? c : "";
				col.querySelector(".tw-bar-tick").style.background = i === idx ? c : "";
			});
		};
		draw(initialIndex);
		let dragging = false, last = initialIndex;
		const pick = (cx) => {
			const r = container.getBoundingClientRect();
			return Math.min(n - 1, Math.max(0, Math.floor(((cx - r.left) / (r.width || 1)) * n)));
		};
		container.addEventListener("pointerdown", (e) => { dragging = true; try { container.setPointerCapture(e.pointerId); } catch {} last = pick(e.clientX); draw(last); onPreview(levels[last]); });
		container.addEventListener("pointermove", (e) => { if (!dragging) return; const idx = pick(e.clientX); if (idx !== last) { last = idx; draw(idx); onPreview(levels[idx]); } });
		container.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; last = pick(e.clientX); draw(last); onCommit(levels[last]); });
		container.addEventListener("pointercancel", () => { dragging = false; ctx.onCancel(); });
	},
	arc(ctx) {
		const { container, levels, initialIndex, colors, onPreview, onCommit } = ctx;
		container.className = "tw-stage tw-arc";
		const NS = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(NS, "svg");
		svg.setAttribute("class", "tw-arc-svg"); svg.setAttribute("viewBox", "0 0 224 124");
		const cx = 112, cy = 106, R = 84, n = levels.length, maxIdx = Math.max(1, n - 1);
		const pt = (i) => { const a = Math.PI - (i / maxIdx) * Math.PI; return [cx + R * Math.cos(a), cy - R * Math.sin(a)]; };
		const bg = document.createElementNS(NS, "path");
		bg.setAttribute("d", `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`);
		bg.setAttribute("fill", "none"); bg.setAttribute("stroke", "var(--border-hover)"); bg.setAttribute("stroke-width", "4"); bg.setAttribute("stroke-linecap", "round");
		svg.appendChild(bg);
		const act = document.createElementNS(NS, "path");
		act.setAttribute("fill", "none"); act.setAttribute("stroke-width", "4.5"); act.setAttribute("stroke-linecap", "round");
		svg.appendChild(act);
		const nodes = levels.map((_, i) => {
			const [x, y] = pt(i);
			const c = document.createElementNS(NS, "circle");
			c.setAttribute("cx", x); c.setAttribute("cy", y);
			svg.appendChild(c);
			return c;
		});
		const center = document.createElement("div");
		center.className = "tw-arc-center";
		const cLv = document.createElement("span");
		cLv.className = "tw-arc-lv";
		center.appendChild(cLv);
		container.append(svg, center);
		const draw = (idx) => {
			const c = colors[Math.min(colors.length - 1, effortTier(levels[idx] || "off"))] || "var(--accent)";
			const [ex, ey] = pt(idx);
			act.setAttribute("d", idx === 0 ? "" : `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`);
			act.setAttribute("stroke", c);
			nodes.forEach((nd, i) => {
				nd.setAttribute("r", i === idx ? "7" : "4");
				nd.setAttribute("fill", i <= idx ? c : "var(--surface-3)");
				nd.setAttribute("stroke", i === idx ? "var(--text)" : "var(--border)");
				nd.setAttribute("stroke-width", i === idx ? "1.8" : "1.2");
			});
			cLv.textContent = (levels[idx] || "off").toUpperCase();
			cLv.style.color = c;
		};
		draw(initialIndex);
		let dragging = false, last = initialIndex;
		const pick = (x, y) => {
			const r = svg.getBoundingClientRect();
			const ox = r.left + r.width / 2, oy = r.top + (106 / 124) * r.height;
			let ang = Math.atan2(Math.max(0, oy - y), x - ox);
			if (ang < 0) ang = x >= ox ? 0 : Math.PI;
			return Math.round(Math.min(1, Math.max(0, (Math.PI - ang) / Math.PI)) * maxIdx);
		};
		container.addEventListener("pointerdown", (e) => { dragging = true; try { container.setPointerCapture(e.pointerId); } catch {} last = pick(e.clientX, e.clientY); draw(last); onPreview(levels[last]); });
		container.addEventListener("pointermove", (e) => { if (!dragging) return; const idx = pick(e.clientX, e.clientY); if (idx !== last) { last = idx; draw(idx); onPreview(levels[idx]); } });
		container.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; last = pick(e.clientX, e.clientY); draw(last); onCommit(levels[last]); });
		container.addEventListener("pointercancel", () => { dragging = false; ctx.onCancel(); });
	},
	hex(ctx) {
		const { container, levels, initialIndex, colors, onPreview, onCommit } = ctx;
		container.className = "tw-stage tw-hex";
		const n = levels.length;
		const cells = levels.map((lv) => {
			const d = document.createElement("div");
			d.className = "tw-hex-cell";
			const code = lv === "off" ? "0" : lv.slice(0, 2).toUpperCase();
			d.innerHTML = `<svg viewBox="0 0 36 42"><polygon points="18,2 34,11 34,31 18,40 2,31 2,11" fill="var(--surface-3)" stroke="var(--border-hover)" stroke-width="1.6"/></svg><span class="tw-hex-code">${esc(code)}</span>`;
			container.appendChild(d);
			return d;
		});
		const draw = (idx) => {
			const c = colors[Math.min(colors.length - 1, effortTier(levels[idx] || "off"))] || "var(--accent)";
			cells.forEach((cell, i) => {
				const lit = i <= idx && (idx > 0 || i === 0);
				cell.classList.toggle("lit", lit);
				cell.classList.toggle("cur", i === idx);
				const poly = cell.querySelector("polygon");
				poly.setAttribute("fill", lit ? (i === idx ? c : c + "44") : "var(--surface-3)");
				poly.setAttribute("stroke", lit ? c : "var(--border-hover)");
			});
		};
		draw(initialIndex);
		let dragging = false, last = initialIndex;
		const pick = (cx) => {
			const r = container.getBoundingClientRect();
			return Math.min(n - 1, Math.max(0, Math.floor(((cx - r.left) / (r.width || 1)) * n)));
		};
		container.addEventListener("pointerdown", (e) => { dragging = true; try { container.setPointerCapture(e.pointerId); } catch {} last = pick(e.clientX); draw(last); onPreview(levels[last]); });
		container.addEventListener("pointermove", (e) => { if (!dragging) return; const idx = pick(e.clientX); if (idx !== last) { last = idx; draw(idx); onPreview(levels[idx]); } });
		container.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; last = pick(e.clientX); draw(last); onCommit(levels[last]); });
		container.addEventListener("pointercancel", () => { dragging = false; ctx.onCancel(); });
	},
	slider(ctx) {
		const { container, levels, initialIndex, colors, onPreview, onCommit } = ctx;
		const n = levels.length;
		const pct = (i) => (n <= 1 ? 0 : (i / (n - 1)) * 100);
		container.innerHTML = `<div class="tsl-track"><div class="tsl-fill"></div><div class="tsl-thumb"></div></div>`;
		const track = container.querySelector(".tsl-track");
		const fill = container.querySelector(".tsl-fill");
		const thumb = container.querySelector(".tsl-thumb");
		for (let i = 0; i < n; i++) {
			const d = document.createElement("i");
			d.className = "tsl-stop";
			d.style.left = pct(i) + "%";
			track.insertBefore(d, thumb);
		}
		const place = (i) => {
			fill.style.width = pct(i) + "%";
			thumb.style.left = pct(i) + "%";
			const c = colors[Math.max(0, Math.min(colors.length - 1, i))] || "var(--accent)";
			fill.style.background = `linear-gradient(90deg, ${c}55, ${c})`;
			thumb.style.borderColor = c;
		};
		place(initialIndex);
		let dragging = false;
		const setFromX = (cx) => {
			const r = track.getBoundingClientRect();
			const t = Math.min(1, Math.max(0, (cx - r.left) / (r.width || 1)));
			const i = Math.round(t * (n - 1));
			place(i);
			return levels[i] || "off";
		};
		track.addEventListener("pointerdown", (e) => { dragging = true; try { track.setPointerCapture(e.pointerId); } catch {} onPreview(setFromX(e.clientX)); });
		track.addEventListener("pointermove", (e) => { if (dragging) onPreview(setFromX(e.clientX)); });
		track.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; onCommit(setFromX(e.clientX)); });
		track.addEventListener("pointercancel", () => { dragging = false; place(initialIndex); ctx.onCancel(); });
	}
};

// 思考强度: 插件化 popover —— 由 THEME.widgets.thinkSelector 决定控件形态；拖动实时预览弹窗图标，松手再同步底栏
function renderThinkPop() {
	if (typeof thinkPopCleanup === "function") {
		try { thinkPopCleanup(); } catch {}
		thinkPopCleanup = null;
	}
	const box = $("#think-pop");
	box.innerHTML = `<div class="tsl-head"><span class="effort tsl-effort" aria-hidden="true"></span><span class="tsl-cur"></span></div><div class="tw-mount"></div>`;
	const lvs = supportedThinkingLevels(curModelFull() || {});
	let cur = Math.max(0, lvs.indexOf(state.thinkingLevel));
	const curEl = box.querySelector(".tsl-cur");
	const popEffort = box.querySelector(".tsl-effort");
	const mount = box.querySelector(".tw-mount");
	const syncPreview = (lv) => {
		const val = lv || "off";
		curEl.textContent = val;
		setEffortEl(popEffort, val);
	};
	syncPreview(lvs[cur] || "off");

	const spec = (THEME.widgets && THEME.widgets.thinkSelector) || "slider";
	const ctx = {
		container: mount,
		levels: lvs,
		initialIndex: cur,
		colors: activeEffortColors(),
		icons: activeEffortIcons(),
		onPreview: (lv) => syncPreview(lv),
		onCommit: (lv) => {
			cur = Math.max(0, lvs.indexOf(lv));
			syncPreview(lv);
			commitThink(lv);
		},
		onCancel: () => syncPreview(lvs[cur] || "off")
	};
	if (spec && typeof spec === "object" && spec.type === "custom" && typeof spec.render === "function") {
		const cleanup = spec.render(ctx);
		if (typeof cleanup === "function") thinkPopCleanup = cleanup;
	} else {
		const key = typeof spec === "string" && THINK_WIDGET_RENDERERS[spec] ? spec : "slider";
		const cleanup = THINK_WIDGET_RENDERERS[key](ctx);
		if (typeof cleanup === "function") thinkPopCleanup = cleanup;
	}
	syncEffort();
}
function isTerminalRunning(t) {
	if (!t) return false;
	return t.state === "running" || (t.state === "open" && t.commandState === "running");
}
function isTerminalExited(t) {
	if (!t) return true;
	return t.state === "exited" || t.state === "success" || t.state === "failed" || t.state === "stopped";
}
function updateTermBadge() {
	const terms = state.terminals || [];
	const n = terms.length;
	const anyRunning = terms.some(isTerminalRunning);
	const badge = $("#term-badge");
	if (badge) {
		badge.textContent = n;
		badge.classList.toggle("hidden", n === 0);
	}
	const btn = $("#btn-terminals");
	if (btn) {
		btn.classList.toggle("has", n > 0);
		btn.classList.toggle("has-running", anyRunning);
	}
	const modal = $("#term-modal");
	if (modal && !modal.classList.contains("hidden")) {
		renderTermList();
		if (state.activeTermId) {
			renderTermDetailHeader();
			renderTermInfoDrawer();
			syncTermInputState();
		}
	}
}
function termStatusMeta(t) {
	if (!t) return { cls: "st-idle", label: "IDLE", zh: "空闲", dot: "idle" };
	const { cls } = terminalChip(t);
	if (cls === "running") return { cls: "st-running", label: "RUNNING", zh: "运行中", dot: "running" };
	if (cls === "idle") return { cls: "st-idle", label: "IDLE", zh: "空闲", dot: "idle" };
	if (cls === "closing") return { cls: "st-idle", label: "CLOSING", zh: "关闭中", dot: "closing" };
	if (cls === "success") {
		const code = t.exitCode != null ? t.exitCode : 0;
		return { cls: "st-success", label: "EXIT " + code, zh: "退出 " + code, dot: "success" };
	}
	const code = t.signal != null ? t.signal : (t.exitCode != null ? t.exitCode : 1);
	return { cls: "st-failed", label: "EXIT " + code, zh: "退出 " + code, dot: "failed" };
}
function normalizeTermEntries(p) {
	if (Array.isArray(p.entries)) return p.entries.map((e) => ({ kind: e.kind || "out", text: String(e.text ?? "") }));
	const raw = String(p.output || "");
	if (!raw) return [];
	return raw.replace(/\r\n/g, "\n").split("\n").map((line) => ({ kind: "out", text: line }));
}
function buildTermLineEl(entry) {
	const row = document.createElement("div");
	const kind = entry.kind || "out";
	if (kind === "ai-in" || kind === "user-in") {
		row.className = "tm-line " + (kind === "ai-in" ? "tm-in-ai" : "tm-in-user");
		const tag = document.createElement("span");
		tag.className = "tm-tag";
		tag.textContent = kind === "ai-in" ? "AI" : "YOU";
		const txt = document.createElement("span");
		txt.className = "tm-line-text";
		const pr = document.createElement("span");
		pr.className = "tm-in-prompt";
		pr.textContent = "$";
		txt.appendChild(pr);
		txt.appendChild(document.createTextNode(entry.text || ""));
		row.appendChild(tag);
		row.appendChild(txt);
		return row;
	}
	row.className = "tm-line " + (kind === "err" ? "tm-err" : kind === "sys" ? "tm-sys" : "tm-out");
	const txt = document.createElement("span");
	txt.className = "tm-line-text";
	txt.textContent = entry.text || "";
	row.appendChild(txt);
	return row;
}
function getActiveTerminal() {
	if (!state.activeTermId) return null;
	return (state.terminals || []).find((t) => t.id === state.activeTermId) || null;
}
function setTermInfoOpen(open) {
	const drawer = $("#tm-info-drawer");
	const btn = $("#tm-info-btn");
	if (!drawer || !btn) return;
	drawer.classList.toggle("hidden", !open);
	btn.classList.toggle("active", !!open);
	btn.setAttribute("aria-expanded", open ? "true" : "false");
}
function updateTermJumpPill() {
	const pill = $("#tm-jump-bottom");
	if (!pill) return;
	if (state.termAutoScroll) {
		pill.classList.add("hidden");
		state.termUnread = 0;
	} else {
		pill.textContent = state.termUnread > 0 ? `↓ ${state.termUnread} 条新输出` : "↓ 回到底部";
		pill.classList.remove("hidden");
	}
}
function scrollTermToBottom() {
	const body = $("#tm-body");
	if (!body) return;
	body.scrollTop = body.scrollHeight;
	state.termAutoScroll = true;
	state.termUnread = 0;
	updateTermJumpPill();
}
function renderTermList() {
	const listEl = $("#tm-list");
	const cntEl = $("#tm-list-count");
	if (!listEl) return;
	const terms = state.terminals || [];
	if (cntEl) cntEl.textContent = String(terms.length);
	listEl.innerHTML = "";
	if (!terms.length) {
		const d = document.createElement("div");
		d.className = "tm-empty-state";
		d.textContent = "当前会话暂无后台终端";
		listEl.appendChild(d);
		return;
	}
	for (const t of terms) {
		const meta = termStatusMeta(t);
		const row = document.createElement("button");
		row.type = "button";
		row.className = "tm-list-item";
		row.setAttribute("role", "listitem");
		row.innerHTML = `<span class="tm-list-left"><span class="tm-dot ${meta.dot}"></span><span class="tm-list-name"></span></span><span class="tm-list-right"><span class="tm-list-state ${meta.cls}"></span><svg class="tm-list-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span>`;
		row.querySelector(".tm-list-name").textContent = t.name;
		row.querySelector(".tm-list-state").textContent = meta.zh;
		row.onclick = () => enterTerminalDetail(t.id);
		listEl.appendChild(row);
	}
}
function renderTermDetailHeader() {
	const t = getActiveTerminal();
	const dotEl = $("#tm-detail-dot");
	const nameEl = $("#tm-detail-name");
	if (!dotEl || !nameEl) return;
	if (!t) {
		dotEl.className = "tm-dot idle";
		nameEl.textContent = "终端";
		return;
	}
	const meta = termStatusMeta(t);
	dotEl.className = "tm-dot " + meta.dot;
	nameEl.textContent = t.name;
}
function renderTermInfoDrawer() {
	const t = getActiveTerminal();
	const stEl = $("#tm-info-status");
	const pidEl = $("#tm-info-pid");
	const cwdEl = $("#tm-info-cwd");
	const cmdEl = $("#tm-info-cmd");
	const liveEl = $("#tm-live");
	if (!stEl || !pidEl || !cwdEl || !cmdEl || !liveEl) return;
	if (!t) return;
	const meta = termStatusMeta(t);
	stEl.className = "tm-info-v " + meta.cls;
	stEl.textContent = `${meta.zh} (${meta.label})`;
	pidEl.textContent = t.pid != null ? String(t.pid) : "—";
	cwdEl.textContent = t.cwd || "—";
	cmdEl.textContent = t.command || t.description || "—";
	liveEl.classList.toggle("hidden", isTerminalExited(t));
}
function syncTermInputState() {
	const t = getActiveTerminal();
	const bar = $("#tm-input-bar");
	const inp = $("#tm-input");
	const sig = $("#tm-sigint");
	const send = $("#tm-send");
	if (!bar || !inp || !sig || !send) return;
	const readonly = !t || isTerminalExited(t);
	const running = isTerminalRunning(t);
	bar.classList.toggle("readonly", readonly);
	inp.disabled = readonly;
	inp.placeholder = readonly
		? (t ? "终端已退出 · 仅可读" : "暂无活跃终端")
		: (running ? "运行中 · 输入指令或点 ^C 中断" : "输入指令并回车…");
	sig.disabled = readonly;
	sig.classList.toggle("is-active", running);
	const hasVal = !!inp.value.trim();
	send.disabled = readonly || !hasVal;
	send.classList.toggle("ready", !readonly && hasVal);
}
function renderTermModalBody() {
	const body = $("#tm-body");
	if (!body) return;
	body.innerHTML = "";
	const t = getActiveTerminal();
	if (!t) return;
	const entries = state.termBuffers.get(t.id) || [];
	const frag = document.createDocumentFragment();
	for (const e of entries) frag.appendChild(buildTermLineEl(e));
	if (!isTerminalExited(t)) {
		const cur = document.createElement("span");
		cur.className = "tm-cursor";
		cur.setAttribute("aria-hidden", "true");
		frag.appendChild(cur);
	}
	body.appendChild(frag);
	if (state.termAutoScroll) scrollTermToBottom();
}
function appendTermStreamEntry(id, entry) {
	if (!state.termBuffers.has(id)) state.termBuffers.set(id, []);
	const buf = state.termBuffers.get(id);
	if (entry.clientId && buf.some((e) => e.clientId === entry.clientId)) return;
	buf.push(entry);
	if (buf.length > 600) buf.splice(0, buf.length - 600);
	const modal = $("#term-modal");
	if (!modal || modal.classList.contains("hidden") || state.activeTermId !== id) return;
	const body = $("#tm-body");
	if (!body) return;
	const cur = body.querySelector(".tm-cursor");
	const row = buildTermLineEl(entry);
	if (cur) body.insertBefore(row, cur);
	else body.appendChild(row);
	if (state.termAutoScroll) {
		body.scrollTop = body.scrollHeight;
	} else {
		state.termUnread += 1;
		updateTermJumpPill();
	}
}
function subscribeTerminal(id) {
	if (!id || state.ws?.readyState !== WebSocket.OPEN) return;
	state.ws.send(JSON.stringify({ type: "terminal-subscribe", id }));
}
function unsubscribeTerminal(id) {
	if (!id || state.ws?.readyState !== WebSocket.OPEN) return;
	state.ws.send(JSON.stringify({ type: "terminal-unsubscribe", id }));
}
function enterTerminalDetail(id) {
	const prev = state.activeTermId;
	if (prev && prev !== id) unsubscribeTerminal(prev);
	state.activeTermId = id;
	state.termAutoScroll = true;
	state.termUnread = 0;
	setTermInfoOpen(false);
	renderTermDetailHeader();
	renderTermInfoDrawer();
	syncTermInputState();
	renderTermModalBody();
	updateTermJumpPill();
	$("#tm-track")?.classList.add("in-detail");
	subscribeTerminal(id);
}
function returnToTerminalList() {
	if (state.activeTermId) {
		unsubscribeTerminal(state.activeTermId);
		state.activeTermId = null;
	}
	setTermInfoOpen(false);
	renderTermList();
	$("#tm-track")?.classList.remove("in-detail");
}
function openTerminalModal(preferId) {
	const modal = $("#term-modal");
	if (!modal) return;
	renderTermList();
	modal.classList.remove("hidden");
	if (preferId && (state.terminals || []).some((t) => t.id === preferId)) {
		enterTerminalDetail(preferId);
	} else {
		if (state.activeTermId) {
			unsubscribeTerminal(state.activeTermId);
			state.activeTermId = null;
		}
		setTermInfoOpen(false);
		$("#tm-track")?.classList.remove("in-detail");
	}
}
function closeTerminalModal() {
	const modal = $("#term-modal");
	if (!modal || modal.classList.contains("hidden")) return;
	if (state.activeTermId) {
		unsubscribeTerminal(state.activeTermId);
		state.activeTermId = null;
	}
	setTermInfoOpen(false);
	$("#tm-track")?.classList.remove("in-detail");
	modal.classList.add("hidden");
}
function sendTermInput() {
	const t = getActiveTerminal();
	const inp = $("#tm-input");
	if (!t || !inp || isTerminalExited(t)) return;
	const cmd = inp.value;
	if (!cmd.trim()) return;
	inp.value = "";
	syncTermInputState();
	const clientId = "u_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
	appendTermStreamEntry(t.id, { kind: "user-in", text: cmd, clientId });
	scrollTermToBottom();
	if (state.ws?.readyState === WebSocket.OPEN) {
		state.ws.send(JSON.stringify({ type: "terminal-input", id: t.id, data: cmd + "\n", source: "user", clientId }));
	}
}
function bindTermModal() {
	const modal = $("#term-modal");
	if (!modal || modal.dataset.bound) return;
	modal.dataset.bound = "1";
	modal.addEventListener("click", (e) => { if (e.target.id === "term-modal") closeTerminalModal(); });
	$("#tm-close-list").onclick = () => closeTerminalModal();
	$("#tm-close-detail").onclick = () => closeTerminalModal();
	$("#tm-back").onclick = () => returnToTerminalList();
	$("#tm-info-btn").onclick = () => {
		const isOpen = !$("#tm-info-drawer").classList.contains("hidden");
		setTermInfoOpen(!isOpen);
	};
	$("#tm-clear").onclick = () => {
		const t = getActiveTerminal();
		if (!t) return;
		state.termBuffers.set(t.id, []);
		renderTermModalBody();
		setTermInfoOpen(false);
	};
	$("#tm-jump-bottom").onclick = () => scrollTermToBottom();
	$("#tm-body").addEventListener("scroll", () => {
		const body = $("#tm-body");
		const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 28;
		if (atBottom !== state.termAutoScroll) {
			state.termAutoScroll = atBottom;
			updateTermJumpPill();
		}
	});
	const inp = $("#tm-input");
	inp.addEventListener("input", () => syncTermInputState());
	inp.addEventListener("keydown", (e) => {
		if (e.key === "Enter" && !e.isComposing) {
			e.preventDefault();
			sendTermInput();
		}
	});
	$("#tm-send").onclick = () => sendTermInput();
	$("#tm-sigint").onclick = () => {
		const t = getActiveTerminal();
		if (!t || isTerminalExited(t)) return;
		if (state.ws?.readyState === WebSocket.OPEN) {
			state.ws.send(JSON.stringify({ type: "terminal-signal", id: t.id, signal: "SIGINT" }));
		}
	};
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && !modal.classList.contains("hidden")) {
			if (state.activeTermId) returnToTerminalList();
			else closeTerminalModal();
		}
	});
}
bindTermModal();
function renderTermMenu() { openTerminalModal(); }
// (绑定已挪到 bindComposerTools, 由 renderComposerTools 幂等调用)

// (绑定已挪到 bindComposerTools, 由 renderComposerTools 幂等调用)
$("#chat-menu").onclick = () => { $("#menu-overlay").classList.remove("hidden"); };
$("#menu-overlay").addEventListener("click", (e) => { if (e.target.id === "menu-overlay") e.target.classList.add("hidden"); });
$("#pending-dialog .dt-close").onclick = () => {
	if (!dialogId) return;
	if (dialogType === "question") answerQuestion({ status: "cancelled" });
	else if (dialogType === "confirm") answerDialog("ui-confirm-answer", false);
	else if (dialogType === "input" || dialogType === "editor") answerDialog(dialogType === "input" ? "ui-input-answer" : "ui-editor-answer", undefined);
	else answerDialog("ui-select-answer", undefined);
};
$("#menu-compact").onclick = () => { state.ws?.send(JSON.stringify({ type: "compact" })); $("#menu-overlay").classList.add("hidden"); };
$("#menu-plan").onclick = () => { $("#menu-overlay").classList.add("hidden"); state.ws?.send(JSON.stringify({ type: "plan-mode" })); };
// 点空白取消已移除: 以前点对话框 padding 空白会误触取消, 现在只有点"跳过这个问题"才能取消。
// $("#pending-dialog").addEventListener("click", (e) => { if (e.target === e.currentTarget) answerDialog("ui-select-answer", undefined); });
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
	resetStickyHead();
	state.toolItems.clear();
	state.currentTurn = null;
	state.reopen = null;
	turnEpoch++; // 重渲历史: 旧回合对象作废
	const n = h.items.length;
	h.start = Math.max(0, n - H_WINDOW);
	h.end = n;
	if (n > h.start) hRenderRange(h.start, n, null, "push");
	if (h.start > 0) {
		// 用渲染窗口(最新消息)的真实高度均值初始化占位块估算, 逼进真实,
		// 避免 90px 初估对长消息严重失真 → 上滑补偿把视口猛推下去。
		const winH = el.scrollHeight; // 此刻 DOM 里只有渲染窗口, 其真实总高
		const avgH = Math.max(1, Math.round(winH / (n - h.start)));
		const sp = hMakeSpacer("estimate", 0, h.start, h.start * avgH, el.firstElementChild);
		sp.dataset.itemH = String(avgH);
	}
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
	hHistoryButton();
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
	// 回合不得跨批次: 窗口化折叠/回填是按"批次里的顶层元素"做的, 一个 .turn
	// 若同时装着两个批次的内容, 折叠一层就会把另一层的内容一并移出 DOM。
	// 所以批次自带回合边界: 进场时丢掉上层遗留的活动回合(稍后恢复),
	// 出场时把没写完的回合就地收尾。
	const liveTurn = state.currentTurn;
	const liveFlowHost = flowHost;
	const frag = document.createDocumentFragment();
	flowHost = frag; // 回放期间正文级板块(计划卡等)落在本批次内, 不会逃到实时聊天流
	state.currentTurn = null;
	state.assistantParts.clear(); // 回放必须确定性: 不继承上批次的块键表, 否则块键相撞会少渲染元素
	pendingText.clear();
	replayErrors = [];
	const els = [];
	for (let i = s; i < e; i++) {
		const before = frag.childElementCount;
		applyHistoryItem(state.h.items[i], frag);
		for (let k = before; k < frag.childElementCount; k++) els.push(frag.childNodes[k]);
	}
	const tailTurn = state.currentTurn;
	settleTurn(true); // 批次末若仍在回合中(toolUse 续接), 就地收尾成 .done
	state.currentTurn = liveTurn;
	flowHost = liveFlowHost;
	chatEl().insertBefore(frag, beforeEl || null);
	// 尾批次(渲染到最新一条)收尾的回合允许续接: 重连/刷新后同一条用户消息的后续内容
	// 要继续写进这个回合, 否则会出现被切断的相邻过程块
	if (tailTurn && tailTurn.turn.isConnected && e >= state.h.items.length) state.reopen = { ia: tailTurn, epoch: turnEpoch };
	const batch = { start: s, end: e, els };
	if (!els.length) return batch;
	// 按 start 升序插入: batches 顺序恒等于 DOM 顺序。原先按 headSide
	// unshift/push, 部分填充过的占位块会让 headSide 判错 → 批次错序 →
	// 回收折错批次 → 消息乱序(abc→bac)/重复。
	let idx = state.h.batches.findIndex((b) => b.start > s);
	if (idx < 0) idx = state.h.batches.length;
	state.h.batches.splice(idx, 0, batch);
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
	const end = start + count; // 占位块代表的未渲染区间 [start, end)
	const isEstimate = sp.dataset.kind === "estimate";
	const n = isEstimate ? Math.min(H_BATCH, count) : count;
	const el = chatEl();
	// 头部填充(老消息)一律补偿滚动位置: 用真实渲染高度差 (newHeight-prevHeight)
	// 修正 scrollTop, 钉住用户当前看到的消息, 避免内容膨胀/收缩导致视口跳变。
	const isTail = h.tailSpacer === sp;
	const prevTop = el.scrollTop, prevHeight = el.scrollHeight;
	if (isEstimate) {
		// 从占位块底端(靠近视口的一端)填充: 渲染 [end-n, end)(最接近视口的未渲染
		// 消息), 插到占位块底边(sp.nextElementSibling 之前)。用户上滑进入占位块时
		// 看到的是刚加载的消息, 而不是一片空白。原实现从顶端 [start,start+n) 填,
		// 渲染到占位块上方、离视口很远 → 用户一直看到空白, “历史消息不加载”。
		hRenderRange(end - n, end, sp.nextElementSibling, "push");
		// 占位块剩余高度用 itemH 估算(hReset 时用渲染窗口真实均值初始化, 逼进真实,
		// 避免长消息远超 90px 初估时视口被猛地往下推)。不用自适应膨胀——那会把
		// 占位块撑高、底边猛下移, 补偿跟着把视口推下去(更糟)。
		const itemH = +sp.dataset.itemH || H_ITEM_H;
		if (count - n > 0) {
			sp.dataset.count = String(count - n); // 占位块现在代表 [start, end-n)
			sp.style.height = ((count - n) * itemH) + "px";
		} else { sp.remove(); h.io?.unobserve(sp); }
	} else {
		// folded 占位块: 全量还原
		hRenderRange(start, end, sp, "push");
		sp.remove(); h.io?.unobserve(sp);
	}
	// 窗口按 min/max 扩张(恒正确, 不依赖头尾方向判断)。
	h.start = Math.min(h.start, start);
	h.end = Math.max(h.end, end);
	if (h.tailSpacer === sp) h.tailSpacer = null;
	// 不补偿 scrollTop。从占位块底端填充时, 新内容就在视口处(占位块底边),
	// 补偿 scrollTop+=ΔH 会把视口从新消息推向窗口下方(“往下拉”)。长消息时
	// 视口自然落在刚加载的消息上; 短消息时新内容在视口上方, 用户继续上滑可见。
	// 两种都不需要补偿。
	void prevTop; void prevHeight; void isTail;
}
// 上滑预取: 占位块底边距视口顶 ≤ 1500px 时加载下一批更早消息。
// 同步调用 hFillSpacer(不依赖 requestAnimationFrame — headless/后台标签页里
// rAF 会被节流不跑, 导致占位块永远不填)。防重入守卫 + “需再上滑 80px 才
// 加载下一批”, 防止一次灌满所有历史(每次填充后 gap 不变, 会立即重触发)。
let olderTopGuard = false;
let lastFillTop = Infinity;
function hLoadOlderTop() {
	if (olderTopGuard) return;
	const el = chatEl();
	const sp = el.querySelector('.h-spacer[data-kind="estimate"]');
	if (!sp || +sp.dataset.count <= 0) {
		if (!state.stick && el.scrollTop < 300) hFetchOlder();
		return;
	}
	const gap = (sp.offsetTop + sp.offsetHeight) - el.scrollTop;
	if (gap > 1500) return;
	if (el.scrollTop > lastFillTop - 80) return;  // 未再上滑就不重复加载
	olderTopGuard = true;
	lastFillTop = el.scrollTop;
	try { hFillSpacer(sp); } finally { olderTopGuard = false; }
}
function hHistoryButton() {
	const old = document.getElementById("history-load-more");
	if (old) old.remove();
	if (!state.remoteHistory?.before) return;
	const det = document.createElement("details");
	det.id = "history-load-more";
	det.className = "compaction-card deferred-card";
	det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M7.5 5.5v9l7-4.5z" fill="currentColor" stroke="none"/></svg><span class="cc-label">加载更早的消息</span></summary><div class="cc-body md"></div>`;
	det.addEventListener("toggle", () => { if (det.open && !det.dataset.loaded) hFetchOlder(det); });
	chatEl().prepend(det);
}
function saveHistoryPage() {
	sessionCacheSave(state.sessionFile, state.h.items, state.cachedVersion, {
		cwd: state.cwd, sessionTitle: state.sessionTitle, historyPage: state.remoteHistory,
	});
}
async function hFetchOlder() {
	const cursor = state.remoteHistory;
	const file = state.sessionFile;
	if (!cursor?.before || cursor.loading || cursor.sessionFile !== file) return;
	cursor.loading = true;
	const det = document.getElementById("history-load-more");
	if (det) { const meta = det.querySelector(".cc-meta"); if (meta) meta.innerHTML = '<span class="cc-spin"></span><span>加载中…</span>'; }
	try {
		const query = new URLSearchParams({ sessionFile: file, before: cursor.before });
		const response = await api("/api/history?" + query);
		const data = await response.json();
		if (!response.ok) throw new Error(data.error || response.status);
		if (state.remoteHistory !== cursor || state.sessionFile !== file) return;
		const older = data.history || [];
		const h = state.h;
		const el = chatEl();
		const previousHeight = el.scrollHeight;
		const previousTop = el.scrollTop;
		const count = older.length;
		h.items.unshift(...older);
		for (const batch of h.batches) { batch.start += count; batch.end += count; }
		for (const spacer of el.querySelectorAll(".h-spacer")) {
			spacer.dataset.start = String(Number(spacer.dataset.start) + count);
		}
		h.start += count; h.end += count;
		const liveAssistant = state.currentTurn;
		try { hRenderRange(0, count, det?.nextSibling || el.firstChild, "push"); }
		finally { state.currentTurn = liveAssistant; }
		h.start = 0;
		state.remoteHistory = data.historyPage;
		if (det) { det.dataset.loaded = "1"; det.remove(); }
		hHistoryButton();
		el.scrollTop = previousTop + el.scrollHeight - previousHeight;
		lastTop = el.scrollTop;
		saveHistoryPage();
	} catch (error) {
		if (state.remoteHistory === cursor) {
			toast("加载历史失败：" + error.message, "error");
			const det = document.getElementById("history-load-more");
			if (det) { const meta = det.querySelector(".cc-meta"); if (meta) meta.textContent = "重试"; }
		}
	} finally {
		cursor.loading = false;
	}
}

function deferredHistoryItem(item, parent) {
	// 所有大项都渲染成折叠卡片, 展开时才加载完整正文
	const det = document.createElement("details");
	det.className = "compaction-card deferred-card";
	const label = ({
		assistant: "回复", user: "消息", toolResult: "工具输出", bash: "命令输出",
		compaction: "上下文压缩", branch: "分支摘要", system: "系统消息", custom: "自定义消息",
	}[item.itemKind] || "消息") + (item.toolName ? " · " + item.toolName : "");
	const sizeKB = fmtTokens(Math.ceil(item.bytes / 1024)) + " KB";
	det.innerHTML = `<summary><svg class="ic tri" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M7.5 5.5v9l7-4.5z" fill="currentColor" stroke="none"/></svg><span class="cc-label"></span><span class="cc-meta">${sizeKB}</span></summary><div class="cc-body md"></div>`;
	det.querySelector(".cc-label").textContent = label;
	// 预览内容(如果有)
	const preview = ({
		user: item.text, assistant: (item.parts || []).map(p => p.type === "text" ? p.text : p.type === "thinking" ? "[思考]" : `[${p.toolName}]`).join(" "),
		toolResult: item.text, bash: item.command, system: item.text, custom: item.text,
	}[item.itemKind] || "");
	if (preview) det.querySelector(".cc-body").innerHTML = mdToHtml(preview.slice(0, 500) + (preview.length > 500 ? "…" : ""));
	// 展开时加载完整内容
	let loading = false, loaded = false;
	const file = state.sessionFile;
	det.addEventListener("toggle", async () => {
		if (!det.open || loaded || loading) return;
		loading = true;
		const meta = det.querySelector(".cc-meta");
		const originalMeta = meta.textContent;
		meta.innerHTML = '<span class="cc-spin" aria-label="正在加载"></span><span>加载中…</span>';
		try {
			const query = new URLSearchParams({ sessionFile: file, item: item.historyId });
			const response = await api("/api/history?" + query);
			const data = await response.json();
			if (!response.ok) throw new Error(data.error || response.status);
			if (state.sessionFile !== file || !det.isConnected) return;
			const index = state.h.items.indexOf(item);
			if (index >= 0) state.h.items[index] = data.item;
			det.querySelector(".cc-body").innerHTML = "";
			const liveAssistant = state.currentTurn;
			try { applyHistoryItem(data.item, det.querySelector(".cc-body")); }
			finally { state.currentTurn = liveAssistant; }
			meta.textContent = originalMeta;
			loaded = true;
			saveHistoryPage();
		} catch (error) {
			meta.textContent = originalMeta;
			toast("加载消息失败：" + error.message, "error");
		} finally { loading = false; }
	});
	if (parent) parent.appendChild(det);
	else hAppendNode(det);
}

function hFoldBatch(batch, side) {
	const h = state.h;
	const first = batch.els[0], last = batch.els[batch.els.length - 1];
	const height = batch.els.reduce((s, e) => s + e.offsetHeight, 0) || batch.els.length * H_ITEM_H;
	const before = side === "head" ? first : last.nextElementSibling;
	// count 必须是消息条数 (batch.end - batch.start), 不是 DOM 元素数 batch.els.length
	// (一条消息可能渲染多个或零个元素)。原先用 els.length, 填充时 end=start+count 越界
	// → state.h.items[i] 为 undefined → applyHistoryItem 崩溃。
	const sp = hMakeSpacer("folded", batch.start, batch.end - batch.start, height, before);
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
window.__hTest = { reclaimStep: hReclaimStep, fillSpacer: hFillSpacer, loadOlderTop: hLoadOlderTop, attachLongToggle, md: mdToHtml, state: () => state.h, liveRenders: () => liveRenderCount, ws: () => state.ws, onEvent, applyHello, starState: () => starState, piState: () => piIcon.state(), piCur: () => piIcon.cur(), updateSessionLamp, applySessionStatus, sessionStatuses: () => state.sessionStatuses, bashRunning: () => state.bashRunning, onBashStart, makeErrorEl, collapseTrouble, settleTurn, currentTurn: () => state.currentTurn, showScreen: show,
	// 测试缝: 临时覆写小组件形态(不需要装一个主题) / 直接驱动排队 dock
	themeWidgets: (preset) => { THEME.widgets = Object.assign({}, THEME.widgets, { thinkSelector: preset }); },
	renderThinkPop: () => renderThinkPop(),
	queueBanner: (s, f) => queueBanner(s, f),
	setPlanActive: (on) => setPlanUI(!!on),
	setStreaming: (on) => setStreaming(!!on),
	echoFlag: () => ({ on: state.suppressUserEcho, text: state.suppressUserEchoText }),
	syncSend: () => syncSendButton(),
	// 测试缝: 换上一根假的已连接 WebSocket, 让 sendText/send 类路径可在离线环境跑
	fakeWs: () => { state.ws = { readyState: 1, send() {}, close() {}, addEventListener() {} }; },
	// 测试缝: 用假数据驱动终端弹层(不依赖真 PTY)
	termFeed: (terminals) => { state.terminals = terminals; updateTermBadge(); renderShellBar(terminals); },
	termOpen: (id) => openTerminalModal(id),
	termPush: (id, text, kind) => appendTermStreamEntry(id, { kind: kind || "out", text: String(text) }),
	termInfo: (open) => setTermInfoOpen(!!open),
	// 测试缝: 直接喂一条服务端消息(与真实 WS 走同一条分发路径)
	onServerMsg: (p) => onServerMsg(p) };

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
// 前端重启恢复: 服务器 viewedKey 是模块级共享, 多连接(含测试)会互相污染。
// 客户端自己用 localStorage 记住上次打开的会话, 重连首次 hello 后主动恢复,
// 不再盲信服务器推过来的共享 viewedKey(否则会被别的连接的 tmp 会话带跑)。
let bootRestored = false;
function saveLastSession(cwd, sessionFile) {
	try { localStorage.setItem("pi-mobile-last-session", JSON.stringify({ cwd, sessionFile })); } catch {}
}
function bootRestoreLastSession() {
	if (bootRestored) return;
	bootRestored = true;
	let s = null;
	try { s = JSON.parse(localStorage.getItem("pi-mobile-last-session") || "null"); } catch {}
	// Even a matching initial snapshot is not proof the new socket is subscribed.
	s = s?.sessionFile ? s : { cwd: state.cwd, sessionFile: state.sessionFile };
	if (s.cwd && s.sessionFile) state.ws?.send(JSON.stringify({ type: "open", cwd: s.cwd, sessionFile: s.sessionFile }));
}
function applyHello(p) {
	const nativeStatus = document.getElementById("native-connection-status");
	if (nativeStatus) nativeStatus.classList.add("hidden");
	// 开新会话/重连恢复: 清掉残留的 pending 对话框(它属于旧会话, 答案发不出去)。
	if (dialogId) { $("#pending-dialog").classList.add("hidden"); dialogId = null; }
	state.dev = !!p.dev;
	if (state.dev) enableDevMode();
	state.open = p.state.open;
	state.cwd = p.state.cwd;
	// 记住本次打开的会话, 供下次前端重启恢复(不盲信服务器共享 viewedKey)。
	if (state.open && state.sessionFile) saveLastSession(state.cwd, state.sessionFile);
	// 切会话: 旧会话草稿先落盘, 再恢复新会话的草稿(按会话隔离)
	if (state.sessionFile && state.sessionFile !== p.state.sessionFile) saveDraft();
	state.sessionFile = p.state.sessionFile;
	restoreDraft(p.state.sessionFile);
	state.sessionName = p.state.sessionName;
	state.sessionTitle = p.state.sessionTitle;
	if (renamePending && p.state.sessionTitle === renamePending) renamePending = null; // 断线期间已确认, 静默
	state.model = p.state.model;
	state.thinkingLevel = p.state.thinkingLevel;
	state.permissionMode = p.state.permissionMode ?? "ask";  // 恢复服务器实际权限模式(否则重启后退回默认 ask)
	// 多会话: bashRunning 是全局客户端状态, 只被 bash_start/bash_result 改, 不被
	// state 广播重置。切会话后旧会话的 bash_result 不再路由过来, bashRunning 会卡死
	// 在 true → 新会话发送按钮误显示"停止", 点击发 bash_abort 而非消息。必须在
	// 应用新会话快照时清掉(当前查看会话的 live bash 由它自己的 bash_start 重建)。
	state.bashRunning = false;
	state.bashItem = null;
	state.activeTools.clear();
	state.contextUsage = p.state.contextUsage ?? null;
	state.compacting = !!p.state.compacting;
	setCompactBtnBusy(!!p.state.compacting);
	state.models = p.models || [];
	setConn(true);
	if (p.state.open) {
		// 历史渲染 + 缓存同步。三种情况:
		//  1. p.history 是数组且指纹 ≠ 缓存 → 重渲 + 覆写缓存(服务器变了)。
		//  2. p.history 是数组且指纹 = 缓存 → 瞬开渲染已正确, 不重渲(省一次全量重绘)。
		//  3. p.history 是 null(指纹命中, 服务器省略了) → 瞬开渲染已正确, 不重渲。
		const v = p.historyVersion || null;
		if (Array.isArray(p.history) && !sameVersion(v, state.cachedVersion)) {
			state.remoteHistory = p.historyPage || null;
			hReset(p.history);
			state.cachedVersion = v;
			saveHistoryPage();
		} else if (v) {
			state.cachedVersion = v; // 新鲜: 保持瞬开渲染, 只更新指纹
		}
		// F3: 服务器附带在途 turn 的当前内容(liveTail) → 渲染为进行中 turn;
		// 后续 delta 经 assistantAppend 追加到同一 currentTurn, 不重复。
		if (p.liveTail?.parts?.length) {
			startAssistantTurn();
			let ci = 0;
			for (const b of p.liveTail.parts) {
				if (b.type === "thinking") assistantAppend(ci, "thinking", b.text);
				else if (b.type === "text") assistantAppend(ci, "text", b.text);
				ci++;
			}
		}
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
		state.remoteHistory = null;
		if (state.screen !== "home") show("home");
	}
	// 首次 hello 后, 恢复客户端记住的会话(不被服务器共享 viewedKey 带跑)。
	bootRestoreLastSession();
}
// 回放期间的故障簇(连续 error 条目): 合并成一个重试块, 并保持同一回合
let replayErrors = [];
function applyHistoryItem(item, parent) {
	if (!item || !item.kind) return; // 防御: 越界/空洞索引不渲染
	if (item.kind !== "assistant") replayErrors = []; // 非助手条目 = 故障簇结束
	switch (item.kind) {
		case "user": {
			// 运行中插话(转向/跟进): 实时路径把它并进当前回合; 回放也必须一致,
			// 否则同一个 run 在刷新后会变成「回合 + 回合外气泡 + 新回合」, 过程框看着就丢了
			const activeTurn = state.currentTurn;
			addUserItem(item.text, activeTurn ? activeTurn.turn : parent, item.images);
			if (activeTurn) closeBox(activeTurn, true);
			break;
		}
		case "assistant": {
			// 回合分组回放: stopReason=toolUse 的消息不收尾, 后续消息并入同一 .turn;
			// parts 本身就是时序数组 → 按序分流: thinking/toolCall 进过程块, text 进正文段。
			startAssistantTurn(parent);
			const ia = state.currentTurn;
			const parts = item.parts ?? [];
			for (let bi = 0; bi < parts.length; bi++) {
				const b = parts[bi];
				if (b.type === "text") {
					if (!b.text) continue;
					const body = openBody(ia, true);
					if (body.cursor.parentNode !== body.md) body.md.appendChild(body.cursor); // 同实时路径
					const d = document.createElement("div");
					d.className = "md-part";
					d.innerHTML = mdToHtml(b.text);
					body.md.insertBefore(d, body.cursor);
				} else if (b.type === "thinking") {
					const det = document.createElement("details");
					det.className = "thinking";
					det.dataset.thinkKey = thinkingKey(item.timestamp, bi);
					det.innerHTML = `<summary>${thinkingIconSvg()}<span class="tlabel">思考</span></summary><div class='thinking-body'></div>`;
					det.querySelector(".thinking-body").textContent = b.text;
					det.open = OPENED_THINKING.has(det.dataset.thinkKey);
					ia.thinking.set(bi, det); // 记账与实时路径一致(展开记忆靠 thinkKey)
					addProcessNode(det, true); // 思考是过程节点: 进过程块, 无动画
				} else if (b.type === "toolCall") {
					makeToolCard(b.toolCallId, b.toolName, b.args, false, false, null, null, processSlot(true), true); // 工具卡总是进过程框
				}
			}
			closeBody(ia);
			if (item.stopReason === "error" || item.stopReason === "aborted") {
				// 历史里 error 条目是真实落盘的(实时 auto_retry_* 事件不落盘), 所以刷新后
				// 只能从这里重建"重试块": 连续 error 合并为一簇, 明细默认展开。
				replayErrors.push(item.errorMessage || item.stopReason);
				ensureRetryBlock(ia, replayErrors, `重试 ${replayErrors.length} 次`);
				const turnText = ia.bodies.some((x) => x.md.textContent.trim());
				if (!turnText && !ia.boxes.length) {
					const prev = chatEl().querySelector(".trouble-turn");
					if (prev) prev.remove();
					ia.turn.classList.add("trouble-turn");
					dropPlaceholder(ia);
				}
				const prevErr = ia.turn.querySelector(".msg-error");
				if (prevErr) prevErr.remove();
				ia.turn.appendChild(makeErrorEl(item.stopReason, item.errorMessage));
				// 不 settle: 重试是同一回合的延续, 成功内容要接着写进这个回合
				break;
			}
			// msg-meta(模型名+token数+花费)不再渲染; 空回复判定在 settleTurn。
			if (item.stopReason !== "toolUse") settleTurn(true); // toolUse: 回合继续
			break;
		}
		case "toolResult": {
			if (!state.currentTurn) startAssistantTurn(parent); // 分页从回合中间开始: 先建回合, 别留顶层孤儿框
			let card = state.toolItems.get(item.toolCallId);
			if (!card) card = makeToolCard(item.toolCallId, item.toolName, {}, false, false, null, null, processSlot(true), true);
			finishToolCard(card, item.text ?? toolResultText(item.content), item.details, item.isError);
			break;
		}
		case "deferred": {
			// 大块压缩摘要是过程节点: 进过程框; 其他大项(消息/工具输出)留在主聊天流
			// 压缩/分支摘要始终是会话级条目: 落在批次流里即可(与实时卡片同位置同形态)
			deferredHistoryItem(item, parent);
			break;
		}
		case "bash": if (!state.currentTurn) startAssistantTurn(parent); bashItem(item, parent); break;
		case "custom": customItem(item.customType, item.text, parent, true); break;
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
// APK sockets are owned by the Android foreground service.
const nativeSockets = new Map();
window.__piSocketEvent = (id, type, data) => {
	const socket = nativeSockets.get(id);
	if (!socket) return true;
	if (type === "message-file") {
		const chunks = [];
		let chunk;
		while (typeof (chunk = window.PiSessionSocket.readChunk(id, data)) === "string" && chunk.length) chunks.push(chunk);
		data = chunks.join("");
		type = "message";
	}
	if (type === "open") {
		socket.readyState = WebSocket.OPEN;
		const status = document.getElementById("native-connection-status");
		if (status) status.textContent = "正在同步会话…";
		socket.onopen?.({});
	} else if (type === "message") {
		socket.onmessage?.({ data });
	} else if (type === "close") {
		socket.readyState = WebSocket.CLOSED;
		const status = document.getElementById("native-connection-status");
		if (status) {
			status.textContent = "连接暂时中断，正在自动恢复…";
			status.classList.remove("hidden");
		}
		socket.onclose?.({ code: Number(data) });
	}
	return true;
};
class AndroidSessionSocket {
	constructor() {
		this.id = String(Date.now()) + "-" + Math.random().toString(36).slice(2);
		this.readyState = WebSocket.CONNECTING;
		this.native = true;
		nativeSockets.set(this.id, this);
		window.PiSessionSocket.open(this.id, Number(location.port));
	}
	send(data) {
		if (this.readyState !== WebSocket.OPEN) throw new Error("会话连接正在恢复");
		window.PiSessionSocket.send(this.id, data);
	}
	close() {
		window.PiSessionSocket.close(this.id);
		this.readyState = WebSocket.CLOSED;
		nativeSockets.delete(this.id);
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
	const ws = window.PiSessionSocket ? new AndroidSessionSocket() : new WebSocket(`${proto}://${location.host}/ws?history=paged&token=${encodeURIComponent(state.token)}`);
	state.ws = ws;
	ws.onopen = () => {
		state.reconnectMs = 500;
		setConn(true);
		// 重连后服务器端是新连接, viewedKey 未建立: 若客户端仍在某个会话里,
		// 主动重发 open 把该会话绑定到本连接, 否则收不到事件(页面冻结, 只能手动刷新)。
		if (state.sessionFile) {
			try { ws.send(JSON.stringify({ type: "open", cwd: state.cwd, sessionFile: state.sessionFile })); } catch {}
		}
	};
	ws.onmessage = (e) => {
		let p;
		try { p = JSON.parse(e.data); } catch { return; }
		onServerMsg(p);
	};
	bindSocketClose(ws); // 关闭/错误处理(独立小块: onmessage 只做解析与分发)
}
// WS 消息分发(从 onmessage 抽出, 让确定性测试能用假 socket 走真实分支)
function onServerMsg(p) {
	if (p.type === "hello") applyHello(p);
	else if (p.type === "event") { if (!p.sessionFile || p.sessionFile === state.sessionFile) onEvent(p.event); }
		else if (p.type === "models") {
			state.models = p.models || [];
			renderComposerTools();
		}
		else if (p.type === "state" && (!p.sessionFile || !state.sessionFile || p.sessionFile === state.sessionFile)) {
			state.open = p.open; state.cwd = p.cwd; state.model = p.model;
			state.thinkingLevel = p.thinkingLevel; state.sessionName = p.sessionName; syncEffort();
			state.sessionTitle = p.sessionTitle;
			state.sessionFile = p.sessionFile; reportVisibleSession(); state.contextUsage = p.contextUsage ?? null;
			if (p.sessionFile && p.cwd) state.sessionCwd.set(p.sessionFile, p.cwd); // 通知用缓存
			state.compacting = !!p.compacting;
			setCompactBtnBusy(!!p.compacting);
			syncRefreshBtn(!!p.drift);
			setStreaming(p.streaming);
			updateHeader();
		} else if (p.type === "user_prompt") {
			// 排队状态只在输入区上沿的 queue dock 里表达; 聊天区不再插"已排入 ×× 队列"提示
		} else if (p.type === "bash_start") {
			onBashStart(p);
		} else if (p.type === "bash_chunk") {
			if (state.bashItem) (state.bashItem.outEl || state.bashItem.bodyEl).textContent += p.chunk;
			scrollBottom();
		} else if (p.type === "bash_result") {
			if (state.bashItem) {
				const out = state.bashItem.outEl || state.bashItem.bodyEl;
				// 服务端给的 output 是权威结果(与流式 chunk 一致); 用它定稿可自愈丢块/截断,
				// 也避免"只收到一半 chunk 就显示半截输出"。
				if (typeof p.output === "string" && p.output) out.textContent = p.output;
				else if (!out.textContent) out.textContent = "(无输出)";
				scheduleLongToggle(state.bashItem.bodyEl);
				finishLiveBash(state.bashItem, p.exitCode, p.cancelled, p.truncated);
			}
			state.bashItem = null;
			state.bashRunning = false;
			syncSendButton();
			setStarState("waiting"); // 指令跑完, 等模型消化输出 → 等待(脉冲)
			scrollBottom();
		} else if (p.type === "closed") {
			settleTurn(true); // 会话关闭: 强制收起活动回合
			state.open = false; state.cwd = null; state.model = null; state.sessionFile = null;
			state.terminals = [];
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
			// 合并多次触发; 回合进行中不立即刷新(避免刷新风暴打断流式输出),
			// 回合结束(setStreaming(false))后自动补一次; 空闲则照旧刷新。
			if (devReloadPending) return;
			devReloadPending = true;
			sysItem("zap", "DEV: " + p.file + " 变更" + (state.streaming ? ", 回合结束后自动刷新" : ", 刷新中…"), "warn");
			if (!state.streaming) setTimeout(() => { devReloadPending = false; location.reload(); }, 400);
		} else if (p.type === "reload_done") {
			// /reload 完成: 会话的扩展与设置已原地重载(服务端 session.reload())。
			toast("已重载扩展与设置");
		}
		// ---- 交互协作: MobileUIContext 桥过来的对话框/通知/状态 ----
		else if (p.type === "ui-select" || p.type === "ui-question" || p.type === "ui-confirm" || p.type === "ui-input" || p.type === "ui-editor") {
			showUiDialog(p.type.slice(3), p); // "ui-select" → "select", "ui-question" → "question"
		}
		else if (p.type === "ui-notify") {
			toast(p.message || "", p.tone === "error" ? "error" : p.tone === "warning" ? "warn" : "info");
		}
		else if (p.type === "ui-status") {
			if (p.text) state.uiStatus = p.text; else delete state.uiStatus;
		}
		// ---- 持久终端(兼容旧服务器消息名) ----
		else if (p.type === "terminals" || p.type === "shell-tasks") {
			state.terminals = p.terminals || p.tasks || [];
			renderShellBar(state.terminals);
			updateTermBadge();
		}
		else if ((p.type === "terminal-output" || p.type === "shell-output") && (!p.sessionFile || p.sessionFile === state.sessionFile)) {
			shellOutputCard(p);
		}
		else if (p.type === "terminal-data" && (!p.sessionFile || p.sessionFile === state.sessionFile)) {
			const tid = p.id;
			if (tid) {
				const t = (state.terminals || []).find((x) => x.id === tid);
				let metaChanged = false;
				if (t) {
					if (p.state && t.state !== p.state) { t.state = p.state; metaChanged = true; }
					if (p.commandState && t.commandState !== p.commandState) { t.commandState = p.commandState; metaChanged = true; }
					if (p.exitCode !== undefined && t.exitCode !== p.exitCode) { t.exitCode = p.exitCode; metaChanged = true; }
					if (p.command && t.command !== p.command) { t.command = p.command; metaChanged = true; }
				}
				if (p.text !== undefined) appendTermStreamEntry(tid, { kind: p.kind || "out", text: String(p.text), clientId: p.clientId });
				if (metaChanged) {
					updateTermBadge();
					renderShellBar(state.terminals);
					if (state.activeTermId === tid) { renderTermDetailHeader(); renderTermInfoDrawer(); }
				}
			}
		}
		else if (p.type === "terminal-result" || p.type === "shell-result") {
			if (p.ok) toast("终端已关闭", "info"); else toast("操作失败: " + (p.error || ""), "error");
		}
		else if (p.type === "terminal-start-result") {
			if (p.ok) toast("终端已启动", "info"); else toast("启动失败: " + (p.error || ""), "error");
		}
		// ---- 计划模式 / 权限模式 ----
		else if (p.type === "plan-state" && (!p.sessionFile || p.sessionFile === state.sessionFile)) {
			setPlanUI(!!p.active); // 服务器权威状态校正乐观切换
		}
		else if (p.type === "permission-mode" && (!p.sessionFile || p.sessionFile === state.sessionFile)) {
			state.permissionMode = p.mode;
			// 权限 chips 常驻输入区工具排, 模式一变立即重渲高亮
			renderComposerTools();
		}
}
function bindSocketClose(ws) {
	ws.onclose = (e) => {
		setConn(false);
		setStreaming(false);
		// WS 断了: 对话框答案发不出去, 关掉避免残留(服务器 pending 60s 后超时)。
		if (dialogId) { $("#pending-dialog").classList.add("hidden"); dialogId = null; }
		if (e.code === 4401) { state.token = null; localStorage.removeItem("pi-mobile-token"); show("token"); return; }
		if (ws.native) return;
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
	const done = () => {
		btn.classList.add("ok");
		btn.innerHTML = ICON.checkSm;
		setTimeout(() => { btn.classList.remove("ok"); btn.innerHTML = ICON.copy; }, 1200);
	};
	const fallbackCopy = (text) => {
		try {
			const ta = document.createElement("textarea");
			ta.value = text;
			ta.setAttribute("readonly", "");
			ta.style.position = "fixed";
			ta.style.opacity = "0";
			document.body.appendChild(ta);
			ta.select();
			const ok = document.execCommand("copy");
			ta.remove();
			if (ok) done(); else toast("当前环境限制剪贴板访问，请长按手动复制", "warn");
		} catch { toast("当前环境限制剪贴板访问，请长按手动复制", "warn"); }
	};
	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(pre.textContent).then(done).catch(() => fallbackCopy(pre.textContent));
	} else {
		fallbackCopy(pre.textContent);
	}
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
	// 直接给 <a href> 让浏览器/WebView 走原生下载(webview 需 DownloadListener; 浏览器靠 attachment)。
	// 不用 fetch+blob: blob URL 在 webview 里不触发下载。
	const url = "/api/file?path=" + encodeURIComponent(p) + "&token=" + encodeURIComponent(state.token);
	const a = document.createElement("a");
	a.href = url;
	a.download = p.split("/").pop() || "download";
	document.body.appendChild(a);
	a.click();
	a.remove();
	toast("已开始下载", "ok");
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
if (typeof bindQueueDock === "function") bindQueueDock();

// PWA service worker
if ("serviceWorker" in navigator) {
	if (window.PiSessionSocket) {
		navigator.serviceWorker.getRegistrations().then(registrations =>
			Promise.all(registrations.map(registration => registration.unregister()))).catch(() => {});
	} else {
		window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
	}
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

themeStateReady = true;
syncSendReady();
syncPermIcon(true);
syncAdvBar();
const ctxChipEl = $("#ctx-chip"); if (ctxChipEl) { ctxChipEl.style.cursor = "pointer"; ctxChipEl.title = "点击压缩上下文"; ctxChipEl.onclick = () => $("#btn-compact")?.click(); }

// boot: token from URL query, then localStorage
const urlToken = new URLSearchParams(location.search).get("token");
if (urlToken) setToken(urlToken);
let saved = null; try { saved = localStorage.getItem("pi-mobile-token"); } catch { /* sandboxed storage */ }
if (!urlToken && saved) setToken(saved);
if (state.token) {
	if (window.PiSessionSocket) {
		show("home");
		const status = document.getElementById("native-connection-status");
		if (status) {
			status.textContent = "正在连接电脑…";
			status.classList.remove("hidden");
		}
	}
	connect();
} else show("token");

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


