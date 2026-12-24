// 单元测试: MobileUIContext 的 select/confirm/input/editor 阻塞-解析全链路。
// 不依赖模型: 直接 mock send, 调 ui.select → 断言发出 ui-select → 调 ui.answer → 断言 promise 解析。
import { mock } from "node:test";
import { MobileUIContext } from "../server/agent/ui-bridge.mts";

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
	check("错误类型的应答不能批准确认框", !ui.answer(cid, true, "ui-select-answer") && ui.pendingCount === 1);
	ui.answer(cid, true, "ui-confirm-answer");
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
	check("缺少正文的回答保留原问题", !ui.answer(qmsg.payload.id, {status:"answered"}) && ui.pendingCount === 1);
	ui.answer(qmsg.payload.id, { status: "answered", answer: "A", customAnswer: "A" });
	const qres = await pq;
	check("question 解析为回答对象", qres?.status === "answered" && qres?.answer === "A");

	// 5b. 批量问答：整批跳过与「已答 + 跳过」混合都算合法提交，不能报对话框不存在。
	const batchRequests = [
		{ id: "bq-1", question: "Q1?", multiSelect: false, canDefer: false },
		{ id: "bq-2", question: "Q2?", multiSelect: false, canDefer: false },
	];
	const pb = ui.askQuestions(batchRequests);
	const bmsg = sent.filter((m) => m.type === "ui-batch").at(-1);
	check("askQuestions 发出 ui-batch", !!bmsg && bmsg.payload.questions?.length === 2);
	check("残缺批次仍被拒绝", !ui.answer(bmsg.payload.id, { answers: [{ status: "skipped" }] }, "ui-batch-answer") && ui.pendingCount === 1);
	check("整批跳过被接受", ui.answer(bmsg.payload.id, { answers: [{ status: "skipped" }, { status: "skipped" }] }, "ui-batch-answer"));
	const bres = await pb;
	check("整批跳过解析为 skipped", bres?.length === 2 && bres.every((answer) => answer.status === "skipped"));
	const pbMixed = ui.askQuestions(batchRequests);
	const bmsgMixed = sent.filter((m) => m.type === "ui-batch").at(-1);
	check("已答与跳过混合被接受", ui.answer(bmsgMixed.payload.id, { answers: [{ status: "answered", answer: "A", options: [1] }, { status: "skipped" }] }, "ui-batch-answer"));
	const bresMixed = await pbMixed;
	check("混合批次保留各题状态", bresMixed?.[0].status === "answered" && bresMixed?.[1].status === "skipped");

	// 6. question 超时/丢弃: undefined 必须映射为 cancelled(回归 pi 读 answer.status 崩溃)
	const pq2 = ui.question({ id: "pi-q-uuid-2", question: "再选一个?", multiSelect: false, canDefer: false });
	const qmsg2 = sent.filter((m) => m.type === "ui-question").at(-1);
	ui.discardAll();
	const qres2 = await pq2;
	check("discardAll 后 question 映射为 cancelled", qres2?.status === "cancelled");

	// 7. 默认无限期等待；只有显式 deadline 或用户取消才结束。
	mock.timers.enable({apis:["setTimeout"]});
	const controller = new AbortController();
	const waiting = ui.question({id:"q",question:"等待",multiSelect:false,canDefer:false},{signal:controller.signal});
	const original = sent.at(-1).payload.id;
	const review = ui.reviewPlan(["Stay","Execute","Refine"],{model:"local/work"});
	mock.timers.tick(86_400_000);
	ui.replay();
	check("离线一天重连仍然是原问题，计划审批排队", ui.pendingCount===2 && sent.at(-1).payload.id===original);
	controller.abort();
	check("取消问题后才出现计划",(await waiting).status==="cancelled" && sent.at(-1).payload.title==="执行计划");
	const reviewId=sent.at(-1).payload.id;
	mock.timers.tick(86_400_000);
	check("计划没有默认超时",ui.pendingCount===1 && ui.answer(reviewId,{choice:"Execute",model:"local/custom",thinkingLevel:"high"}));
	check("执行参数保留",(await review).execution?.thinkingLevel==="high");
	const deadline=ui.select("扩展指定时限",["选项"],{timeout:5000});
	mock.timers.tick(5000);
	check("尊重显式时限",(await deadline)===undefined && ui.pendingCount===0);
	mock.timers.reset();
	const p5 = ui.select("超时测试", ["X", "Y"]);
	const id5 = sent.find((m) => m.type === "ui-select" && m.payload.title === "超时测试").payload.id;
	ui.discardAll();
	check("discardAll 后 select 解析 undefined(取消语义不变)", (await p5) === undefined);


	// 4. 交接前只释放计划审阅；用户正在回答的问题不能丢。
	{
	const sent2 = [];
	const ui2 = new MobileUIContext(() => (type, payload) => sent2.push({ type, payload }));
	const review = ui2.reviewPlan(["Stay", "Execute", "Edit"], { model: "local/normal" });
	const question = ui2.question({ id: "q-1", question: "还在等回答", multiSelect: false, canDefer: false });
	await new Promise((r) => setTimeout(r, 30));
	check("计划审阅与问题同时挂起", ui2.pendingCount === 2);
	check("只释放计划审阅", ui2.releasePlanReviews() === 1);
	check("计划审阅解析为没有决定", JSON.stringify(await review) === "{}");
	check("问题仍然等待", ui2.pendingCount === 1);
	ui2.answer(sent2.find((m) => m.type === "ui-question")!.payload.id, { status: "answered", answer: "保留" }, "ui-question-answer");
	check("问题照常回答", (await question).status === "answered");
	}

	console.log(`\n${fail === 0 ? "PASS ✓" : "FAIL ✗"}  (${pass} 通过, ${fail} 失败)`);
	process.exit(fail === 0 ? 0 : 1);
})();
