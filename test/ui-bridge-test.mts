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

	// 5. question: 回归"对话框不存在或已超时"——pi 的问题 id 不得覆盖对话框 id
	const pq = ui.question({ id: "pi-q-uuid-1", question: "选一个?", options: [{ label: "A" }], multiSelect: false, canDefer: true });
	const qmsg = sent.find((m) => m.type === "ui-question");
	check("question 发出 ui-question", !!qmsg);
	check("question payload.id 是对话框 id(dlg-N)", /^dlg-\d+$/.test(qmsg?.payload?.id ?? ""));
	check("question payload.questionId 携带 pi 问题 id", qmsg?.payload?.questionId === "pi-q-uuid-1");
	ui.answer(qmsg.payload.id, { status: "answered", answer: "A", customAnswer: "A" });
	const qres = await pq;
	check("question 解析为回答对象", qres?.status === "answered" && qres?.answer === "A");

	// 6. question 超时/丢弃: undefined 必须映射为 cancelled(回归 pi 读 answer.status 崩溃)
	const pq2 = ui.question({ id: "pi-q-uuid-2", question: "再选一个?", multiSelect: false, canDefer: false });
	const qmsg2 = sent.filter((m) => m.type === "ui-question").at(-1);
	ui.discardAll();
	const qres2 = await pq2;
	check("discardAll 后 question 映射为 cancelled", qres2?.status === "cancelled");

	// 7. 超时: 未 answer 的 dialog 60s 超时(这里用 discardAll 模拟)
	const p5 = ui.select("超时测试", ["X", "Y"]);
	const id5 = sent.find((m) => m.type === "ui-select" && m.payload.title === "超时测试").payload.id;
	ui.discardAll();
	check("discardAll 后 select 解析 undefined(取消语义不变)", (await p5) === undefined);

	console.log(`\n${fail === 0 ? "PASS ✓" : "FAIL ✗"}  (${pass} 通过, ${fail} 失败)`);
	process.exit(fail === 0 ? 0 : 1);
})();
