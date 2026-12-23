// 实验室运行中试做的实时遥测：只在宿主读容器内已有的 provider 事件与分段轨迹，不触发模型或新命令。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface LabLiveEvent { at: number; type: string; text: string }
export interface LabLiveProgress { requests: number; tokens: number; stage: string; events: LabLiveEvent[] }

const liveDir = (labRoot: string) => path.join(labRoot, "library", "live");
export function liveKey(batchId: string, sample: string, repeatIndex: number) {
	return createHash("sha256").update(`${batchId}\0${sample}\0${repeatIndex}`).digest("hex").slice(0, 20);
}
export function writeLiveDescriptor(labRoot: string, key: string, data: { container: string; startedAt: string }) {
	try {
		const dir = liveDir(labRoot);
		fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
		fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify(data), { mode: 0o600 });
	} catch { /* Live view failure must not break a trial. */ }
}
export function clearLiveDescriptor(labRoot: string, key: string) {
	try { fs.rmSync(path.join(liveDir(labRoot), `${key}.json`), { force: true }); } catch { /* ignore */ }
}
function execOut(container: string, args: string[]) {
	const result = spawnSync("docker", ["exec", "--user", "node", container, ...args], { encoding: "utf8", timeout: 2500, maxBuffer: 1024 * 1024 });
	return result.status === 0 ? result.stdout : "";
}
export function readLiveProgress(labRoot: string, key: string): LabLiveProgress | null {
	let container = "";
	try {
		const descriptor = JSON.parse(fs.readFileSync(path.join(liveDir(labRoot), `${key}.json`), "utf8")) as { container?: string };
		container = typeof descriptor.container === "string" ? descriptor.container : "";
	} catch { return null; }
	if (!/^[a-z0-9][a-z0-9_.-]{0,120}$/i.test(container)) return null;
	const providerOut = execOut(container, ["cat", "/tmp/lab-provider-events.jsonl"]);
	const traceOut = execOut(container, ["sh", "-c", "cat /tmp/lab-trace/segment-*.jsonl 2>/dev/null"]);
	if (!providerOut && !traceOut) return null;
	let requests = 0, tokens = 0, stage = "运行";
	let blockedReason = "";
	const events: LabLiveEvent[] = [];
	for (const line of providerOut.split("\n")) {
		if (!line.trim()) continue;
		try {
			const item = JSON.parse(line) as Record<string, unknown>;
			const at = typeof item.at === "number" ? item.at : Date.now();
			const type = String(item.type ?? "");
			if (type === "forward") {
				const forwarded = typeof item.forwarded === "number" ? item.forwarded : typeof item.attempt === "number" ? item.attempt : requests + 1;
				requests = Math.max(requests, forwarded);
				events.push({ at, type, text: `模型请求 #${forwarded}` });
			} else if (type === "response") {
				if (typeof item.totalTokens === "number") tokens = Math.max(tokens, item.totalTokens);
				events.push({ at, type, text: item.usageKnown === false ? `响应 · 用量未知` : `响应 · 累计 ${tokens} Token` });
			} else if (type === "blocked") {
				blockedReason = String(item.reason ?? "blocked");
				events.push({ at, type, text: `拦截 · ${blockedReason}` });
			} else if (type === "error") {
				events.push({ at, type, text: `错误 · ${String(item.message ?? "")}`.slice(0, 120) });
			}
		} catch { /* ignore bad lines */ }
	}
	for (const line of traceOut.split("\n")) {
		if (!line.trim()) continue;
		try {
			const item = JSON.parse(line) as Record<string, unknown>;
			const at = typeof item.at === "number" ? item.at : Date.now();
			const type = String(item.type ?? "");
			if (type === "tool_call") {
				const name = String(item.toolName ?? "tool");
				events.push({ at, type, text: `调用 ${name}` });
				stage = `工具 ${name}`;
			} else if (type === "tool_result") {
				const name = String(item.toolName ?? "tool");
				const failed = item.isError === true;
				events.push({ at, type, text: `${failed ? "工具失败" : "工具完成"} ${name}` });
				stage = failed ? `工具失败 ${name}` : `工具完成 ${name}`;
			} else if (type === "pre_send") {
				events.push({ at, type, text: "发送前快照" });
			} else if (type === "assistant_message") {
				const count = typeof item.toolCallCount === "number" ? item.toolCallCount : 0;
				events.push({ at, type, text: count > 0 ? `回复 · 请求调用 ${count} 个工具` : "回复完成" });
				stage = count > 0 ? "准备下一轮" : "检查交付";
			} else if (type === "session_compact" || type === "session_compact_failed") {
				events.push({ at, type, text: type === "session_compact" ? "压缩上下文" : "压缩失败" });
			}
		} catch { /* ignore bad lines */ }
	}
	events.sort((a, b) => a.at - b.at);
	if (blockedReason) stage = `已拦截 · ${blockedReason}`;
	else if (!events.some(event => event.type.startsWith("tool"))) {
		if (requests > 0 && stage === "运行") stage = "思考中";
	}
	return { requests, tokens, stage, events: events.slice(-8) };
}
