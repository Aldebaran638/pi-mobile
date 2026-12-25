import https from "node:https";
import { homedir } from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import type { QuotaView } from "../../frontend/src/domain/quota.ts";
import { estimate, sameWindow, thinHistory, totalTokens, zeroTokens, type TokenUsage, type WindowSample } from "./codex-weights.mts";
export { estimate } from "./codex-weights.mts";

const agent = process.env.PI_CODING_AGENT_DIR || path.join(homedir(), ".pi/agent");
const sessions = path.join(agent, "sessions");
const mobile = process.env.PI_MOBILE_USAGE_FILE || path.join(homedir(), ".pi-mobile/usage/records.jsonl");
const root = process.env.PI_MOBILE_QUOTA_DIR || path.join(homedir(), ".pi-mobile/quota");
const week = 604800000;
type Row = { t: number; model: string; usage: TokenUsage };
const files = new Map<string, { offset: number; rows: Row[]; ino: number }>();

// Session entries and worker records share message.timestamp. Only index token metadata.
export async function indexFile(file: string, worker: boolean, since: number) {
	const stat = await fs.stat(file);
	let state = files.get(file);
	if (!state || stat.ino !== state.ino || stat.size < state.offset) state = { offset: 0, rows: [], ino: stat.ino };
	state.rows = state.rows.filter((r) => r.t >= since);
	if (stat.size > state.offset && stat.mtimeMs >= since) {
		const handle = await fs.open(file, "r");
		try {
			const stream = handle.createReadStream({
				start: state.offset,
				end: stat.size - 1,
				encoding: "utf8",
				autoClose: false,
			});
			let tail = "";
			for await (const chunk of stream) {
				const lines = (tail + chunk).split("\n");
				tail = lines.pop()!;
				for (const line of lines) {
					if (!line.includes("openai-codex")) continue;
					try {
						const entry = JSON.parse(line),
							m = worker ? entry : entry.message;
						if (!worker && m?.role !== "assistant") continue;
						const t = worker ? m.t : m.timestamp,
							u = m.usage;
						if (m.provider !== "openai-codex" || !Number.isFinite(t) || t < since || !u || typeof m.model !== "string")
							continue;
						const values = [u.input, u.output, u.cacheRead ?? 0, u.cacheWrite ?? 0, u.reasoning ?? 0];
						if (!values.every((v) => Number.isSafeInteger(v) && v >= 0)) continue;
						const usage: TokenUsage = {
							input: u.input,
							cacheRead: u.cacheRead ?? 0,
							cacheWrite: u.cacheWrite ?? 0,
							output: u.output,
							reasoning: u.reasoning ?? 0,
						};
						if (totalTokens(usage) > 0) state.rows.push({ t, model: m.model, usage });
					} catch {
						/* ignore incomplete metadata */
					}
				}
			}
			state.offset = stat.size - Buffer.byteLength(tail);
		} finally {
			await handle.close();
		}
	}
	files.set(file, state);
	return state.rows;
}

type LegacySample = { at: number; reset: number; duration: number; used: number; totals?: Record<string, number> };
// 旧快照只有单模型总量。用同一窗口内的逐次调用记录补回分类；总量不一致的样本丢弃，避免错配。
export function migrateSamples(stored: unknown, rows: Row[]): WindowSample[] {
	if (!Array.isArray(stored)) return [];
	const result: WindowSample[] = [];
	for (const raw of stored) {
		if (!raw || typeof raw !== "object") continue;
		const item = raw as Partial<WindowSample & LegacySample>;
		if (![item.at, item.reset, item.duration, item.used].every((v) => Number.isFinite(v))) continue;
		if (!(item.reset! > 0) || !(item.duration! > 0)) continue;
		if (item.models && typeof item.models === "object") {
			result.push({ at: item.at!, reset: item.reset!, duration: item.duration!, used: item.used!, models: item.models });
			continue;
		}
		if (!item.totals || typeof item.totals !== "object") continue;
		const models: Record<string, TokenUsage> = Object.create(null);
		for (const r of rows) {
			if (r.t < item.reset! - item.duration! || r.t > item.at!) continue;
			const acc = models[r.model] ?? zeroTokens();
			acc.input += r.usage.input;
			acc.cacheRead += r.usage.cacheRead;
			acc.cacheWrite += r.usage.cacheWrite;
			acc.output += r.usage.output;
			acc.reasoning += r.usage.reasoning;
			models[r.model] = acc;
		}
		const matches = Object.entries(item.totals).every(
			([model, total]) => totalTokens(models[model] ?? zeroTokens()) === total,
		);
		if (!matches) continue;
		result.push({ at: item.at!, reset: item.reset!, duration: item.duration!, used: item.used!, models });
	}
	return result;
}
export async function records(now: number) {
	const paths = [mobile];
	for (const dir of await fs.readdir(sessions, { withFileTypes: true }).catch(() => [])) {
		if (!dir.isDirectory()) continue;
		const base = path.join(sessions, dir.name);
		for (const f of await fs.readdir(base, { withFileTypes: true }))
			if (f.isFile() && f.name.endsWith(".jsonl")) paths.push(path.join(base, f.name));
	}
	const rows = new Map<string, Row>();
	for (const file of paths) {
		const items = await indexFile(file, file === mobile, now - week).catch((e) => {
			if (e.code === "ENOENT") return [];
			throw e;
		});
		for (const r of items) rows.set(JSON.stringify(r), r);
	}
	return [...rows.values()];
}

