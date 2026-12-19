// Optional host applications. Called only after Mobile's checkAuth.
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { statSync } from "node:fs";
import { spawn } from "node:child_process";
import * as fsMod from "node:fs";
import * as pathMod from "node:path";
import http from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { changeSchema, cockpitSchema, loginRequest, loginResult } from "../frontend/src/domain/apps.ts";
import { fileSourcePath, listPromptSources } from "./prompt-sources.mts";
import { layerPaths, readLayers, resolveAll } from "./prompt-layers.mts";
import { diffText, fingerprint, listHistory } from "./prompt-history.mts";
import { listSessionTools, type SessionLike } from "./session-tools.mts";
import { listSessionSkills, type SkillsSource } from "./session-skills.mts";
import { listSourceHistory, recordSourceEdit, restoreSource, writeFileAtomic } from "./prompt-source-history.mts";
import { applyToolSelection } from "./tool-selection.mts";
import { writeLayer } from "./prompt-layers.mts";
import { allowForContainer, defaultNetworkPaths, readNetworkState, revokeForContainer } from "./network-api.mts";
import { skillsStatus, writeSkillSetting } from "./skills-api.mts";
import { qwenUsage } from "./qwen-usage.mts";
import { aiUsageQuery } from "./ai-usage-query.mts";
import { sessionInspection } from "./request-wiring.mts";
import type { Trace as importedTrace } from "./session-events.mts";
import { unifiedTimeline } from "./lab-trace-view.mts";
import { attachRealUsage, estimateOccupancy, realUsageFor, type Occupancy } from "./context-occupancy.mts";
import { createLabState, captureSavepoint, listSavepoints, establishLabGroup, listGroups, compareLabGroups, summarizeRuns, runScripted, evaluateLabArtifact, labDisagreement, blindPairLab, recordBlindChoice, revealBlindPairing, type LabState } from "./lab-api.mts";

type Mode = "authenticated" | "anonymous";

// The experiment lab's server-side state, rooted at a stable directory so savepoints and groups persist.
const labState: LabState = createLabState(join(homedir(), ".pi-mobile"));

// Host opt-in is a file this user placed here; nothing else has to be configured.
export const DEFAULT_GRANT = join(homedir(), ".cockpit-mobile", "mobile.grant");

// Discovery stats the grant and never contacts Cockpit or opens its credential.
export function enabledApps(mode: Mode, grantPath = process.env.PI_MOBILE_COCKPIT_GRANT ?? DEFAULT_GRANT) {
	if (mode !== "authenticated") return [];
	const apps = ["container", "qwen", "prompts", "network", "tools", "requests", "skills", "lab"]; // 开发容器、本地用量、提示词来源目录、网络规则、工具与 Hook、请求检查、Skill 管理、AI 实验室
	return statSync(grantPath, { throwIfNoEntry: false })?.isFile() ? ["cockpit", ...apps] : apps;
}

/** How the tools view reaches a live session: the caller owns the session table. */
export type SessionLookup = (sessionFile: string) => {
	session: SessionLike & SkillsSource & { setActiveToolsByName(names: string[]): void };
	/** The session's bounded trace, when the caller keeps one. */
	trace?: Pick<importedTrace, "list">;
} | undefined;

