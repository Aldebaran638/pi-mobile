// 记录本 Mobile worker 发起的每一次模型调用: 一行一条元数据, 只追加不重写。
// 去重键是 (sessionFile, entryId) —— 会话 JSONL 里条目只物理存在一次。
// 不存正文、灵感、密钥; 未知用量的调用也留记录, 状态标 no-usage / interrupted。
import fs from "node:fs";
import path from "node:path";
import type { AssistantMessage } from "@earendil-works/pi-ai";

const PURPOSES = ["chat", "plan", "execute", "compact"] as const;
type Purpose = (typeof PURPOSES)[number];
const STATUSES = ["ok", "no-usage", "interrupted"] as const;
type Status = (typeof STATUSES)[number];

export type UsageRecord = {
	t: number;
	file: string;
	entry: string | null;
	provider: string;
	model: string;
	purpose: Purpose;
	status: Status;
	usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning?: number };
};

const timeOf = (value: unknown) => {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const parsed = Date.parse(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return Date.now();
};

/** 追加式调用记录器。每个 worker 一个, 共享同一个文件。 */
export class UsageRecorder {
	private readonly file: string;
	private readonly seen = new Set<string>();

	constructor(dir: string) {
		fs.mkdirSync(dir, { recursive: true });
		this.file = path.join(dir, "records.jsonl");
		try {
			for (const line of fs.readFileSync(this.file, "utf8").split("\n")) {
				if (!line) continue;
				const record = JSON.parse(line) as UsageRecord;
				if (record.entry) this.seen.add(`${record.file}\0${record.entry}`);
			}
		} catch { /* 没有文件或读不出来就从头记 */ }
	}

	get path() {
		return this.file;
	}

	record(record: UsageRecord): boolean {
		if (record.entry) {
			const key = `${record.file}\0${record.entry}`;
			if (this.seen.has(key)) return false;
			this.seen.add(key);
		}
		fs.appendFileSync(this.file, JSON.stringify(record) + "\n");
		return true;
	}

	/** 一次普通模型调用(聊天、计划、任务执行)。 */
	recordAssistant(message: AssistantMessage, file: string, purpose: Purpose): boolean {
		return this.record({
			t: timeOf(message.timestamp),
			file,
			entry: message.id,
			provider: message.provider,
			model: message.model,
			purpose,
			status: message.usage ? "ok" : "no-usage",
			usage: message.usage
				? {
						input: message.usage.input,
						output: message.usage.output,
						cacheRead: message.usage.cacheRead,
						cacheWrite: message.usage.cacheWrite,
						reasoning: message.usage.reasoning,
					}
				: undefined,
		});
	}

	/** 压缩摘要的模型调用。result 缺失或没有 usage 时保留 interrupted 记录。 */
	recordCompaction(file: string, result: { usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning?: number } } | undefined, aborted: boolean, model?: { provider: string; id: string }): boolean {
		const usage = result?.usage;
		return this.record({
			t: Date.now(),
			file,
			entry: null,
			provider: model?.provider ?? "unknown",
			model: model?.id ?? "unknown",
			purpose: "compact",
			status: usage ? "ok" : aborted ? "interrupted" : "no-usage",
			usage: usage
				? {
						input: usage.input,
						output: usage.output,
						cacheRead: usage.cacheRead,
						cacheWrite: usage.cacheWrite,
						reasoning: usage.reasoning,
					}
				: undefined,
		});
	}

	/** 回合被中止且没有收到带 usage 的收尾消息: 调用发生了但结果不明。 */
	recordInterrupted(file: string, provider: string, model: string, purpose: Purpose): boolean {
		return this.record({ t: Date.now(), file, entry: null, provider, model, purpose, status: "interrupted" });
	}
}
