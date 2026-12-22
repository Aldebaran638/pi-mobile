// 只读汇总 AI 用量记录文件(UsageRecorder 写入的 records.jsonl)。
// 分页明细 + 按天/按模型/按用途聚合; 未知用量的请求单列, 不混进总量。
import fs from "node:fs";
import path from "node:path";
import type { UsageRecord } from "./ai-usage.mts";

const localDate = (time: number) => {
	const date = new Date(time);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

type Totals = { requests: number; input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
const zero: Totals = { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
const addTotals = (target: Totals, record: UsageRecord) => {
	target.requests += 1;
	if (record.usage) {
		target.input += record.usage.input;
		target.output += record.usage.output;
		target.cacheRead += record.usage.cacheRead;
		target.cacheWrite += record.usage.cacheWrite;
		target.total += record.usage.input + record.usage.output + record.usage.cacheRead + record.usage.cacheWrite;
	}
};

export type AiUsageQuery = {
	from?: string;
	to?: string;
	provider?: string;
	model?: string;
	purpose?: string;
	page?: number;
	pageSize?: number;
};

export type AiUsageResult = {
	coverage: { firstAt: string | null; lastAt: string | null };
	days: ({ date: string } & Totals)[];
	hours: { hour: number; requests: number; total: number }[];
	models: ({ provider: string; model: string } & Totals)[];
	purposes: Record<string, Totals>;
	unknown: { requests: number; noUsage: number; interrupted: number };
	totalKnown: Totals;
	records: { total: number; page: number; pageSize: number; items: UsageRecord[] };
};

export function aiUsageQuery(file: string, query: AiUsageQuery = {}, unattributedFile?: string): AiUsageResult & { unattributed: { requests: number; providers: string[]; firstAt: string | null; lastAt: string | null } } {
	const records: UsageRecord[] = [];
	try {
		for (const line of fs.readFileSync(file, "utf8").split("\n")) {
			if (!line) continue;
			try { records.push(JSON.parse(line) as UsageRecord); } catch { /* 坏行跳过 */ }
		}
	} catch { /* 没有记录文件就返回空 */ }

	const filtered = records.filter((record) => {
		if (query.provider && record.provider !== query.provider) return false;
		if (query.model && record.model !== query.model) return false;
		if (query.purpose && record.purpose !== query.purpose) return false;
		if (query.from && record.t < Date.parse(query.from)) return false;
		if (query.to && record.t >= Date.parse(query.to) + 24 * 3600 * 1000) return false;
		return true;
	});
	filtered.sort((a, b) => a.t - b.t);

	const days = new Map<string, { date: string } & Totals>();
	const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, requests: 0, total: 0 }));
	const models = new Map<string, { provider: string; model: string } & Totals>();
	const purposes: Record<string, Totals> = {};
	const unknown = { requests: 0, noUsage: 0, interrupted: 0 };
	const totalKnown: Totals = { ...zero };
	for (const record of filtered) {
		if (record.usage) addTotals(totalKnown, record);
		else {
			unknown.requests += 1;
			if (record.status === "interrupted") unknown.interrupted += 1;
			else unknown.noUsage += 1;
		}
		const date = localDate(record.t);
		const day = days.get(date) ?? { date, ...zero };
		addTotals(day, record);
		days.set(date, day);
		const hour = hours[new Date(record.t).getHours()];
		hour.requests += 1;
		if (record.usage) hour.total += record.usage.input + record.usage.output + record.usage.cacheRead + record.usage.cacheWrite;
		const modelKey = `${record.provider}\0${record.model}`;
		const model = models.get(modelKey) ?? { provider: record.provider, model: record.model, ...zero };
		addTotals(model, record);
		models.set(modelKey, model);
		const purpose = purposes[record.purpose] ?? (purposes[record.purpose] = { ...zero });
		addTotals(purpose, record);
	}

	const pageSize = Math.min(Math.max(query.pageSize ?? 50, 1), 200);
	const page = Math.max(query.page ?? 1, 1);
	const start = (page - 1) * pageSize;
	const first = filtered[0]?.t;
	const last = filtered[filtered.length - 1]?.t;
	return {
		coverage: { firstAt: first ? new Date(first).toISOString() : null, lastAt: last ? new Date(last).toISOString() : null },
		days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
		hours,
		models: [...models.values()].sort((a, b) => b.total - a.total),
		purposes,
		unknown,
		totalKnown,
		// 旧记录里可能没有 entry，usage 也可能缺失：这里统一补成 null，
		// 否则前端 schema 要求字段存在，整页会判成"读取失败"。
		records: {
			total: filtered.length, page, pageSize,
			items: filtered.slice(start, start + pageSize).map(record => ({
				...record, entry: record.entry ?? null,
				usage: record.usage ? { ...record.usage, reasoning: record.usage.reasoning ?? null } : null,
			})),
		},
		unattributed: summarizeUnattributed(unattributedFile ?? path.join(path.dirname(file), "records-unattributed.jsonl")),
	};
}

/** 来源不明的调用只单列说明, 不混进上面任何总量。 */
function summarizeUnattributed(file: string) {
	let first: number | undefined, last: number | undefined;
	const providers = new Set<string>();
	let requests = 0;
	try {
		for (const line of fs.readFileSync(file, "utf8").split("\n")) {
			if (!line) continue;
			try {
				const record = JSON.parse(line) as UsageRecord;
				requests += 1;
				providers.add(record.provider);
				if (first === undefined || record.t < first) first = record.t;
				if (last === undefined || record.t > last) last = record.t;
			} catch { /* 坏行跳过 */ }
		}
	} catch { /* 没有未归类文件 */ }
	return {
		requests,
		providers: [...providers].sort(),
		firstAt: first ? new Date(first).toISOString() : null,
		lastAt: last ? new Date(last).toISOString() : null,
	};
}
