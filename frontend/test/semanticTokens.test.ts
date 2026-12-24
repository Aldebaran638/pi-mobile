// 语义层级令牌回归：暗/亮两套都要有文字明度、状态微底与描边、代码芯片和低眩光主按钮，
// 且这些值只从主题变量派生（不写死色值），主题插件改原色即可自动继承。
import {readFileSync} from "node:fs";
import path from "node:path";
import {describe, expect, test} from "vitest";

const styles = path.resolve(process.cwd(), "src", "styles");
const tokensCss = readFileSync(path.join(styles, "tokens.css"), "utf8");
const resetCss = readFileSync(path.join(styles, "reset.css"), "utf8");

const semantic = [
	"--ink-primary", "--ink-secondary", "--ink-muted",
	"--tone-active-bg", "--tone-active-line", "--tone-ok-bg", "--tone-ok-line",
	"--tone-warn-bg", "--tone-warn-line", "--tone-err-bg", "--tone-err-line",
	"--tone-muted-bg", "--tone-muted-line",
	"--code-chip-bg", "--code-chip-fg", "--code-chip-line",
	"--btn-primary-bg", "--btn-primary-bg-hover", "--btn-primary-fg", "--btn-primary-line",
];

// 取出某个顶层选择器块（不含注释），用于区分 :root 与亮色覆写。
function block(css: string, selector: string) {
	const start = css.indexOf(`${selector} {`);
	if (start < 0) return "";
	let depth = 0;
	for (let i = start; i < css.length; i++) {
		if (css[i] === "{") depth++;
		else if (css[i] === "}") {
			depth--;
			if (depth === 0) return css.slice(start + selector.length + 2, i);
		}
	}
	return "";
}
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const declarations = (body: string) => new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map(m => [m[1]!, m[2]!.trim()]));

describe("全主题语义层级令牌", () => {
	const root = declarations(block(stripComments(tokensCss), ":root"));
	const light = declarations(block(stripComments(tokensCss), '[data-theme="light"]'));

	test("暗/亮两套都有全部语义令牌", () => {
		for (const name of semantic) {
			expect(root.get(name), `:root ${name}`).toBeTruthy();
			expect(light.get(name), `light ${name}`).toBeTruthy();
		}
	});

	test("令牌只从主题变量与 color-mix 派生，不含写死色值", () => {
		for (const [name, value] of [...root, ...light]) {
			if (!semantic.includes(name)) continue;
			expect(value, name).toMatch(/var\(--[a-z0-9-]+\)/);
			expect(value, name).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
		}
	});

	test("主按钮只靠半透明语义底表达，默认按钮无描边无底色，保留禁用态", () => {
		expect(resetCss).toMatch(/\.ui-btn\s*\{[^}]*border:\s*0/);
		expect(resetCss).toMatch(/\.ui-btn\s*\{[^}]*background:\s*none/);
		expect(resetCss).toMatch(/\.ui-btn\.primary\s*\{[^}]*background:\s*var\(--btn-primary-bg\)/);
		expect(resetCss).toMatch(/\.ui-btn\.primary\s*\{[^}]*color:\s*var\(--btn-primary-fg\)/);
		expect(resetCss).not.toMatch(/\.ui-btn\.primary\s*\{[^}]*border/);
		expect(resetCss).not.toMatch(/\.ui-btn\.primary\s*\{[^}]*background:\s*var\(--accent\)\s*;/);
		expect(resetCss).toMatch(/\.ui-btn\.primary:not\(:disabled\):hover[^}]*--btn-primary-bg-hover/);
		expect(resetCss).toMatch(/\.ui-btn:not\(:disabled\):active[^}]*transform:\s*scale\(\.94\)/);
		expect(resetCss).toMatch(/button:disabled\s*\{[^}]*opacity/);
		expect(resetCss).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
	});
});
