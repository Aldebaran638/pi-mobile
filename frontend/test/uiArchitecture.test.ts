// 前端架构门禁：底座（common/layout/overlays）必须保持纯净且单向依赖，
// 业务页面不得绕开底座私造顶栏、图标按钮、浮窗壳、背景幕布，业务 CSS 不得私搭全屏遮罩、
// 裸写 z-index 或硬编码色值。纯 fs 静态扫描，不依赖 DOM，跑一次不到 1 秒。
import {existsSync, readFileSync, readdirSync, statSync} from "node:fs";
import path from "node:path";
import {describe, expect, test} from "vitest";

// vitest 从 frontend/ 目录运行；找不到 src/components 就说明跑错地方了，直接报出来而不是空扫描通过。
const SRC = path.resolve(process.cwd(), "src");
if (!existsSync(path.join(SRC, "components"))) throw new Error(`找不到前端源码目录：${SRC}`);

// 业务目录：这些之外的业务代码都属于"绕开底座"的嫌疑区
const BUSINESS = ["chat", "composer", "tasks", "ideas", "terminal", "menus", "inbox", "media", "pending", "usage"];
// overlays/ 只许依赖 react 与自己的样式
const OVERLAYS_FORBIDDEN = ["store", "domain", "transport", "screens", ...BUSINESS];
// 底座里允许保留的历史业务依赖（只减不增，新增文件不要往这里加）
const BASE_IMPORT_ALLOWLIST: Record<string, string[]> = {
	"components/common/MarkdownView.tsx": ["store", "domain", "transport", "chat", "composer"],
	"components/common/SessionMarks.tsx": ["store", "domain"],
	"components/common/Icon.tsx": ["domain"],
	"components/layout/AppShell.tsx": ["store", "theme", ...BUSINESS],
	"components/layout/SidebarLists.tsx": ["store", "domain", "transport", "screens"],
};

type Rule =
	| "overlays-import"
	| "base-import"
	| "native-topbar"
	| "native-icon-button"
	| "native-overlay-shell"
	| "backdrop-owned"
	| "css-zindex"
	| "css-fullscreen-overlay"
	| "css-hardcoded-color";

type Violation = {file: string; line: number; text: string; rule: Rule; hint: string};

// 历史遗留：文件 -> 规则 -> 允许的条数上限。只减不增：重构后条数变少请下调数字，清零请删除该行。
const LEGACY_ALLOWLIST: Record<string, number> = {
	// 老页面还在手写 <button className="icon-btn">，逐步换成 common/IconButton（只减不增）
	"components/chat/ChatAppCard.tsx|native-icon-button": 1,
	"components/chat/ChatCards.tsx|native-icon-button": 1,
	"components/chat/ChatFlow.tsx|native-icon-button": 2,
	"components/chat/MessageActions.tsx|native-icon-button": 3,
	"components/chat/ProcessBox.tsx|native-icon-button": 1,
	"components/ideas/IdeasPanel.tsx|native-icon-button": 2,
	"components/inbox/BatchQuestions.tsx|native-icon-button": 1,
	"components/inbox/SessionInbox.tsx|native-icon-button": 1,
	"components/media/ImageLightbox.tsx|native-icon-button": 1,
	"components/menus/SessionMenu.tsx|native-icon-button": 2,
	"components/menus/ThemeGrid.tsx|native-icon-button": 2,
	"components/pending/PendingDialog.tsx|native-icon-button": 1,
	"components/tasks/PlanGoals.tsx|native-icon-button": 1,
	"components/tasks/TaskPanel.tsx|native-icon-button": 7,
	"components/tasks/TaskRow.tsx|native-icon-button": 1,
	"components/terminal/TerminalPanel.tsx|native-icon-button": 6,
	"screens/ChatScreen.tsx|native-icon-button": 1,
	"screens/Ideas.tsx|native-icon-button": 1,
	"screens/SettingsScreen.tsx|native-icon-button": 1,
	// 三个面板还是自己搓 .overlay + section，应该改成 overlays/ModalSheet
	"components/inbox/BatchQuestions.tsx|native-overlay-shell": 1,
	"components/inbox/SessionInbox.tsx|native-overlay-shell": 1,
	"components/tasks/TaskPanel.tsx|native-overlay-shell": 1,
	// 拖拽提示层与任务应用预览层：同属浮窗，但一个是 dragover 状态提示、一个是沙箱页面壳
	"components/composer/composer.css|css-fullscreen-overlay": 1,
	"components/tasks/tasks.css|css-fullscreen-overlay": 1,
};