export async function appResponse(req: http.IncomingMessage, url: URL, mode: Mode,
	grantPath = process.env.PI_MOBILE_COCKPIT_GRANT ?? DEFAULT_GRANT, port = 18474,
	lookup?: SessionLookup) {
	const { origin, host } = req.headers;
	if (!host || (origin !== undefined && origin !== `https://${host}` && origin !== `http://${host}`)
		|| req.headers["sec-fetch-site"] === "cross-site") return { code: 403, body: { error: "来源不允许" } };
	const login = req.method === "POST" && url.pathname === "/api/apps/cockpit/login";
	const write = login || req.method === "POST" && url.pathname === "/api/apps/cockpit/change";
	if ((!write && req.method !== "GET" && !(req.method === "POST" && (url.pathname === "/api/apps/aiusage/backfill" || url.pathname === "/api/apps/network" || url.pathname === "/api/apps/prompts" || url.pathname === "/api/apps/tools" || url.pathname === "/api/apps/skills" || url.pathname === "/api/apps/lab"))) || (url.search && url.pathname !== "/api/apps/aiusage" && url.pathname !== "/api/apps/prompts" && url.pathname !== "/api/apps/network" && url.pathname !== "/api/apps/tools" && url.pathname !== "/api/apps/skills" && url.pathname !== "/api/apps/lab")) return { code: 400, body: { error: "请求不支持" } };
	const apps = enabledApps(mode, grantPath);
	if (url.pathname === "/api/apps") return { code: 200, body: { apps } };
	if (url.pathname === "/api/apps/network") {
		// The phone may read the state and change rules for one container; the global layer stays read-only.
		const paths = defaultNetworkPaths();
		if (req.method === "GET") return { code: 200, body: readNetworkState(paths) };
		const action = url.searchParams.get("action");
		const container = url.searchParams.get("container") ?? "";
		const target = url.searchParams.get("target") ?? "";
		if (action !== "allow" && action !== "revoke") return { code: 400, body: { error: "action 必须是 allow 或 revoke" } };
		try {
			const state = action === "allow" ? allowForContainer(paths, container, target) : revokeForContainer(paths, container, target);
			return { code: 200, body: state };
		} catch (error) {
			return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
		}
	}
	if (url.pathname === "/api/apps/tools") {
		if (url.searchParams.get("view") === "trace") {
			if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
			if (req.method !== "GET") return { code: 405, body: { error: "轨迹只支持读取" } };
		}
		if (url.searchParams.get("view") === "requests") {
			if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
			if (req.method !== "GET" && req.method !== "POST") return { code: 405, body: { error: "请求检查只支持读取和清理" } };
		}
		// Every name here is read from the running session: tools it registered, events an extension registered.
		const toolFile = url.searchParams.get("sessionFile") ?? "";
		const found = lookup?.(toolFile);
		if (!found) return { code: 409, body: { error: "会话未打开，先在手机上打开这个会话" } };
		const session = found.session;
		// Clearing drops only the captured records for this session; the session file and its messages are untouched.
		if (url.searchParams.get("view") === "requests" && req.method === "POST") {
			if (url.searchParams.get("environment") !== "host") return { code: 400, body: { error: "仅支持当前本机会话的记录" } };
			const inspection = sessionInspection(session);
			const cleared = inspection?.clear({ environment: "host", sessionFile: toolFile }) ?? 0;
			return { code: 200, body: { cleared, retention: "仅本次进程内存，重启后为空", capacity: inspection?.capacity() ?? 400 } };
		}
		if (req.method === "GET") {
			if (url.searchParams.get("view") === "requests") {
				if (url.searchParams.get("environment") !== "host") return { code: 400, body: { error: "仅支持当前本机会话的记录" } };
				const inspection = sessionInspection(session);
				// Segment loading: a long part can be read in a range instead of loading it whole.
				const slicePart = url.searchParams.get("part");
				const sliceRequestId = url.searchParams.get("requestId");
				const sliceFrom = url.searchParams.get("from");
				if (slicePart && sliceRequestId && sliceFrom !== null) {
					const from = Math.max(0, Number(sliceFrom) || 0);
					const len = Math.max(1, Math.min(64 * 1024, Number(url.searchParams.get("len") ?? 4096) || 4096));
					const row = (inspection?.get({ environment: "host", sessionFile: toolFile }, sliceRequestId) ?? []).find(candidate => candidate.part === slicePart);
					if (!row) return { code: 404, body: { error: "找不到这个分块" } };
					return { code: 200, body: { part: row.part, requestId: sliceRequestId, from, len, total: row.text.length, truncated: row.truncated, text: row.text.slice(from, from + len) } };
				}
				const snapshots = inspection?.list({ environment: "host", sessionFile: toolFile,
					replyId: url.searchParams.get("replyId") ?? undefined,
					requestId: url.searchParams.get("requestId") ?? undefined }) ?? [];
				// Per-request occupancy: estimate each part from the captured text and juxtapose the provider's real report for the bound reply.
				const byRequest = new Map<string, { parts: Map<string, string>; replyId?: string }>();
				for (const snapshot of snapshots) {
					const group = byRequest.get(snapshot.requestId) ?? { parts: new Map<string, string>() };
					group.parts.set(snapshot.part, snapshot.text);
					if (snapshot.replyId) group.replyId = snapshot.replyId;
					byRequest.set(snapshot.requestId, group);
				}
				const occupancy: Occupancy[] = [...byRequest.entries()].map(([requestId, group]) =>
					({ requestId, ...attachRealUsage(estimateOccupancy([...group.parts.entries()].map(([part, text]) => ({ part, text }))),
					group.replyId ? realUsageFor(toolFile, group.replyId) : undefined) }));
				return { code: 200, body: {
					boundary: "pre-send", providerReceipt: "unknown", history: "captured-only", attemptBoundary: "payload-callback", hiddenTransportRetries: "unknown",
					// Unsent: the provider may add transport or auth fields after onPayload; they are not observable here.
					unsent: "provider-side transport and auth fields added after onPayload are not observable",
					retention: "仅本次进程内存，重启后为空",
					capacity: inspection?.capacity() ?? 400,
					usage: inspection?.usage(),
					snapshots,
					occupancy,
				} };
			}
			// The unified timeline puts the captured pre-send parts on their send step and diffs adjacent sends,
			// so the reader sees what changed between requests without a second copy of the request.
			if (url.searchParams.get("view") === "trace") {
				if (url.searchParams.get("environment") !== "host") return { code: 400, body: { error: "仅支持当前本机会话的记录" } };
				const inspection = sessionInspection(session);
				const capture = inspection?.list({ environment: "host", sessionFile: toolFile }) ?? [];
				return { code: 200, body: {
					boundary: "pre-send", providerReceipt: "unknown", retention: "仅本次进程内存，重启后为空",
					usage: inspection?.usage(),
					steps: found.trace ? unifiedTimeline(found.trace, capture, { environment: "host", sessionFile: toolFile }) : [],
				} };
			}
			// The trace is what the session really recorded around this conversation, newest first.
			const events = (found.trace?.list() ?? []).slice(0, 40);
			return { code: 200, body: { ...listSessionTools(session), skills: listSessionSkills(session), events } };
		}
		const body = await readJson(req);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const names = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
		const result = applyToolSelection(session, { enable: names(body.enable), disable: names(body.disable) });
		return { code: 200, body: { ...listSessionTools(session), events: (found.trace?.list() ?? []).slice(0, 40), selection: result } };
	}
	if (url.pathname === "/api/apps/prompts") {
		const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		const cwd = url.searchParams.get("cwd") ?? process.cwd();
		if (req.method === "POST") return await writePromptSetting(req, cwd, agentDir);
		return { code: 200, body: promptStatus(cwd, agentDir) };
	}
	if (url.pathname === "/api/apps/skills") {
		// Skill management is file-level, like prompts: it works on cwd + agentDir and never needs a live session.
		const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		const cwd = url.searchParams.get("cwd") ?? process.cwd();
		if (req.method === "POST") return await writeSkillSetting(req, cwd, agentDir);
		return { code: 200, body: skillsStatus(cwd, agentDir) };
	}
	if (url.pathname === "/api/apps/qwen") {
		if (!apps.includes("qwen")) return { code: 404, body: { error: "应用不可用" } };
		const root = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		return { code: 200, body: qwenUsage(root) };
	}
	if (url.pathname === "/api/apps/aiusage/backfill") {
		if (!apps.includes("qwen")) return { code: 404, body: { error: "应用不可用" } };
		return { code: 202, body: { started: startBackfill() } };
	}
	if (url.pathname === "/api/apps/aiusage") {
		if (!apps.includes("qwen")) return { code: 404, body: { error: "应用不可用" } };
		const file = process.env.PI_MOBILE_USAGE_FILE ?? join(homedir(), ".pi-mobile", "usage", "records.jsonl");
		const raw = url.searchParams;
		return { code: 200, body: aiUsageQuery(file, {
			from: raw.get("from") ?? undefined,
			to: raw.get("to") ?? undefined,
			provider: raw.get("provider") ?? undefined,
			model: raw.get("model") ?? undefined,
			purpose: raw.get("purpose") ?? undefined,
			page: raw.get("page") ? Number(raw.get("page")) : undefined,
			pageSize: raw.get("pageSize") ? Number(raw.get("pageSize")) : undefined,
		}) };
	}
	if (url.pathname === "/api/apps/lab") {
		if (!apps.includes("lab")) return { code: 404, body: { error: "应用不可用" } };
		if (req.method === "POST") {
			let body = await readJson(req);
			if (!body) return { code: 400, body: { error: "请求体无效" } };
			const input = body as { action?: string; cwd?: string; id?: string; index?: number; scenario?: "loop" | "clean"; runId?: string; label?: string; savepointId?: string; task?: string; version?: string; detector?: { version: string; threshold: number }; caps?: { maxRequests: number; maxTokens?: number }; variable?: { param: string; value: string }; a?: string; b?: string; rel?: string; dimensions?: Array<{ name: string; max: number }>; aId?: string; aGroup?: string; bId?: string; bGroup?: string; seed?: number; pairId?: string; choice?: "left" | "right" | "tie" };
			switch (input.action) {
				case "savepoint": {
					const cwd = input.cwd ?? process.cwd();
					const { id, workspace } = captureSavepoint(labState, cwd);
					return { code: 200, body: { id, cwd: workspace.cwd, files: workspace.files.length } };
				}
				case "group": {
					if (!input.id || !input.label || !input.savepointId || !input.task || !input.version || !input.detector || !input.caps || !input.variable)
						return { code: 400, body: { error: "分组字段不完整" } };
					const { group, error } = establishLabGroup(labState, input);
					if (error) return { code: 404, body: { error } };
					return { code: 200, body: { id: group.id, label: group.label, task: group.task, variable: group.variable } };
				}
				case "compare": {
					if (!input.a || !input.b) return { code: 400, body: { error: "缺少对比分组" } };
					const result = compareLabGroups(labState, input.a, input.b);
					if (result.error) return { code: 404, body: { error: result.error } };
					return { code: 200, body: result.comparison };
				}
				case "run": {
					if (!input.id || input.index === undefined || (input.scenario !== "loop" && input.scenario !== "clean"))
						return { code: 400, body: { error: "运行字段不完整" } };
					const scripted = runScripted(labState, input.id, input.index, input.scenario);
					labState.runs.set(`${input.id}:${input.index}`, { group: input.id, outcome: scripted.detection.loop ? "detected" : "completed", startVerified: scripted.startVerified });
					return { code: 200, body: { runId: `${input.id}:${input.index}`, loop: scripted.detection.loop, repeats: scripted.detection.repeats, startVerified: scripted.startVerified } };
				}
				case "stop": {
					if (!input.runId) return { code: 400, body: { error: "缺少运行 id" } };
					const existing = labState.runs.get(input.runId);
					if (existing && existing.outcome !== "detected" && existing.outcome !== "completed") existing.outcome = "interrupted";
					return { code: 200, body: { runId: input.runId, stopped: existing ? true : false } };
				}
				case "review": {
					const results = [...labState.runs.values()];
					return { code: 200, body: { summary: summarizeRuns(results), runs: results } };
				}
				case "evaluate": {
					if (!input.savepointId || !input.rel || !input.dimensions) return { code: 400, body: { error: "评价字段不完整" } };
					const workspace = labState.savepoints.get(input.savepointId);
					const file = workspace?.files.find((f) => f.rel === input.rel);
					if (!workspace || !file) return { code: 404, body: { error: "保存点或文件不存在" } };
					const content = labState.savepointStore.read(file.sha256).toString("utf8");
					const result = await evaluateLabArtifact(labState, input.rel, content, input.dimensions);
					return { code: 200, body: { ...result, disagreement: labDisagreement(labState) } };
				}
				case "blind": {
					if (!input.aId || !input.aGroup || !input.bId || !input.bGroup || input.seed === undefined) return { code: 400, body: { error: "盲评字段不完整" } };
					const { pairing, leaks } = blindPairLab(labState, input.aId, input.aGroup, input.bId, input.bGroup, input.seed);
					return { code: 200, body: { pairing, leaks } };
				}
				case "blind-choice": {
					if (!input.pairId || !input.choice) return { code: 400, body: { error: "盲评选择字段不完整" } };
					const updated = recordBlindChoice(labState, input.pairId, input.choice);
					if (!updated) return { code: 404, body: { error: "配对不存在" } };
					return { code: 200, body: { pairing: updated } };
				}
				case "blind-reveal": {
					if (!input.pairId) return { code: 400, body: { error: "缺少配对 id" } };
					const revealed = revealBlindPairing(labState, input.pairId);
					if (!revealed) return { code: 404, body: { error: "配对不存在" } };
					return { code: 200, body: revealed };
				}
				default:
					return { code: 400, body: { error: "未知操作" } };
			}
		}
		return { code: 200, body: { savepoints: listSavepoints(labState), groups: listGroups(labState) } };
	}
	if ((!write && url.pathname !== "/api/apps/cockpit") || !apps.includes("cockpit") || !grantPath) {
		return { code: 404, body: { error: "应用不可用" } };
	}
	const denied = { code: 403, body: { error: "Cockpit 主机授权不可用" } };
	const grant = await readGrant(grantPath).catch(() => undefined);
	if (!grant) return denied;
	try {
		const payload = write ? await readOperation(req, login ? "login" : "change").catch(() => undefined) : undefined;
		if (write && !payload) return { code: 400, body: { error: "操作无效" } };
		const response = await send(port, grant, login ? "login" : write ? "change" : "snapshot", payload);
		if (response.statusCode === 401 || response.statusCode === 403) return denied;
		if (!login && write && response.statusCode === 204) return { code: 200, body: { ok: true } };
		if (response.statusCode === 409) return { code: 409, body: { error: "操作冲突或未完成" } };
		if ((write && !login) || response.statusCode !== 200) throw new Error();
		let size = 0;
		const chunks: Buffer[] = [];
		for await (const chunk of response) {
			size += chunk.length;
			if (size > 2 ** 20) throw new Error();
			chunks.push(chunk);
		}
		const body = (login ? loginResult : cockpitSchema).parse(JSON.parse(Buffer.concat(chunks).toString()));
		if (JSON.stringify(body).includes(grant)) throw new Error();
		return { code: 200, body };
	} catch {
		return { code: 503, body: { error: "Cockpit 暂时不可用" } };
	}
}