let view: QuotaView["codex"];
export const codexView = () => view;
let pending: Promise<void> | undefined,
	next = 0,
	owner = "";
async function sample() {
	const auth = JSON.parse(await fs.readFile(path.join(agent, "auth.json"), "utf8"))["openai-codex"];
	if (!auth?.access || !auth.accountId) {
		view = undefined;
		throw Error();
	}
	const id = createHash("sha256").update(auth.accountId).digest("hex");
	if (owner !== id) {
		view = undefined;
		owner = id;
	}
	const res = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
		https
			.get(
				"https://chatgpt.com/backend-api/wham/usage",
				{
					agent: new https.Agent({ proxyEnv: process.env }),
					signal: AbortSignal.timeout(12000),
					headers: {
						Authorization: `Bearer ${auth.access}`,
						"ChatGPT-Account-Id": auth.accountId,
						Accept: "application/json",
					},
				},
				resolve,
			)
			.on("error", reject);
	});
	if (res.statusCode !== 200) {
		res.resume();
		if ([401, 403, 429].includes(res.statusCode ?? 0)) next = Date.now() + 300000;
		throw Error();
	}
	let text = "";
	res.setEncoding("utf8");
	for await (const chunk of res) text += chunk;
	const data = JSON.parse(text),
		at = Date.now();
	const rows = await records(at);
	const file = path.join(root, `codex-${id}.json`);
	const raw = await fs.readFile(file, "utf8").catch(() => "[]");
	const stored: unknown = JSON.parse(raw);
	const history: WindowSample[] = migrateSamples(stored, rows).filter((item) => item.reset > at);
	const meters = [];
	for (const w of [data.rate_limit?.primary_window, data.rate_limit?.secondary_window]) {
		const duration = w?.limit_window_seconds * 1000,
			reset = w?.reset_at * 1000,
			used = w?.used_percent;
		if (
			![18000000, week].includes(duration) ||
			!(reset > at && reset <= at + duration) ||
			!Number.isFinite(used) ||
			used < 0 ||
			used > 100
		)
			continue;
		const models: Record<string, TokenUsage> = Object.create(null);
		for (const r of rows) {
			if (r.t < reset - duration || r.t > at) continue;
			const acc = models[r.model] ?? zeroTokens();
			acc.input += r.usage.input;
			acc.cacheRead += r.usage.cacheRead;
			acc.cacheWrite += r.usage.cacheWrite;
			acc.output += r.usage.output;
			acc.reasoning += r.usage.reasoning;
			models[r.model] = acc;
		}
		const s: WindowSample = { at, reset, duration, used, models };
		const last = history.findLast((x) => sameWindow(x, s));
		if (!last || last.at !== at) history.push(s);
		meters.push(estimate(s, history));
	}
	if (!meters.length) throw Error();
	await fs.mkdir(root, { recursive: true });
	await fs.writeFile(file + ".tmp", JSON.stringify(thinHistory(history)), { mode: 0o600 });
	await fs.rename(file + ".tmp", file);
	view = { at, meters, plan: String(data.plan_type ?? "Codex") };
}
export async function refreshCodex() {
	if (!pending && Date.now() >= next && process.env.PI_OFFLINE !== "1") {
		next = Date.now() + 55000;
		pending = sample()
			.catch(() => {
				view = { at: 0, meters: [], plan: "Pi", ...view, error: true };
			})
			.finally(() => {
				pending = undefined;
			});
	}
	await pending;
	return view && !view.error
		? { status: "refreshed", message: "已读取 Codex 额度" }
		: { status: "failed", message: "请检查 Pi 登录或稍后重试" };
}
export function startCodex() {
	if (process.env.PI_OFFLINE === "1" || process.env.PI_MOBILE_CODEX_AUTO === "0") return;
	void refreshCodex();
	setInterval(() => void refreshCodex(), 60000).unref();
}
