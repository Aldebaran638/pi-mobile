// frontend-gate 单元测试：mock pi，验证"门禁失败必须强制续跑、通过即放行、且有防死循环上限"。
// 运行：node test/frontend-gate-test.mjs
import ext from "../.pi/extensions/frontend-gate.ts";

const ok = (stdout = "[PASS] CSS-TOKENS\n全部 8 项架构门禁校验通过！") => ({ code: 0, stdout, stderr: "", killed: false, truncated: false });
const bad = (stderr = "[FAIL] JS-SYNTAX: app.js 语法错误") => ({ code: 1, stdout: "部分校验未通过", stderr, killed: false, truncated: false });
const missing = () => ({ code: 1, stdout: "", stderr: "Error: Cannot find module '/elsewhere/tools/check_architecture.mjs'", killed: false, truncated: false });

function makePi(result, opts = {}) {
	let handler = null, settled = null;
	const calls = [];
	const pi = {
		on(event, h) { if (event === "agent_before_settle") handler = h; else if (event === "agent_settled") settled = h; },
		async exec(cmd, args, o) { calls.push({ cmd, args, o }); if (opts.throw) throw new Error("exec boom"); return typeof result === "function" ? result() : result; },
	};
	ext(pi);
	return { handler, settled, calls };
}
function makeCtx({ hasUI = true, cwd = "/repo" } = {}) {
	const notes = [];
	return { cwd, hasUI, signal: undefined, ui: { notify: (m, l) => notes.push({ m, l }) }, notes };
}
const event = (entries = []) => ({ type: "agent_before_settle", entries, continue: false, outcome: "completed", context: { canContinue: true } });

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) { passed++; console.log("  ok - " + name); } else { failed++; console.log("  NOT OK - " + name); } };

// 1) 通过 → 放行
{
	const { handler, calls } = makePi(ok()); const ctx = makeCtx();
	const r = await handler(event(), ctx);
	check("pass 时不追加任何内容", r === undefined);
	check("pass 时确实跑了门禁命令", calls[0].cmd === "node" && calls[0].args.join(" ") === "tools/check_architecture.mjs web");
	check("cwd 用会话目录", calls[0].o.cwd === "/repo");
}
// 2) 失败 → 强制续跑 + 保留既有 entries
{
	const { handler } = makePi(bad()); const ctx = makeCtx();
	const prior = [{ type: "custom", customType: "other", data: 1 }];
	const r = await handler(event(prior), ctx);
	check("fail 时要求 continue", r?.continue === true);
	check("fail 时保留其他扩展的 entries", r?.entries?.[0] === prior[0]);
	const draft = r?.entries?.[1];
	check("fail 时注入内部提醒消息", draft?.type === "custom_message" && draft?.customType === "frontend-gate" && draft?.display === false);
	check("提醒里带门禁输出", /JS-SYNTAX/.test(draft?.content ?? ""));
	check("提醒里带复现命令", /npm run check:frontend/.test(draft?.content ?? ""));
	check("UI 告警一次", ctx.notes.length === 1 && /门禁未通过/.test(ctx.notes[0].m));
}
// 3) 防死循环上限：连续失败 3 次后放行
{
	const { handler } = makePi(bad()); const ctx = makeCtx();
	const seq = [];
	for (let i = 0; i < 5; i++) seq.push(await handler(event(), ctx));
	check("前三次强制续跑", seq.slice(0, 3).every((r) => r?.continue === true));
	check("第四次放行停止", seq[3] === undefined);
	check("放行时有告警", ctx.notes.some((n) => /上限/.test(n.m)));
	// 放行即清零: 本轮不再纠缠, 下一次会话轮次重新获得完整预算
	check("放行后计数清零(新一轮重新计数)", (await handler(event(), ctx))?.continue === true);
}
// 4) 失败后通过 → 计数清零
{
	const { handler } = makePi(bad()); const ctx = makeCtx();
	await handler(event(), ctx);
	const passPi = makePi(ok()); await passPi.handler(event(), makeCtx());
	const again = makePi(bad()); const c2 = makeCtx();
	const rs = [];
	for (let i = 0; i < 4; i++) rs.push(await again.handler(event(), c2));
	check("独立实例每次失败都强制续跑", rs.slice(0, 3).every((r) => r?.continue === true));
	check("第 4 次到达上限放行", rs[3] === undefined);
}
// 5) 非本仓库（检查器不存在）→ 不打扰
{
	const { handler } = makePi(missing()); const ctx = makeCtx();
	check("缺检查器时静默放行", (await handler(event(), ctx)) === undefined && ctx.notes.length === 0);
}
// 6) 超时被杀 → 放行并告警
{
	const { handler } = makePi(() => ({ code: 124, stdout: "", stderr: "", killed: true, truncated: false })); const ctx = makeCtx();
	check("killed 时放行", (await handler(event(), ctx)) === undefined);
	check("killed 时告知用户", /超时/.test(ctx.notes[0]?.m ?? ""));
}
// 7) exec 抛异常 → 放行并告警（fail-open）
{
	const { handler } = makePi(ok(), { throw: true }); const ctx = makeCtx();
	check("exec 抛异常时放行", (await handler(event(), ctx)) === undefined);
	check("exec 抛异常时告警", /无法运行/.test(ctx.notes[0]?.m ?? ""));
}
// 8) 无 UI 时不炸
{
	const { handler } = makePi(bad()); const ctx = makeCtx({ hasUI: false });
	check("hasUI=false 仍强制续跑", (await handler(event(), ctx))?.continue === true);
}
// 9) 用户打断 → 计数复位
{
	const { handler, settled } = makePi(bad()); const ctx = makeCtx();
	await handler(event(), ctx);
	settled({ type: "agent_settled", aborted: true }, ctx);
	check("aborted 后重新给满 3 次机会", (await handler(event(), ctx))?.continue === true);
}
console.log(`\nfrontend-gate: ${passed} ok, ${failed} failed`);
process.exit(failed ? 1 : 0);
