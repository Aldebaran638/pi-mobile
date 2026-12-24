import {cleanup, fireEvent, render, within} from "@testing-library/react";
import {afterEach, expect, test} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {projectFlow, isProcess} from "../src/domain/projectFlow";
import type {Chat, ChatItem} from "../src/domain/chatModel";
import {emptyChat} from "../src/domain/chatModel";
import {chatReducer} from "../src/domain/chatReducer";

afterEach(cleanup);

function chatOf(items: ChatItem[], streaming = false): Chat {
	return {...emptyChat(), items, streaming};
}
function thinkingParts(prefix: string, count: number) {
	return Array.from({length: count}, (_, index) => ({type: "thinking" as const, text: `${prefix}-${index}`, contentIndex: index}));
}
function assistant(id: string, historyId: string | undefined, parts: Array<{type: string; text?: string; contentIndex?: number}>, stopReason: string | undefined, extra: {streaming?: boolean; usage?: unknown; model?: string; provider?: string; errorMessage?: string; timestamp?: number} = {}): ChatItem {
	return {id, ...(historyId ? {historyId} : {}), kind: "assistant", parts: parts as never, isStreaming: extra.streaming === true,
		...(stopReason ? {stopReason} : {}),
		...(extra.usage !== undefined ? {usage: extra.usage} : {}),
		...(extra.model ? {model: extra.model} : {}),
		...(extra.provider ? {provider: extra.provider} : {}),
		...(extra.errorMessage ? {errorMessage: extra.errorMessage} : {}),
		...(extra.timestamp ? {timestamp: extra.timestamp} : {}),
		enter: "live"};
}
function usageOf(input: number, output: number, cacheRead: number, totalCost: number) {
	return {input, output, cacheRead, cacheWrite: 0, reasoning: 1, totalTokens: input + output + cacheRead,
		cost: {input: 0.01, output: 0.02, cacheRead: 0.001, cacheWrite: 0, total: totalCost, totalFromProvider: false}};
}
function chatReducerSnapshot(chat: Chat, history: unknown[]): Chat {
	return chatReducer(chat, {type: "snapshot", hello: {
		type: "hello", dev: false, history: history as never, models: [],
		historyVersion: {count: history.length, tailId: null},
		state: {open: true, sessionTitle: "旧会话", streaming: false, compacting: false, model: null, permissionMode: "ask", contextUsage: null, drift: false},
	}});
}

function renderChat(chat: Chat) {
	return render(<MessageList chat={chat} sessionFile="/tmp/s.jsonl" holdAnchor={() => () => {}}/>);
}

