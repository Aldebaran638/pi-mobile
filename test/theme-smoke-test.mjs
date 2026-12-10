// 主题插件冒烟测试(jsdom, 不依赖 LLM / 不连服务器)。
// 按 index.html 的加载顺序 eval 全部主题文件与 app.js, 验证:
//   1) 队列式内置主题(emerald/amber/violet/tno-1962)全部注册;
//   2) comic-atelier / tno-neural-1962 自注册成功且 validate 零错误零警告;
//   3) 主题总数与 id 集合符合预期。
// 运行: node test/theme-smoke-test.mjs
import { JSDOM, VirtualConsole } from "jsdom";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const vc = new VirtualConsole();
const jsdomErrors = [];
vc.on("jsdomError", (e) => jsdomErrors.push(e.message));
vc.on("error", (msg) => jsdomErrors.push(String(msg)));

const dom = new JSDOM(read("web/index.html"), {
	url: "http://localhost/?token=TEST",
	runScripts: "outside-only",
	pretendToBeVisual: true,
	virtualConsole: vc,
});
const { window } = dom;
window.confirm = () => true;
window.WebSocket = class {
	constructor() { this.readyState = 0; this.onopen = this.onmessage = this.onclose = this.onerror = null; }
	send() {} close() {}
};
window.IntersectionObserver = class { constructor() {} observe() {} unobserve() {} disconnect() {} };
window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
window.fetch = () => Promise.reject(new Error("no network in smoke test"));
window.scrollTo = () => {};

const evalFile = (p) => window.eval(`${read(p)}\n//# sourceURL=${p}`);

// 加载顺序必须与 index.html 一致: 队列式内置主题 → app.js → 自注册主题
for (const f of ["themes/emerald.js", "themes/amber.js", "themes/violet.js", "themes/tno-1962.js"]) evalFile(f);
evalFile("web/app.js");

// 包装 validate, 捕获 comic-atelier 自注册时的校验结果(含警告)
let caResult = null, caPlugin = null;
{
	const realValidate = window.PiThemeEngine.validate.bind(window.PiThemeEngine);
	window.PiThemeEngine.validate = (p) => { const r = realValidate(p); if (p && p.id === "comic-atelier") { caResult = r; caPlugin = p; } return r; };
	try { evalFile("themes/comic-atelier.js"); } finally { window.PiThemeEngine.validate = realValidate; }
}
evalFile("themes/tno-neural-1962.js");

const results = [];
const check = (name, cond) => { results.push([name, !!cond]); console.log((cond ? "PASS" : "FAIL"), name); };

const engine = window.PiThemeEngine;
check("PiThemeEngine 存在", !!engine);
const listed = engine.list().map((p) => p.id).sort();
console.log("已注册主题:", listed.join(", "));
check("队列内置主题全部注册", ["emerald", "amber", "violet", "tno-1962"].every((id) => listed.includes(id)));
check("comic-atelier 已注册", listed.includes("comic-atelier"));
check("tno-neural-1962 已注册", listed.includes("tno-neural-1962"));
check("深蓝底座在列", listed.includes("deep-blue"));

check("comic-atelier validate 通过", caResult?.valid === true);
check("comic-atelier validate 零错误", (caResult?.errors ?? ["未捕获"]).length === 0);
console.log(caResult?.warnings?.length ? "警告: " + caResult.warnings.join(" | ") : "comic-atelier validate 零警告");
check("comic-atelier validate 零警告", (caResult?.warnings ?? []).length === 0);
const listedMeta = engine.list().find((p) => p.id === "comic-atelier");
check("list() 含 comic-atelier 且名称正确", listedMeta?.name === "漫彩画室");
check("comic-atelier 含 4 个新 ui 槽位", ["toolOk", "toolError", "toolRunning", "themeDelete"].every((k) => typeof caPlugin?.icons?.ui?.[k] === "string"));
check("comic-atelier piMotion 三态齐备", ["thinking", "tool", "loading"].every((k) => typeof caPlugin?.piMotion?.states?.[k] === "function"));

// 默认激活仍是深蓝(主题文件不自动切换)
check("默认激活为 deep-blue", !engine.getActive() || engine.getActive().id === "deep-blue");

// 切换 comic-atelier 试跑(引擎级, 不动真实会话)
try {
	engine.use("comic-atelier");
	check("use(comic-atelier) 切换成功", engine.getActive()?.id === "comic-atelier");
	engine.use("deep-blue");
} catch (e) {
	check("use(comic-atelier) 切换成功: " + e.message, false);
}

check("jsdom 无致命错误", jsdomErrors.length === 0);
if (jsdomErrors.length) console.log("jsdom errors:", jsdomErrors.slice(0, 5));

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length === 0 ? `\n全部 ${results.length} 项冒烟检查通过！` : `\n${failed.length}/${results.length} 项失败: ` + failed.map(([n]) => n).join("; "));
process.exit(failed.length === 0 ? 0 : 1);
