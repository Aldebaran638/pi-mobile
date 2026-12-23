// 前端架构门禁：底座（common/layout/overlays）必须保持纯净且单向依赖，
// 业务页面不得绕开底座私造顶栏、图标按钮、浮窗壳、背景幕布，业务 CSS 不得私搭全屏遮罩、
// 裸写 z-index 或硬编码色值。纯 fs 静态扫描，不依赖 DOM，跑一次不到 1 秒。
import {existsSync, readFileSync, readdirSync, statSync} from "node:fs";
import path from "node:path";
import {describe, expect, test} from "vitest";
import {DEFAULT_THEME} from "../src/theme/defaultTheme";

// vitest 从 frontend/ 目录运行；找不到 src/components 就说明跑错地方了，直接报出来而不是空扫描通过。
const SRC = path.resolve(process.cwd(), "src");
if (!existsSync(path.join(SRC, "components"))) throw new Error(`找不到前端源码目录：${SRC}`);

// 业务目录：这些之外的业务代码都属于"绕开底座"的嫌疑区
const BUSINESS = ["chat", "composer", "tasks", "ideas", "terminal", "menus", "inbox", "media", "pending", "usage"];
// overlays/ 只许依赖 react 与自己的样式
const OVERLAYS_FORBIDDEN = ["store", "domain", "transport", "screens", ...BUSINESS];
// 底座里允许保留的历史业务依赖（只减不增，新增文件不要往这里加）
// 底座三层（common / layout / overlays）已经清零业务依赖：这里保持空对象，新增例外就是倒退。
const BASE_IMPORT_ALLOWLIST: Record<string, string[]> = {};

// 受控逃生舱登记表：只有全 App 出现一次的特殊可视化允许使用 <CustomModule>，未登记直接拦下。
const APPROVED_CUSTOM_MODULES = new Set<string>(["usage-heatmap", "task-dependency-flow"]);

type Rule =
	| "overlays-import"
	| "base-import"
	| "native-topbar"
	| "native-icon-button"
	| "native-overlay-shell"
	| "backdrop-owned"
	| "css-zindex"
	| "css-fullscreen-overlay"
	| "css-hardcoded-color"
	| "css-override-overlay-motion"
	| "native-control-in-screen"
	| "native-textarea"
	| "unwrapped-form-control"
	| "custom-module-registry";

type Violation = {file: string; line: number; text: string; rule: Rule; hint: string};