async function readGrant(path: string) {
	const uid = process.geteuid?.();
	const dir = await lstat(dirname(path));
	if (!dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o7777) !== 0o700) return;
	const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const info = await file.stat();
		if (!info.isFile() || info.uid !== uid || (info.mode & 0o7777) !== 0o600 || info.size !== 68) return;
		const grant = await file.readFile("utf8");
		if (/^pm1_[0-9a-f]{64}$/.test(grant)) return grant;
	} finally {
		await file.close();
	}
}

/**
 * The same shape the read returns, so a write and a following refresh cannot disagree.
 * Each setting carries the fingerprint of every layer that holds it: that is what a writer sends back to
 * prove it saw the current value.
 */
function promptStatus(cwd: string, agentDir: string) {
	const layers = layerPaths(cwd, agentDir);
	const raw = readLayers(layers);
	const settings = resolveAll(raw).map((row) => {
		const entries: Record<string, string> = {};
		for (const name of ["global", "project", "session"] as const) {
			const entry = raw[name]?.settings[row.id];
			if (entry) entries[name] = fingerprint(entry);
		}
		return { ...row, entries };
	});
	const history = [layers.global, layers.project]
		.flatMap((file) => listHistory(file, undefined, 20))
		.map((entry) => ({ ...entry, diff: diffText(entry.before?.text ?? "", entry.after?.text ?? "") }))
		.sort((left, right) => right.at.localeCompare(left.at))
		.slice(0, 20);
	// Source-file edits keep their own history: the layer history above never touches a project file.
	const sourceHistory = listSourceHistory(agentDir, undefined, 20);
	return { sources: listPromptSources({ cwd, agentDir }), settings, history, sourceHistory };
}