test("一轮三次模型请求的 90 个过程步骤拆成三段，只有带正文的段保留复制与重试", () => {
	const items: ChatItem[] = [
		{id: "u1", kind: "user", text: "做这件事", images: [], raw: "做这件事", enter: "live"},
		assistant("a0", "h0", thinkingParts("r0", 30), "toolUse"),
		assistant("a1", "h1", thinkingParts("r1", 30), "toolUse"),
		assistant("a2", "h2", [...thinkingParts("r2", 30), {type: "text", text: "最终答复", contentIndex: 30}], "stop"),
	];
	const flow = projectFlow(items, false);
	const turn = flow.find(row => row.kind === "turn");
	if (!turn || turn.kind !== "turn") throw new Error("missing turn");
	expect(turn.segments.map(segment => segment.requestId)).toEqual(["h0", "h1", "h2"]);
	expect(turn.segments.map(segment => segment.hasBody)).toEqual([false, false, true]);
	expect(turn.segments.map(segment => segment.detailAnchorId)).toEqual(["h0:detail", "h1:detail", "h2:detail"]);
	expect(new Set(turn.segments.map(segment => segment.detailAnchorId)).size).toBe(3);
	const [first, second, third] = turn.segments;
	if (!first || !second || !third) throw new Error("missing segments");
	expect(turn.nodes.filter(isProcess)).toHaveLength(90);
	expect(first.nodes.filter(isProcess).every(node => node.requestId === "h0")).toBe(true);
	expect(second.nodes.filter(isProcess).every(node => node.requestId === "h1")).toBe(true);
	expect(third.nodes.filter(isProcess).every(node => node.requestId === "h2")).toBe(true);
	const firstProcess = [...first.nodes].reverse().find(isProcess);
	const secondProcess = [...second.nodes].reverse().find(isProcess);
	expect(firstProcess?.detailAnchorId).toBe("h0:detail");
	expect(secondProcess?.detailAnchorId).toBe("h1:detail");
	expect(third.nodes.find(node => node.kind === "body")?.detailAnchorId).toBe("h2:detail");

	const {container} = renderChat(chatOf(items));
	// 连续过程块合成一个 ProcessBox，展开后详情入口在该请求的过程行内。
	expect(container.querySelectorAll(".process-box")).toHaveLength(1);
	const processBox = container.querySelector(".process-box") as HTMLElement;
	expect(processBox.querySelectorAll(".node-slot")).toHaveLength(90);
	expect(processBox.querySelectorAll(".msg-tools.inline-detail")).toHaveLength(2);
	expect(processBox.querySelectorAll('[aria-label="消息详情"]')).toHaveLength(2);
	expect(container.querySelectorAll(".msg-tools.detail-only")).toHaveLength(2);
	expect(container.querySelectorAll('[aria-label="消息详情"]')).toHaveLength(3);
	expect(container.querySelectorAll('[aria-label="复制这条消息"]')).toHaveLength(1);
	expect(container.querySelectorAll('[aria-label="重试这一轮"]')).toHaveLength(1);
	expect(processBox.getAttribute("class")).not.toContain("expanded");
	fireEvent.click(within(processBox).getByRole("button", {name: /过程 · 90 项/}));
	expect(processBox.classList.contains("expanded")).toBe(true);
	for (const id of ["h0:detail", "h1:detail", "h2:detail"]) expect(container.querySelector(`[id="${id}"]`)).toBeTruthy();
	for (const id of ["h0:detail", "h1:detail"]) {
		const row = container.querySelector(`[id="${id}"]`) as HTMLElement;
		expect(row.classList.contains("inline-detail")).toBe(true);
		const host = row.parentElement as HTMLElement;
		expect(host.classList.contains("process-detail-host")).toBe(true);
		expect(host.querySelector(":scope > details.thinking, :scope > details.tool-exec")).toBeTruthy();
		expect(within(row).queryByLabelText("复制这条消息")).toBeNull();
		expect(within(row).queryByLabelText("重试这一轮")).toBeNull();
		expect(within(row).getByRole("button", {name: "消息详情"})).toBeTruthy();
	}
	fireEvent.click(within(container.querySelector('[id="h0:detail"]') as HTMLElement).getByRole("button", {name: "消息详情"}));
	const opened = container.querySelector('[id="h0:detail"]') as HTMLElement;
	expect(opened.querySelector("[data-open]")).toBeTruthy();
	expect(opened.getAttribute("data-detail-open")).toBe("true");
	expect(opened.querySelector(".request-bill")).toBeTruthy();
});

