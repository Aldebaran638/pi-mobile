// 单元测试: MobileUIContext 的 select/confirm/input/editor 阻塞-解析全链路。
// 不依赖模型: 直接 mock send, 调 ui.select → 断言发出 ui-select → 调 ui.answer → 断言 promise 解析。
import { MobileUIContext } from "../server/ui-bridge.mts";

// mock send: 记录发出的消息
const sent = [];
const ui = new MobileUIContext(() => (type, payload) => sent.push({ type, payload }));

let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : fail++; console.log((cond ? "  ✓ " : "  ✗ ") + name); }

// 1. select: 阻塞直到 answer
(async () => {
	const p = ui.select("选一个", ["A", "B", "C"]);
	// 此时 select 还没返回(pending), 应该已发出 ui-select
	check("select 发出 ui-select", sent.some((m) => m.type === "ui-select" && m.payload.title === "选一个" && JSON.stringify(m.payload.options) === '["A","B","C"]'));
	const id = sent.find((m) => m.type === "ui-select").payload.id;
	check("select 带 id", typeof id === "string" && id.length > 0);
	// answer 前不应 resolve
	let resolved = false;
	p.then(() => (resolved = true));
	await new Promise((r) => setTimeout(r, 30));
	check("answer 前 select 未解析", !resolved);
	// answer → 解析
	const okAnswer = ui.answer(id, "B");
	check("answer 返回 true", okAnswer === true);
	const val = await p;
	check("select 解析为 'B'", val === "B");
	// 重复 answer → false
	check("重复 answer 返回 false", ui.answer(id, "X") === false);

	// 2. confirm
	const pc = ui.confirm("确认?", undefined);
	const cid = sent.find((m) => m.type === "ui-confirm").payload.id;
	check("confirm 发出 ui-confirm", true);
	ui.answer(cid, true);
	check("confirm 解析为 true", (await pc) === true);

	// 3. input
	const pi = ui.input("输入", "提示");
	const iid = sent.find((m) => m.type === "ui-input").payload.id;
	ui.answer(iid, "hello");
	check("input 解析为 'hello'", (await pi) === "hello");

	// 4. editor
	const pe = ui.editor("编辑", "prefill");
	const eid = sent.find((m) => m.type === "ui-editor").payload.id;
	check("editor 带 prefill", sent.find((m) => m.type === "ui-editor").payload.prefill === "prefill");
	ui.answer(eid, "edited");
	check("editor 解析为 'edited'", (await pe) === "edited");

	// 5. 超时: 未 answer 的 dialog 60s 超时(这里用 discardAll 模拟)
	const p5 = ui.select("超时测试", ["X", "Y"]);
	const id5 = sent.find((m) => m.type === "ui-select" && m.payload.title === "超时测试").payload.id;
	ui.discardAll();
	check("discardAll 后 resolve undefined", (await p5) === undefined);

	console.log(`\n${fail === 0 ? "PASS ✓" : "FAIL ✗"}  (${pass} 通过, ${fail} 失败)`);
	process.exit(fail === 0 ? 0 : 1);
})();