const HINTS: Record<Rule, string> = {
	"overlays-import": "overlays/ 只放通用浮窗壳，业务逻辑请移到对应业务目录",
	"base-import": "common/ 与 layout/ 不得反向依赖业务目录；新文件请保持零业务依赖",
	"native-topbar": "改用 layout/PageHeader",
	"native-icon-button": "改用 common/IconButton",
	"native-overlay-shell": "改用 overlays/ 对应的壳（PullUpTray / Popover / ModalSheet / InlineBannerSheet / Lightbox / Toast）",
	"backdrop-owned": "背景幕布只允许出现在 layout/PageBackdrop.tsx",
	"css-zindex": "改用 var(--z-*) 令牌",
	"css-fullscreen-overlay": "全屏遮罩请用 overlays/ModalSheet 或 Lightbox，不要在业务 CSS 里私搭",
	"css-hardcoded-color": "改用 var(--*) 颜色令牌",
};

const walk = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		const full = path.join(dir, name);
		if (statSync(full).isDirectory()) walk(full, out);
		else out.push(full);
	}
	return out;
};
const rel = (file: string) => path.relative(SRC, file).split(path.sep).join("/");
const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;
const files = walk(SRC);
const code = files.filter(file => file.endsWith(".tsx"));
const css = files.filter(file => file.endsWith(".css"));
const inDir = (file: string, dir: string) => rel(file).startsWith(`components/${dir}/`);
const isBusinessCode = (file: string) => rel(file).startsWith("screens/") || BUSINESS.some(dir => inDir(file, dir));
const isBusinessCss = (file: string) => rel(file).startsWith("screens/") || BUSINESS.some(dir => inDir(file, dir));

