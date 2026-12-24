import {cleanup, fireEvent, render, within} from "@testing-library/react";
import {afterEach, expect, test} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {projectFlow, isProcess} from "../src/domain/projectFlow";
import type {Chat, ChatItem} from "../src/domain/chatModel";
import {emptyChat} from "../src/domain/chatModel";

afterEach(cleanup);

function chatOf(items: ChatItem[], streaming = false): Chat {
	return {...emptyChat(), items, streaming};
}
function thinkingParts(prefix: string, count: number) {
	return Array.from({length: count}, (_, index) => ({type: "thinking" as const, text: `${prefix}-${index}`, contentIndex: index}));
}
function assistant(id: string, historyId: string | undefined, parts: Array<{type: string; text?: string; contentIndex?: number}>, stopReason: string | undefined, streaming = false): ChatItem {
	return {id, ...(historyId ? {historyId} : {}), kind: "assistant", parts: parts as never, isStreaming: streaming,
		...(stopReason ? {stopReason} : {}), enter: "live"};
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
	expect(turn.nodes.filter(node => node.kind === "requestDetail")).toHaveLength(2);
	expect(third.nodes.find(node => node.kind === "body")?.detailAnchorId).toBe("h2:detail");

	const {container} = renderChat(chatOf(items));
	expect(container.querySelectorAll(".process-box")).toHaveLength(3);
	expect(container.querySelectorAll(".msg-tools.detail-only")).toHaveLength(2);
	expect(container.querySelectorAll('[aria-label="消息详情"]')).toHaveLength(3);
	expect(container.querySelectorAll('[aria-label="复制这条消息"]')).toHaveLength(1);
	expect(container.querySelectorAll('[aria-label="重试这一轮"]')).toHaveLength(1);
	for (const id of ["h0:detail", "h1:detail", "h2:detail"]) expect(container.querySelector(`[id="${id}"]`)).toBeTruthy();
	for (const id of ["h0:detail", "h1:detail"]) {
		const row = container.querySelector(`[id="${id}"]`) as HTMLElement;
		expect(within(row).queryByLabelText("复制这条消息")).toBeNull();
		expect(within(row).queryByLabelText("重试这一轮")).toBeNull();
		expect(within(row).getByRole("button", {name: "消息详情"})).toBeTruthy();
	}
	fireEvent.click(within(container.querySelector('[id="h0:detail"]') as HTMLElement).getByRole("button", {name: "消息详情"}));
	expect(container.querySelector('[id="h0:detail"] [data-open]')).toBeTruthy();
});

test("流式进行中的请求不生成详情节点，最后的过程块保持活跃", () => {
	const items: ChatItem[] = [
		{id: "u1", kind: "user", text: "继续", images: [], raw: "继续", enter: "live"},
		assistant("a0", "h0", thinkingParts("done", 2), "toolUse"),
		assistant("a1", undefined, [{type: "thinking", text: "正在想", contentIndex: 0}], undefined, true),
	];
	const flow = projectFlow(items, true);
	const turn = flow.find(row => row.kind === "turn");
	if (!turn || turn.kind !== "turn") throw new Error("missing turn");
	expect(turn.segments).toHaveLength(2);
	const [done, runningSegment] = turn.segments;
	if (!done || !runningSegment) throw new Error("missing segments");
	expect(done.nodes.some(node => node.kind === "requestDetail")).toBe(true);
	expect(runningSegment.complete).toBe(false);
	expect(runningSegment.nodes.some(node => node.kind === "requestDetail" || node.kind === "body")).toBe(false);
	const {container} = renderChat(chatOf(items, true));
	expect(container.querySelectorAll(".process-box")).toHaveLength(2);
	expect(container.querySelectorAll('[aria-label="消息详情"]')).toHaveLength(1);
	const running = container.querySelectorAll(".process-box")[1];
	expect(running?.classList.contains("done")).toBe(false);
	expect(running?.classList.contains("active")).toBe(true);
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