// 历史遗留：文件 -> 规则 -> 允许的条数上限。只减不增：重构后条数变少请下调数字，清零请删除该行。
const LEGACY_ALLOWLIST: Record<string, number> = {
	// 现在是空的：40 条历史债已全部清掉。新增违规没有余量，直接失败。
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
	"css-override-overlay-motion": "禁止在业务 CSS 里写 animation: none / transition: none 覆盖底座弹窗与浮层动效（reduced-motion 与聊天区除外）",
	"native-control-in-screen": "非聊天业务页禁止直接裸写 <button> 或 <input>，请改用底座的 Button / Input",
	"native-textarea": "业务代码禁止裸写 <textarea>，请改用 common/TextArea 或 common/DocumentEditor（仅 Composer.tsx 聊天主输入框例外）",
	"unwrapped-form-control": "非聊天业务页的表单控件必须包在 common/FormField 里（搜索框、勾选框、单选框、文件框与隐藏输入除外）",
	"custom-module-registry": "未登记的 CustomModule：只有特殊可视化/定制部件才允许使用，请先加入 APPROVED_CUSTOM_MODULES",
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

// 原生元素上的 role="menu" 与手写浮层菜单壳（*-menu 类）都算绕过底座；底座 Popover 自己可以带 role/类名。
function menuShellHits(text: string){
	const hits: {index: number; text: string}[] = [];
	for (const match of text.matchAll(/<([A-Za-z][\w.]*)\b([^>]*)>/g)){
		const tag = match[1] ?? "";
		const attrs = match[2] ?? "";
		if (tag === "Popover") continue;
		const badRole = /\brole\s*=\s*["']menu["']/.test(attrs);
		const classes = [...attrs.matchAll(/className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)]
			.flatMap(item => (item[1] ?? item[2] ?? item[3] ?? "").split(/\s+/)).filter(Boolean);
		const badShell = classes.some(name => name === "menu" || name === "menu-pop" || name.endsWith("-menu"));
		if (badRole || badShell) hits.push({index: match.index ?? 0, text: match[0]});
	}
	return hits;
}

// 业务代码（除聊天主输入框 Composer.tsx）不得裸写 <textarea>。
function rawTextareaHits(text: string){
	return [...text.matchAll(/<textarea\b[^>]*>/g)].map(match => ({index: match.index ?? 0, text: match[0]}));
}

// 非聊天业务页的文本/选择控件必须被 FormField 包住；搜索框、勾选框、单选框、文件框与隐藏输入不算字段。
function unwrappedFormControls(text: string){
	const hits: {index: number; text: string}[] = [];
	for (const match of text.matchAll(/<(Input|TextArea|input|textarea|select)\b([^>]*)>/g)){
		const attrs = match[2] ?? "";
		if (/\btype\s*=\s*["'](checkbox|radio|file|hidden|search)["']/.test(attrs)) continue;
		let depth = 0;
		for (const tag of (text.slice(0, match.index ?? 0)).matchAll(/<(\/?)FormField\b[^>]*>/g)){
			if (tag[1]) depth -= 1;
			else if (!/\/\s*>$/.test(tag[0])) depth += 1;
		}
		if (depth <= 0) hits.push({index: match.index ?? 0, text: match[0]});
	}
	return hits;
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
	for (const hit of menuShellHits(text)) push(hit.index, hit.text, "native-overlay-shell");
	// 非聊天页不许裸写原生控件：一律走 common/Controls 的 Button / Input（聊天区冻结不动）。
	if (rel(file).startsWith("screens/") && rel(file) !== "screens/ChatScreen.tsx"){
		for (const match of text.matchAll(/<(button|input)\b[^>]*>/g)) push(match.index ?? 0, match[0], "native-control-in-screen");
		for (const hit of unwrappedFormControls(text)) push(hit.index, hit.text, "unwrapped-form-control");
	}
	// 除聊天主输入框外，业务代码不再裸写 textarea；长文本走 TextArea / DocumentEditor。
	if (rel(file) !== "components/composer/Composer.tsx"){
		for (const hit of rawTextareaHits(text)) push(hit.index, hit.text, "native-textarea");
	}
	// 受控逃生舱必须登记，否则说明有人把整页或普通卡片塞进了 CustomModule。
	for (const match of text.matchAll(/<CustomModule\b[^>]*>/g)){
		const id = match[0].match(/registryId\s*=\s*["']([^"']+)["']/)?.[1];
		if (!id || !APPROVED_CUSTOM_MODULES.has(id)) push(match.index ?? 0, match[0], "custom-module-registry");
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
// 把 @media (prefers-reduced-motion…) 整块抹成空格（保留行号）：那里写 animation: none 是正确做法，不算违规。
function blankReducedMotion(text: string){
	let out = "";
	let rest = text;
	for (;;){
		const at = rest.indexOf("@media");
		if (at < 0){ out += rest; break; }
		out += rest.slice(0, at);
		rest = rest.slice(at);
		const brace = rest.indexOf("{");
		const head = brace < 0 ? rest : rest.slice(0, brace);
		if (brace < 0 || !/prefers-reduced-motion/.test(head)){ out += "@"; rest = rest.slice(1); continue; }
		let depth = 0, end = brace;
		for (; end < rest.length; end++){
			if (rest[end] === "{") depth++;
			else if (rest[end] === "}"){ depth--; if (depth === 0){ end++; break; } }
		}
		out += rest.slice(0, end).replace(/[^\n]/g, " ");
		rest = rest.slice(end);
	}
	return out;
}

function scanCss(file: string, violations: Violation[]){
	const raw = readFileSync(file, "utf8");
	const text = blankReducedMotion(raw.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, " "))); // 注释留空行以便定位行号
	for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
		const [whole, selector = "", body = ""] = match;
		const index = match.index ?? 0;
		const push = (rule: Rule, snippet: string) => violations.push({file: rel(file), line: lineAt(text, index + Math.max(0, whole.indexOf(body))), text: snippet.trim().slice(0, 80), rule, hint: HINTS[rule]});
		for (const z of body.matchAll(/z-index\s*:\s*(-?\d+)/g)){
			if (!["0", "1"].includes(z[1] ?? "")) push("css-zindex", `z-index: ${z[1]}`);
		}
		if (/position\s*:\s*fixed/.test(body) && /inset\s*:\s*0/.test(body)) push("css-fullscreen-overlay", "position: fixed + inset: 0");
		for (const colour of body.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)) push("css-hardcoded-color", colour[0]);
		// 业务 CSS 不许用 animation: none / transition: none 把底座弹窗与浮层动效杀掉。
		// 聊天区与输入区是冻结红线（U742552 之前就在那里的规则），不在此规则范围内。
		const motionOff = body.match(/\b(?:animation|transition)\s*:\s*none\b/);
		if (motionOff && !inDir(file, "chat") && !inDir(file, "composer")) push("css-override-overlay-motion", motionOff[0]);
		// 退场也是浮层底座的事：业务 CSS 不许自己给 .closing 写 animation（会与底座的退场缓动打架）。
		const closingMotion = body.match(/\banimation\s*:/);
		if (closingMotion && /\.closing\b/.test(selector) && !inDir(file, "chat") && !inDir(file, "composer")) push("css-override-overlay-motion", `${selector.trim()} 自行写了退场动画`);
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
	const shrinkable: [string, Violation[]][] = [
		...[...grouped.entries()].filter(([id, list]) => list.length < (LEGACY_ALLOWLIST[id] ?? 0)),
		// 键还在但已经一条都不剩：白名单该删行了
		...Object.keys(LEGACY_ALLOWLIST).filter(id => !grouped.has(id)).map((id): [string, Violation[]] => [id, []]),
	];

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

	test("native-overlay-shell 能拦下野生 role=menu 与手写菜单壳，放行底座 Popover",()=>{
		const bad = `<div role="menu"><button/></div>\n<div className="task-menu">x</div>\n<span className="task-row-menu">y</span>`;
		expect(menuShellHits(bad)).toHaveLength(3);
		const ok = `<Popover open onClose={()=>{}} role="menu" className="task-menu"><div className="task-menu-sep"/></Popover>`;
		expect(menuShellHits(ok)).toEqual([]);
	});

	test("native-textarea 拦裸 textarea，unwrapped-form-control 拦未包字段壳的表单控件",()=>{
		expect(rawTextareaHits(`<div><textarea rows={3}/></div>`)).toHaveLength(1);
		expect(unwrappedFormControls(`<div><Input aria-label="名字"/></div>`)).toHaveLength(1);
		expect(unwrappedFormControls(`<FormField label="名字"><Input aria-label="名字"/></FormField>`)).toEqual([]);
		expect(unwrappedFormControls(`<Input type="search" /><Input type="checkbox" /><Input type="file" />`)).toEqual([]);
		expect(unwrappedFormControls(`<FormField label="选择"><select><option>a</option></select></FormField>`)).toEqual([]);
		expect(unwrappedFormControls(`<div><select><option>a</option></select></div>`)).toHaveLength(1);
	});
});
describe("Icon 字面量与空按钮门禁", () => {
	const iconFiles = files.filter(file => file.endsWith(".tsx"));
	const collectKeys = (node: unknown, prefix = "", out = new Set<string>()): Set<string> => {
		if (!node || typeof node !== "object" || Array.isArray(node)) return out;
		for (const [key, value] of Object.entries(node)) {
			const slot = prefix ? `${prefix}.${key}` : key;
			if (typeof value === "string") out.add(slot);
			else if (value && typeof value === "object") collectKeys(value, slot, out);
		}
		return out;
	};
	test("所有字面量 Icon slot 都必须在默认图标表中注册；图标按钮必须带无障碍名称", () => {
		const allowed = collectKeys(DEFAULT_THEME.icons);
		const problems: string[] = [];
		for (const file of iconFiles) {
			const text = readFileSync(file, "utf8");
			for (const match of text.matchAll(/<Icon\b[^>]*\bslot\s*=\s*["']([^"']+)["']/g)) {
				const slot = match[1] ?? "";
				if (!allowed.has(slot)) {
					problems.push(`${rel(file)}:${lineAt(text, match.index ?? 0)} · 未注册图标 slot "${slot}"`);
				}
			}
			for (const match of text.matchAll(/<(Button|IconButton|button)\b([^>]*)>\s*<Icon\b[^>]*\/>\s*<\/\1>/gs)) {
				const attrs = match[2] ?? "";
				if (!/\baria-label\s*=|\btitle\s*=/.test(attrs)) {
					problems.push(`${rel(file)}:${lineAt(text, match.index ?? 0)} · 只有图标没有 aria-label/title 的空壳按钮`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
});