async function readJson(req: http.IncomingMessage, limit = 8192): Promise<Record<string, unknown> | undefined> {
	let text = "";
	req.setEncoding("utf8");
	for await (const chunk of req) {
		text += chunk;
		if (text.length > limit) return undefined;
	}
	try {
		const parsed: unknown = JSON.parse(text);
		return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}

/** Change one setting in one layer, or put back one version. Guards and runtime data are refused by the layer module. */
async function writePromptSetting(req: http.IncomingMessage, cwd: string, agentDir: string) {
	const body = await readJson(req);
	if (!body) return { code: 400, body: { error: "请求格式不对" } };
	const layer = body.layer;
	if (layer !== "global" && layer !== "project") return { code: 400, body: { error: "只能改个人全局层或项目层" } };
	const paths = layerPaths(cwd, agentDir);
	const file = layer === "global" ? paths.global : paths.project;
	const id = typeof body.id === "string" ? body.id : "";
	try {
		if (body.action === "edit-source") {
			// The source file itself, not a layer override: that is what the screen calls 编辑源文件.
			const target = fileSourcePath(id, cwd, agentDir);
			if (!target) return { code: 400, body: { error: "只有文件类来源可以改源文件；代码持有的说明请改对应配置项" } };
			const text = typeof body.text === "string" ? body.text : "";
			if (text.length > 200_000) return { code: 413, body: { error: "内容太长，请拆成多个文件" } };
			const before = fsMod.existsSync(target) ? fsMod.readFileSync(target, "utf8") : "";
			writeFileAtomic(target, text);
			recordSourceEdit(agentDir, { file: target, id, actor: "user", before, after: text });
			return { code: 200, body: promptStatus(cwd, agentDir) };
		}
		if (body.action === "restore-source") {
			const at = typeof body.at === "string" ? body.at : "";
			const entry = listSourceHistory(agentDir, id, 200).find((row) => row.at === at);
			if (!entry) return { code: 404, body: { error: "找不到这条版本记录" } };
			restoreSource(agentDir, entry);
			return { code: 200, body: promptStatus(cwd, agentDir) };
		}
		if (body.action === "restore") {
			const at = typeof body.at === "string" ? body.at : "";
			const entry = listHistory(file, id, 200).find((row) => row.at === at);
			if (!entry) return { code: 404, body: { error: "找不到这条版本记录" } };
			writeLayer(file, id, entry.before, { actor: "restore" });
		} else {
			const mode = body.mode;
			if (mode !== "replace" && mode !== "append" && mode !== "disable" && mode !== "revoke") {
				return { code: 400, body: { error: "mode 只能是 replace、append、disable 或 revoke" } };
			}
			const change = mode === "revoke" ? null : { mode, text: typeof body.text === "string" ? body.text : "" };
			writeLayer(file, id, change, { expect: typeof body.expect === "string" ? body.expect : undefined });
		}
	} catch (error) {
		return { code: 409, body: { error: error instanceof Error ? error.message : String(error) } };
	}
	return { code: 200, body: promptStatus(cwd, agentDir) };
}

async function readOperation(req: http.IncomingMessage, operation: "login" | "change") {
	if (!req.headers["authorization"]?.startsWith("Bearer ") || req.headers["content-type"] !== "application/json") return;
	let text = "";
	req.setEncoding("utf8");
	for await (const chunk of req) {
		text += chunk;
		if (text.length > (operation === "login" ? 9216 : 1024)) return;
	}
	return JSON.stringify((operation === "login" ? loginRequest : changeSchema).parse(JSON.parse(text)));
}

// 后台补录: 同一时间只允许一个补录进程在跑, 重复触发直接返回 false。
let backfillRunning = false;
export function startBackfill(): boolean {
	if (backfillRunning) return false;
	backfillRunning = true;
	const tool = new URL("../tools/ai-usage-backfill.mjs", import.meta.url).pathname;
	spawn(process.execPath, ["--experimental-strip-types", tool], { stdio: "ignore", detached: true }).unref().on("exit", () => { backfillRunning = false; });
	return true;
}

// No redirect, environment proxy or caller-controlled destination.
function send(port: number, grant: string, operation: "login" | "change" | "snapshot", payload?: string) {
	return new Promise<http.IncomingMessage>((resolve, reject) => {
		http.request({ host: "127.0.0.1", port, agent: false,
			method: payload ? "POST" : "GET", path: `/api/mobile/${operation}`,
			headers: { "Content-Type": "application/json", Authorization: `Bearer ${grant}` }, signal: AbortSignal.timeout(payload ? 18000 : 8000) }, response => {
			if (response.statusCode !== 200) response.destroy();
			resolve(response);
		}).on("error", reject).end(payload);
	});
}
