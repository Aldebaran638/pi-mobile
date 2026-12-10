#!/usr/bin/env node
/**
 * π Mobile 前端架构静态门禁校验脚本 (Architecture Guardrails v1.0)
 * 用法：node check_architecture.mjs [目标目录，默认当前目录]
 *
 * 任何人工或 AI 修改 chat.html / styles.css / app.js 后，均须运行本脚本并全部通过。
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dir = path.resolve(process.argv[2] || ".");
// Legacy theme packs and tests keep using `web`. The React tree has a separate
// AST-aware check, selectable from the same architecture entry point.
if (path.basename(dir) === "frontend") {
	try {
		execFileSync(process.execPath, [path.join(dir, "tools/check-architecture.mjs")], { stdio: "inherit" });
	} catch (error) { process.exit(error.status || 1); }
	process.exit(0);
}

const cssFile = path.join(dir, "styles.css");
// Installed frontend lives in index.html; standalone exports still use chat.html.
const htmlFile = fs.existsSync(path.join(dir, "index.html"))
	? path.join(dir, "index.html")
	: path.join(dir, "chat.html");
const jsFile = path.join(dir, "app.js");

const errors = [];
const warnings = [];

function fail(rule, detail) {
	errors.push(`[FAIL] ${rule}: ${detail}`);
}
function warn(rule, detail) {
	warnings.push(`[WARN] ${rule}: ${detail}`);
}

for (const f of [cssFile, htmlFile, jsFile]) {
	if (!fs.existsSync(f)) {
		console.error(`找不到必需文件: ${f}`);
		process.exit(2);
	}
}

const css = fs.readFileSync(cssFile, "utf8");
const html = fs.readFileSync(htmlFile, "utf8");
const js = fs.readFileSync(jsFile, "utf8");

// ---------------------------------------------------------------------------
// Rule 1: styles.css 令牌定义区之外禁止任何硬编码 #hex / rgb() / rgba()
// ---------------------------------------------------------------------------
const tokenBoundary = css.indexOf("* { box-sizing: border-box;");
if (tokenBoundary === -1) {
	fail("CSS-TOKENS", "未找到令牌区边界 `* { box-sizing: border-box;`，请保持文件顶部令牌区块结构。");
} else {
	const bodyCss = css.slice(tokenBoundary);
	const bodyLines = bodyCss.split(/\r?\n/);
	const lineOffset = css.slice(0, tokenBoundary).split(/\r?\n/).length;
	// 去除注释后检查色值
	let inBlockComment = false;
	bodyLines.forEach((rawLine, idx) => {
		let line = rawLine;
		if (inBlockComment) {
			const end = line.indexOf("*/");
			if (end === -1) return;
			line = line.slice(end + 2);
			inBlockComment = false;
		}
		line = line.replace(/\/\*[\s\S]*?\*\//g, "");
		if (line.includes("/*")) {
			line = line.slice(0, line.indexOf("/*"));
			inBlockComment = true;
		}
		const hexes = line.match(/#[0-9a-fA-F]{3,8}\b/g);
		const rgbs = line.match(/\brgba?\([^)]+\)/g);
		if (hexes) fail("NO-HARDCODED-COLOR", `styles.css:${lineOffset + idx} 存在裸色值 ${hexes.join(", ")}，请改用 Design Token 变量。`);
		if (rgbs) fail("NO-HARDCODED-COLOR", `styles.css:${lineOffset + idx} 存在裸颜色函数 ${rgbs.join(", ")}，请改用 Design Token 变量。`);
	});
}

