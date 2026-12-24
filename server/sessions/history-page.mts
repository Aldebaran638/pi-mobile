// 历史分页与按需加载骨架：保留原 kind 与配对字段，只剥离大体积正文，展开时再取完整条目。

const HISTORY_PAGE_ITEMS = 40;
const HISTORY_PAGE_BYTES = 192 * 1024;
const HISTORY_INLINE_BYTES = 24 * 1024;

// 大项只剥离正文，保留原 kind 与配对所需骨架；展开时再按 historyId 拉完整条目。
export function historyWireItem(item: Record<string, unknown>) {
	const bytes = Buffer.byteLength(JSON.stringify(item));
	if (bytes <= HISTORY_INLINE_BYTES) return { wire: item, bytes };
	const base = { historyId: item.historyId, timestamp: item.timestamp, bodyDeferred: true, deferredBytes: bytes };
	const kind = item.kind;
	if (kind === "toolResult") {
		return { wire: { ...base, kind, toolCallId: item.toolCallId, toolName: item.toolName, isError: item.isError }, bytes };
	}
	if (kind === "bash") {
		return { wire: { ...base, kind, command: item.command, exitCode: item.exitCode, cancelled: item.cancelled, excluded: item.excluded, truncated: item.truncated }, bytes };
	}
	if (kind === "compaction" || kind === "branch") {
		return { wire: { ...base, kind, tokensBefore: item.tokensBefore }, bytes };
	}
	if (kind === "assistant") {
		const parts = Array.isArray(item.parts) ? item.parts.map(part => {
			const entry = part && typeof part === "object" ? part as Record<string, unknown> : {};
			return entry.type === "toolCall" ? entry : { type: entry.type, text: "" };
		}) : [];
		return { wire: { ...base, kind, messageTimestamp: item.messageTimestamp, model: item.model, provider: item.provider, ...(item.usage !== undefined && item.usage !== null ? { usage: item.usage } : {}), stopReason: item.stopReason, errorMessage: item.errorMessage, parts }, bytes };
	}
	if (kind === "custom") return { wire: { ...base, kind, customType: item.customType }, bytes };
	if (kind === "user") return { wire: { ...base, kind, ...(item.images ? { images: item.images } : {}) }, bytes };
	if (kind === "system") return { wire: { ...base, kind, tone: item.tone, label: item.label }, bytes };
	return { wire: { kind: "deferred", historyId: item.historyId, timestamp: item.timestamp, itemKind: kind, bytes }, bytes };
}

// Item IDs are session-log entry IDs, so appending a new turn does not move the cursor.
export function historyPage(history: any[], sessionFile: string | undefined, before?: string) {
	const end = before ? history.findIndex(item => item.historyId === before) : history.length;
	if (end < 0) throw new Error("history cursor no longer exists");
	const page: any[] = [];
	let size = 0;
	let start = end;
	while (start > 0 && page.length < HISTORY_PAGE_ITEMS) {
		const item = history[start - 1];
		const { wire: wireItem, bytes: wireBytes } = historyWireItem(item);
		if (page.length && size + wireBytes > HISTORY_PAGE_BYTES) break;
		page.unshift(wireItem);
		size += wireBytes;
		start--;
	}
	return {
		history: page,
		historyPage: { sessionFile, before: start > 0 ? history[start].historyId : null, total: history.length },
	};
}