test("流式进行中的请求不生成详情节点，最后的过程块保持活跃", () => {
	const items: ChatItem[] = [
		{id: "u1", kind: "user", text: "继续", images: [], raw: "继续", enter: "live"},
		assistant("a0", "h0", thinkingParts("done", 2), "toolUse"),
		assistant("a1", undefined, [{type: "thinking", text: "正在想", contentIndex: 0}], undefined, {streaming: true}),
	];
	const flow = projectFlow(items, true);
	const turn = flow.find(row => row.kind === "turn");
	if (!turn || turn.kind !== "turn") throw new Error("missing turn");
	expect(turn.segments).toHaveLength(2);
	const [done, runningSegment] = turn.segments;
	if (!done || !runningSegment) throw new Error("missing segments");
	expect([...done.nodes].reverse().find(isProcess)?.detailAnchorId).toBe("h0:detail");
	expect(runningSegment.complete).toBe(false);
	expect(runningSegment.nodes.some(node => node.detailAnchorId === "live:2:detail")).toBe(false);
	const {container} = renderChat(chatOf(items, true));
	// 跨请求的连续过程仍合成一个 ProcessBox；流式当前段不挂详情。
	expect(container.querySelectorAll(".process-box")).toHaveLength(1);
	const activeProcess = container.querySelector(".process-box") as HTMLElement;
	expect(activeProcess.querySelectorAll(".msg-tools.inline-detail")).toHaveLength(1);
	expect(container.querySelectorAll('[aria-label="消息详情"]')).toHaveLength(1);
	expect(activeProcess.classList.contains("done")).toBe(false);
	expect(activeProcess.classList.contains("active")).toBe(true);
});

test("同一请求有多个正文块时只在最后一个正文块保留一组操作与详情锚点", () => {
	const items: ChatItem[] = [
		{id: "u1", kind: "user", text: "说说", images: [], raw: "说说", enter: "live"},
		assistant("a0", "h0", [{type: "text", text: "第一段", contentIndex: 0}, {type: "text", text: "第二段", contentIndex: 1}], "stop"),
	];
	const {container} = renderChat(chatOf(items));
	expect(container.querySelectorAll(".assistant-bubble")).toHaveLength(2);
	expect(container.querySelectorAll(".msg-tools")).toHaveLength(1);
	expect(container.querySelectorAll('[aria-label="复制这条消息"]')).toHaveLength(1);
	expect(container.querySelector('[id="h0:detail"]')).toBeTruthy();
});


test("三次请求各自展开自己的账单，金额/模型/命中率不串也不重复", () => {
	const items: ChatItem[] = [
		{id: "u1", kind: "user", text: "做三件事", images: [], raw: "做三件事", enter: "live"},
		assistant("a0", "bill-0", thinkingParts("b0", 2), "toolUse", {model: "model-a", provider: "provider-a", usage: usageOf(50, 10, 50, 0.011), timestamp: 1000}),
		assistant("a1", "bill-1", thinkingParts("b1", 2), "toolUse", {model: "model-b", provider: "provider-b", usage: usageOf(30, 5, 0, 0.022), timestamp: 2000}),
		assistant("a2", "bill-2", [...thinkingParts("b2", 2), {type: "text", text: "答复", contentIndex: 2}], "stop", {model: "model-c", provider: "provider-c", usage: usageOf(60, 20, 20, 0.033), timestamp: 3000}),
	];
	const {container} = renderChat(chatOf(items));
	expect(container.querySelectorAll(".process-box")).toHaveLength(1);
	const processBox = container.querySelector(".process-box") as HTMLElement;
	expect(container.querySelectorAll(".request-bill")).toHaveLength(0);
	fireEvent.click(within(processBox).getByRole("button", {name: /过程 · 6 项/}));
	const rows = ["bill-0:detail", "bill-1:detail", "bill-2:detail"].map(id => container.querySelector(`[id="${id}"]`) as HTMLElement);
	for (const row of rows) {
		expect(row).toBeTruthy();
		expect(row.querySelector(".request-bill")).toBeNull();
		expect(within(row).getAllByRole("button", {name: "消息详情"})).toHaveLength(1);
	}
	expect(processBox.contains(rows[0]!)).toBe(true);
	expect(processBox.contains(rows[1]!)).toBe(true);
	expect(processBox.contains(rows[2]!)).toBe(false);
	const expected = [
		{model: "model-a · provider-a", input: "50", rate: "50%", cost: "目录价估算 ≈$0.011", output: "10"},
		{model: "model-b · provider-b", input: "30", rate: "0%", cost: "目录价估算 ≈$0.022", output: "5"},
		{model: "model-c · provider-c", input: "60", rate: "25%", cost: "目录价估算 ≈$0.033", output: "20"},
	];
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index]!;
		const want = expected[index]!;
		fireEvent.click(within(row).getByRole("button", {name: "消息详情"}));
		const bills = row.querySelectorAll(".request-bill");
		expect(bills).toHaveLength(1);
		const bill = bills[0] as HTMLElement;
		expect(bill.textContent).toContain(want.model);
		expect(within(bill).getByText("输入").parentElement?.textContent).toBe(`输入${want.input}`);
		expect(within(bill).getByText("输出").parentElement?.textContent).toBe(`输出${want.output}`);
		expect(within(bill).getByText("缓存命中率").parentElement?.textContent).toContain(want.rate);
		expect(within(bill).getByText("费用").parentElement?.textContent).toContain(want.cost);
		for (let other = 0; other < rows.length; other++) {
			if (other <= index) expect(rows[other]!.querySelectorAll(".request-bill")).toHaveLength(1);
			else expect(rows[other]!.querySelectorAll(".request-bill")).toHaveLength(0);
		}
	}
	expect(container.querySelectorAll(".request-bill")).toHaveLength(3);
});