// ---------------------------------------------------------------------------
// Rule 2: 架构 v2 区域内禁止裸 :hover（必须在 @media (hover: hover) 块内）
// ---------------------------------------------------------------------------
const v2Start = css.indexOf("Architecture v2");
if (v2Start !== -1) {
	const v2Css = css.slice(v2Start);
	const v2Offset = css.slice(0, v2Start).split(/\r?\n/).length;
	const v2Lines = v2Css.split(/\r?\n/);
	let hoverMediaDepth = 0;
	let braceDepth = 0;
	v2Lines.forEach((raw, idx) => {
		const line = raw.replace(/\/\*[\s\S]*?\*\//g, "");
		if (/@media\s*\(\s*hover\s*:\s*hover\s*\)/.test(line)) {
			hoverMediaDepth = braceDepth + 1;
		}
		if (/:hover\b/.test(line) && hoverMediaDepth === 0) {
			fail("MOBILE-HOVER-GUARD", `styles.css:${v2Offset + idx} 在 @media (hover: hover) 外使用了 :hover，移动端会产生粘滞。`);
		}
		const opens = (line.match(/\{/g) || []).length;
		const closes = (line.match(/\}/g) || []).length;
		braceDepth += opens - closes;
		if (hoverMediaDepth > 0 && braceDepth < hoverMediaDepth) hoverMediaDepth = 0;
	});
}

// ---------------------------------------------------------------------------
// Rule 3: chat.html 输入框禁止出现 placeholder
// ---------------------------------------------------------------------------
const taMatch = html.match(/<textarea\b[^>]*id=["']chat-input["'][^>]*>/);
if (!taMatch) {
	fail("CHAT-INPUT-MISSING", "聊天页 HTML 中未找到 #chat-input 输入框。");
} else if (/\bplaceholder\s*=/.test(taMatch[0])) {
	fail("NO-INPUT-PLACEHOLDER", "聊天页 HTML 中 #chat-input 禁止包含 placeholder 默认文本。");
}

// ---------------------------------------------------------------------------
// Rule 4: app.js 必须通过 Node 语法校验，且保留 PiThemeEngine 与标准接口
// ---------------------------------------------------------------------------
try {
	execFileSync(process.execPath, ["--check", jsFile], { stdio: "pipe" });
} catch (err) {
	fail("JS-SYNTAX", `app.js 语法校验失败:\n${err.stderr ? err.stderr.toString() : err.message}`);
}

for (const requiredSymbol of ["window.PiThemeEngine", "THEME_PLUGIN_SCHEMA", "validateThemePlugin", "syncSendReady", "piMotion"]) {
	if (!js.includes(requiredSymbol)) {
		fail("THEME-ENGINE-CONTRACT", `app.js 缺失核心架构符号: ${requiredSymbol}`);
	}
}

// ---------------------------------------------------------------------------
// Rule 5: 禁止在 app.js 中重新引入硬编码思考块星芒 SVG
// ---------------------------------------------------------------------------
if (js.includes("M10 2 Q11.5 8.5 18 10") && js.indexOf("M10 2 Q11.5 8.5 18 10") !== js.lastIndexOf("M10 2 Q11.5 8.5 18 10")) {
	fail("ICON-SINGLE-SOURCE", "app.js 中检测到多处重复硬编码思考星芒 SVG，请统一调用 thinkingIconSvg()。");
}

// Rule 6: 禁止在 app.js 中使用 typeof state（const state 存在 TDZ 风险，应改用 themeStateReady）
if (/typeof\s+state\b/.test(js)) {
	fail("NO-TDZ-TYPEOF-STATE", "app.js 中检测到 typeof state，启动前会命中 const state 的 TDZ 报错，请改用 themeStateReady。");
}

// ---------------------------------------------------------------------------
// Rule 7: styles.css 必须能被解析(括号平衡 + 无游离引号吞规则)
// 一次 `'.tool-trunc {` 的笔误会让浏览器 CSS 错误恢复吞掉后面整段规则,
// 表现是"规则明明写了却不生效", 静态检查必须拦住。
{
	const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
	let depth = 0;
	let minDepth = 0;
	for (const ch of stripped) {
		if (ch === "{") depth++;
		else if (ch === "}") { depth--; if (depth < minDepth) minDepth = depth; }
	}
	if (depth !== 0 || minDepth < 0) {
		fail("CSS-SYNTAX", `styles.css 括号不平衡(净深度 ${depth}, 最浅 ${minDepth}), 浏览器会丢弃出错处的后续规则。`);
	}
	const strayQuote = stripped.split("\n").findIndex((l) => /^\s*['"]/.test(l));
	if (strayQuote >= 0) {
		fail("CSS-SYNTAX", `styles.css 第 ${strayQuote + 1} 行以游离引号开头: ${stripped.split("\n")[strayQuote].slice(0, 60)}`);
	}
}

// ---------------------------------------------------------------------------
// 输出门禁报告
// ---------------------------------------------------------------------------
console.log("========================================");
console.log("  π Mobile 前端架构门禁检查 (Guardrails)");
console.log("========================================");
if (warnings.length) {
	warnings.forEach((w) => console.log(w));
}
if (errors.length) {
	errors.forEach((e) => console.error(e));
	console.error(`\n校验未通过：共发现 ${errors.length} 项架构违规。`);
	process.exit(1);
} else {
	console.log("[PASS] CSS-TOKENS         — 令牌区外零硬编码色值");
	console.log("[PASS] MOBILE-HOVER-GUARD — 移动端零粘滞 :hover");
	console.log("[PASS] NO-INPUT-PLACEHOLDER — 输入框全形态无占位文本");
	console.log("[PASS] JS-SYNTAX          — app.js 语法校验通过");
	console.log("[PASS] THEME-ENGINE-CONTRACT — 主题插件引擎与核心契约完整");
	console.log("[PASS] ICON-SINGLE-SOURCE — 图标单一归口无重复硬编码");
	console.log("[PASS] NO-TDZ-TYPEOF-STATE — 无 typeof state 的 TDZ 隐患");
	console.log("[PASS] CSS-SYNTAX         — 样式表括号平衡且无游离引号");
	console.log("\n全部 8 项架构门禁校验通过！");
}
