/**
 * dev-branch-guard.ts — 开发分支守卫 + 分支工具（docs/dev-conventions.md §3 的强制执行层）
 *
 * tool_call 钩子：只有处在开发分支（feat/、fix/ 等前缀）才放行 edit / write / bash；
 * main、release/、detached HEAD、非 git 目录等一律拦截（fail-closed）。
 *
 * 因为 bash 也被拦，模型需要一个不经过 bash 的出口，所以这里注册 dev_branch 工具：
 *   dev_branch({action:"current"})              读当前分支
 *   dev_branch({action:"create", name:"feat/x"}) 建并切到开发分支（名字必须带允许前缀）
 *   dev_branch({action:"switch", name:"fix/y"})  切到已有分支
 * dev_branch 本身不受守卫限制，参数逐个校验，绝不拼 shell 字符串。
 *
 * 位置：.pi/extensions/，pi 按会话 cwd 自动发现（`<cwd>/.pi/extensions`），/reload 或新会话生效。
 *
 * 边界（刻意如此，别"顺手优化"掉）：
 *   - 拦的是流程不是安全：扩展与 agent 同权限，bash 之外仍有无数写文件的路子。
 *   - fail-closed：git 不可用、非 git 目录、detached HEAD 都按"不在开发分支"处理。
 *   - 用户自己的 `!command`（user_bash）不经过这里，那是人的输入。
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const DEV_BRANCH_PREFIXES = [
	"feat/",
	"fix/",
	"chore/",
	"docs/",
	"style/",
	"refactor/",
	"test/",
	"perf/",
	"build/",
	"ci/",
];

// 受守卫的工具。bash 在内：它同样能改文件，只留 dev_branch 一个出口。
const GUARDED_TOOLS = new Set(["edit", "write", "bash"]);

const GIT_TIMEOUT_MS = 10_000;
const OUTPUT_TAIL = 2000;

// git 分支名里允许的字符；开头不能是 "-"（会被 git 当选项），也不允许 ".."。
const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

type BranchRead = { kind: "ok"; branch: string } | { kind: "unreadable"; error: string };

function isDevBranch(branch: string): boolean {
	return DEV_BRANCH_PREFIXES.some((prefix) => branch.startsWith(prefix));
}

async function readBranch(pi: ExtensionAPI, cwd: string): Promise<BranchRead> {
	let stdout: string;
	let code: number;
	try {
		const res = await pi.exec("git", ["branch", "--show-current"], { cwd, timeout: GIT_TIMEOUT_MS });
		stdout = res.stdout;
		code = res.code;
	} catch (error) {
		return { kind: "unreadable", error: `git 执行异常：${(error as Error)?.message ?? String(error)}` };
	}
	if (code !== 0) return { kind: "unreadable", error: `git branch --show-current 退出码 ${code}` };
	const branch = stdout.trim();
	if (branch === "") return { kind: "unreadable", error: "detached HEAD（无分支名）" };
	return { kind: "ok", branch };
}

function tail(text: string): string {
	const clean = text.trim();
	return clean.length <= OUTPUT_TAIL ? clean : clean.slice(-OUTPUT_TAIL);
}

function ok(text: string) {
	return { content: [{ type: "text" as const, text }], details: {} };
}

function fail(text: string) {
	return { content: [{ type: "text" as const, text }], details: {}, isError: true };
}

const branchParams = Type.Object({
	action: Type.Union([Type.Literal("current"), Type.Literal("create"), Type.Literal("switch")], {
		description: "current: 读当前分支；create: 建并切到新的开发分支；switch: 切到已有分支",
	}),
	name: Type.Optional(
		Type.String({ description: "分支名。create 必须带开发前缀（如 feat/login）；switch 传已有分支名" }),
	),
});

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		if (!GUARDED_TOOLS.has(event.toolName)) return undefined;

		const read = await readBranch(pi, ctx.cwd);
		if (read.kind === "ok" && isDevBranch(read.branch)) return undefined;

		const reason =
			read.kind === "ok"
				? `dev-branch-guard: 当前分支 "${read.branch}" 不是开发分支（需要 ${DEV_BRANCH_PREFIXES.join(" ")} 之一），已拦截 ${event.toolName}。可用 dev_branch({action:"create",name:"feat/<name>"}) 建分支，或切到已有开发分支。`
				: `dev-branch-guard: 无法确认开发分支（${read.error}），已拦截 ${event.toolName}。需要位于 ${DEV_BRANCH_PREFIXES.join(" ")} 之一的分支上。`;

		if (ctx.hasUI) ctx.ui.notify(reason, "warning");
		return { block: true, reason };
	});

	pi.registerTool({
		name: "dev_branch",
		label: "Dev branch",
		description:
			"查看、创建或切换当前 git 分支。分支守卫拦截 edit/write/bash 时，用它建或切到开发分支（feat/、fix/、chore/ 等前缀）。",
		parameters: branchParams,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (params.action === "current") {
				const read = await readBranch(pi, ctx.cwd);
				return read.kind === "ok" ? ok(`当前分支：${read.branch}`) : fail(`无法读取当前分支：${read.error}`);
			}

			const name = params.name?.trim();
			if (!name) throw new Error(`dev_branch ${params.action} 需要 name`);
			if (!BRANCH_NAME.test(name) || name.includes("..")) throw new Error(`非法分支名：${name}`);
			if (params.action === "create" && !isDevBranch(name))
				throw new Error(`create 只接受开发分支名（${DEV_BRANCH_PREFIXES.join(" ")} 之一），收到：${name}`);

			const args = params.action === "create" ? ["switch", "-c", name] : ["switch", name];
			const res = await pi.exec("git", args, { cwd: ctx.cwd, timeout: GIT_TIMEOUT_MS });
			const output = tail(`${res.stdout}\n${res.stderr}`);
			if (res.code !== 0) return fail(`git ${args.join(" ")} 失败（退出码 ${res.code}）：${output}`);
			return ok(`已切到分支 ${name}${output ? `\n${output}` : ""}`);
		},
	});
}