test("旧快照与老历史没有用量：详情写未记录用量、不补 0，旧 deferred 仍能打开", () => {
	const legacyDeferred={id:"old-deferred",kind:"deferred" as const,historyId:"old-d",timestamp:new Date(1000).toISOString(),itemKind:"assistant",bytes:2048,model:"legacy-model",provider:"legacy-provider",parts:[{type:"text" as const,text:""}]};
	const oldHistory=[{...legacyDeferred}];
	const chat=chatReducerSnapshot(emptyChat(), oldHistory);
	const {container}=renderChat(chat);
	const row=container.querySelector('[id="old-d:detail"]') as HTMLElement;
	expect(row).toBeTruthy();
	expect(row.classList.contains("inline-detail")).toBe(true);
	expect(row.parentElement?.querySelector(":scope > .body-load-row")).toBeTruthy();
	expect(row.querySelector(".request-bill")).toBeNull();
	fireEvent.click(within(row).getByRole("button", {name: "消息详情"}));
	const bill=row.querySelector(".request-bill") as HTMLElement;
	expect(bill).toBeTruthy();
	expect(within(bill).getByText("未记录用量")).toBeTruthy();
	expect(bill.textContent).toContain("legacy-model · legacy-provider");
	expect(within(bill).getByText("费用").parentElement?.textContent).toContain("费用未知");
	expect(within(bill).getByText("缓存命中率").parentElement?.textContent).toContain("—");
	expect(within(bill).getByText("未记录")).toBeTruthy();
});

test("老历史 assistant 没有 usage 时仍显示正文详情，写明未记录用量而不是 0", () => {
	const oldHistory=[{kind:"assistant" as const,historyId:"old-a",timestamp:new Date(1000).toISOString(),parts:[{type:"text" as const,text:"很久以前的回复"}],stopReason:"stop"}];
	const chat=chatReducerSnapshot(emptyChat(), oldHistory);
	const {container}=renderChat(chat);
	const row=container.querySelector('[id="old-a:detail"]') as HTMLElement;
	expect(row).toBeTruthy();
	expect(within(row).getByLabelText("复制这条消息")).toBeTruthy();
	expect(within(row).getByLabelText("消息详情")).toBeTruthy();
	expect(row.querySelector(".request-bill")).toBeNull();
	fireEvent.click(within(row).getByLabelText("消息详情"));
	const bill=row.querySelector(".request-bill") as HTMLElement;
	expect(within(bill).getByText("正常")).toBeTruthy();
	expect(within(bill).getByText("未记录用量")).toBeTruthy();
	expect(within(bill).getByText("费用").parentElement?.textContent).toContain("费用未知");
	expect(bill.textContent).not.toMatch(/合计\s*0|输入\s*0/);
});