function scanImports(file: string, violations: Violation[]){
	const text = readFileSync(file, "utf8");
	for (const match of text.matchAll(/from\s+"([^"]+)"/g)){
		const target = match[1] ?? "";
		const segments = target.split("/");
		const area = segments.includes("..") ? (target.match(/\.\.\/(?:\.\.\/)?([a-z]+)\//) ?? [])[1] : undefined;
		const hit = (list: string[]) => list.some(dir => segments.includes(dir) || dir === area);
		if (inDir(file, "overlays")){
			if (hit(OVERLAYS_FORBIDDEN)) violations.push({file: rel(file), line: lineAt(text, match.index ?? 0), text: target, rule: "overlays-import", hint: HINTS["overlays-import"]});
		} else if (inDir(file, "common") || inDir(file, "layout")){
			const allowed = BASE_IMPORT_ALLOWLIST[rel(file)] ?? [];
			if (hit([...BUSINESS, "screens"]) && !hit(allowed)) violations.push({file: rel(file), line: lineAt(text, match.index ?? 0), text: target, rule: "base-import", hint: HINTS["base-import"]});
		}
	}
}

// 匹配一个 JSX 开始标签（[^>] 跨行，足够覆盖多行属性写法）
function scanJsx(file: string, violations: Violation[]){
	if (!isBusinessCode(file)) return;
	const text = readFileSync(file, "utf8");
	const push = (index: number, text2: string, rule: Rule) => violations.push({file: rel(file), line: lineAt(text, index), text: text2.trim().slice(0, 90), rule, hint: HINTS[rule]});
	for (const match of text.matchAll(/<header\b[^>]*>/g)){
		if (/\btopbar\b/.test(match[0])) push(match.index ?? 0, match[0], "native-topbar");
	}
	for (const match of text.matchAll(/<button\b[^>]*>/g)){
		if (/icon-btn/.test(match[0])) push(match.index ?? 0, match[0], "native-icon-button");
	}
	for (const match of text.matchAll(/(?<![A-Za-z])className\s*=\s*["'`][^"'`]*\b(pull-tray|menu-pop|pending-dialog|lightbox|overlay|toast)\b/g)){
		push(match.index ?? 0, match[0], "native-overlay-shell");
	}
}

function scanBackdrop(violations: Violation[]){
	for (const file of files){
		if (/\.(tsx|ts|css)$/.test(file) === false) continue;
		// 组件本体在 PageBackdrop.tsx，它的样式表是 layout.css，两者是同一个来源。
		if (rel(file) === "components/layout/PageBackdrop.tsx" || rel(file) === "components/layout/layout.css") continue;
		const text = readFileSync(file, "utf8");
		const index = text.indexOf("theme-backdrop");
		// PageBackdrop 导出的样式表由 layout.css 承载，这里只查"还有谁自己挂幕布或写幕布样式"
		if (index >= 0) violations.push({file: rel(file), line: lineAt(text, index), text: "theme-backdrop", rule: "backdrop-owned", hint: HINTS["backdrop-owned"]});
	}
}

// CSS 规则块：[^{}]+\{[^{}]*\} 会命中最内层块，@media 里的规则同样适用
function scanCss(file: string, violations: Violation[]){
	const raw = readFileSync(file, "utf8");
	const text = raw.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, " ")); // 注释留空行以便定位行号
	for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
		const [whole, , body = ""] = match;
		const index = match.index ?? 0;
		const push = (rule: Rule, snippet: string) => violations.push({file: rel(file), line: lineAt(text, index + Math.max(0, whole.indexOf(body))), text: snippet.trim().slice(0, 80), rule, hint: HINTS[rule]});
		for (const z of body.matchAll(/z-index\s*:\s*(-?\d+)/g)){
			if (!["0", "1"].includes(z[1] ?? "")) push("css-zindex", `z-index: ${z[1]}`);
		}
		if (/position\s*:\s*fixed/.test(body) && /inset\s*:\s*0/.test(body)) push("css-fullscreen-overlay", "position: fixed + inset: 0");
		for (const colour of body.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)) push("css-hardcoded-color", colour[0]);
	}
}

function collect(): Violation[]{
	const violations: Violation[] = [];
	for (const file of code) { scanImports(file, violations); scanJsx(file, violations); }
	for (const file of css.filter(isBusinessCss)) scanCss(file, violations);
	scanBackdrop(violations);
	return violations;
}

const key = (violation: Violation) => `${violation.file}|${violation.rule}`;
const describeViolation = (violation: Violation) =>
	`${violation.file}:${violation.line} · ${violation.text}\n    规则：${violation.hint}`;

describe("前端架构门禁", () => {
	const violations = collect();
	const grouped = new Map<string, Violation[]>();
	for (const violation of violations) grouped.set(key(violation), [...(grouped.get(key(violation)) ?? []), violation]);

	const offenders = [...grouped.entries()].filter(([id, list]) => list.length > (LEGACY_ALLOWLIST[id] ?? 0));
	const shrinkable = [...grouped.entries()].filter(([id, list]) => list.length < (LEGACY_ALLOWLIST[id] ?? 0));

	test("没有绕过 UI 底座的新代码", () => {
		if (offenders.length) {
			const report = offenders.map(([id, list]) => {
				const budget = LEGACY_ALLOWLIST[id] ?? 0;
				return `✗ ${id}（允许 ${budget} 条，实际 ${list.length} 条）\n` + list.map(v => `  - ${describeViolation(v)}`).join("\n");
			});
			throw new Error(`发现 ${offenders.length} 处违规：\n\n${report.join("\n\n")}`);
		}
		expect(offenders).toEqual([]);
	});

	test("历史债务只减不增：条数变少请下调白名单，清零请删除", () => {
		// 变少不算失败，但要把信号打出来，否则白名单会永远躺着
		for (const [id, list] of shrinkable) console.info(`↓ ${id}：白名单 ${LEGACY_ALLOWLIST[id]} 条，实际 ${list.length} 条，可以下调或删除该行`);
		expect(shrinkable).toEqual([]);
	});
});