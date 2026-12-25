// Optional host applications. Called only after Mobile's checkAuth.
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { statSync } from "node:fs";
import { spawn } from "node:child_process";
import * as fsMod from "node:fs";
import fs from "node:fs";
import * as pathMod from "node:path";
import http from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { changeSchema, cockpitSchema, loginRequest, loginResult } from "../frontend/src/domain/apps.ts";
import { fileSourcePath, listPromptSources } from "./prompts/prompt-sources.mts";
import { layerPaths, readLayers, resolveAll } from "./prompts/prompt-layers.mts";
import { diffText, fingerprint, listHistory } from "./prompts/prompt-history.mts";
import { listSessionTools, type SessionLike } from "./sessions/session-tools.mts";
import { listSessionSkills, type SkillsSource } from "./skills/session-skills.mts";
import { disabledSkills, setDisabledSkills } from "./skills/skill-session.mts";
import { editSkillBody, readSkillBody, trashSkillAt } from "./skills/skill-session-edit.mts";
import { listSourceHistory, recordSourceEdit, restoreSource, writeFileAtomic } from "./prompts/prompt-source-history.mts";
import { applyToolSelection } from "./agent/tool-selection.mts";
import { writeLayer } from "./prompts/prompt-layers.mts";
import { allowForContainer, defaultNetworkPaths, readNetworkState, revokeForContainer } from "./network/network-api.mts";
import { skillsStatus, writeSkillSetting } from "./skills/skills-api.mts";
import { saveIdeaFile } from "./ideas/ideas-store.mts";
import { deleteToolFeedback, readToolFeedback, setToolFeedbackEnabled, setToolFeedbackStatus } from "./agent/tool-feedback-store.mts";
import { consumeAppTicket, issueAppTicket } from "./tasks/task-app-ticket.mts";
import { listAppVersions, readAppMeta, revertTaskApp } from "./tasks/task-app.mts";
import { qwenUsage } from "./usage/qwen-usage.mts";
import { aiUsageQuery } from "./usage/ai-usage-query.mts";
import {refreshCodex} from "./usage/codex.mts";
import { beginCockpitRefresh, finishCockpitRefresh, readCachedOpenCodeSnapshot, readQuotaView, recordCockpitSnapshot, refreshOpenCodeQuota } from "./usage/quota-observe.mts";
import { sessionInspection } from "./agent/request-wiring.mts";
import type { Trace as importedTrace } from "./sessions/session-events.mts";
import { labSettings } from "./lab/lab-config.mts";
import { labTrialStart, labTrialState } from "./lab/lab-trial.mts";
import { defaultLabRoot, labBatchAction, labBatchesState } from "./lab/lab-batches-app.mts";
import { readTrialTrace } from "./lab/lab-trace-store.mts";
import { issueLabPreviewTicket, PreviewError, resolveLabPreview } from "./lab/lab-preview.mts";
import { assertTraceReadable, getPublicReview, issueReviewPreviewTicket, ReviewError, revealBatchReview, saveReviewEvaluation, sealBatchReview } from "./lab/lab-review.mts";
import { buildLabReport, ReportError } from "./lab/lab-report.mts";
import { unifiedTimeline } from "./lab/lab-trace-view.mts";
import { attachRealUsage, estimateOccupancy, realUsageFor, type Occupancy } from "./sessions/context-occupancy.mts";

type Mode = "authenticated" | "anonymous";

// Host opt-in is a file this user placed here; nothing else has to be configured.
export const DEFAULT_GRANT = join(homedir(), ".cockpit-mobile", "mobile.grant");

// Discovery stats the grant and never contacts Cockpit or opens its credential.
export function enabledApps(mode: Mode, grantPath = process.env.PI_MOBILE_COCKPIT_GRANT ?? DEFAULT_GRANT) {
	if (mode !== "authenticated") return [];
	const apps = ["container", "qwen", "opencode-go", "prompts", "network", "tools", "requests", "skills", "feedback", "lab"];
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
	lookup?: SessionLookup, onFeedbackToggle?: (enabled: boolean) => void) {
	if ((req.method === "GET" || req.method === "HEAD") && url.pathname.startsWith("/api/apps/lab/preview/")) {
		const rest = url.pathname.slice("/api/apps/lab/preview/".length);
		const slash = rest.indexOf("/");
		const ticketRaw = slash >= 0 ? rest.slice(0, slash) : rest;
		const relRaw = slash >= 0 ? rest.slice(slash + 1) : "";
		let ticket; let rel;
		try { ticket = decodeURIComponent(ticketRaw); rel = decodeURIComponent(relRaw); }
		catch { return {code:400,body:{error:"预览路径不合法"}}; }
		if (!ticket) return {code:404,body:{error:"预览票据无效"}};
		try {
			const file = resolveLabPreview(defaultLabRoot(), ticket, rel);
			const csp = "sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'none'; media-src 'self' data:; object-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
			return {code:200,body:file.data,type:file.type,headers:{"Content-Security-Policy":csp,"Access-Control-Allow-Origin":"*","Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Length":String(file.data.length)}};
		} catch (error) {
			const status = error instanceof PreviewError ? error.status : 500;
			return {code:status,body:{error:error instanceof Error ? error.message : "预览不可用"}};
		}
	}
	const { origin, host } = req.headers;
	if (!host || (origin !== undefined && origin !== `https://${host}` && origin !== `http://${host}`)
		|| req.headers["sec-fetch-site"] === "cross-site") return { code: 403, body: { error: "来源不允许" } };
	if (url.pathname === "/api/apps/lab/report") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method !== "GET") return {code:405,body:{error:"报告只支持读取"}};
		const batchId = url.searchParams.get("batchId") ?? "";
		if (!batchId) return {code:400,body:{error:"缺少批次号"}};
		try { return {code:200,body:buildLabReport(defaultLabRoot(), batchId)}; }
		catch (error) {
			const status = error instanceof ReportError ? error.status : (error instanceof Error && /盲评揭晓/.test(error.message) ? 409 : 404);
			return {code:status,body:{error:error instanceof Error ? error.message : "无法生成报告"}};
		}
	}
	if (url.pathname === "/api/apps/lab/review/reveal") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		const body = await readJson(req, 16000);
		if (!body || typeof body.batchId !== "string") return {code:400,body:{error:"缺少批次号"}};
		try {
			revealBatchReview(defaultLabRoot(), body.batchId, { confirm: body.confirm === true, ...(typeof body.revision === "string" ? { revision: body.revision } : {}) });
			return {code:200,body:getPublicReview(defaultLabRoot(), body.batchId)};
		} catch (error) {
			const status = error instanceof ReviewError ? error.status : 500;
			return {code:status,body:{error:error instanceof Error ? error.message : "揭晓失败"}};
		}
	}
	if (url.pathname === "/api/apps/lab/review/evaluate") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		const body = await readJson(req, 16000);
		if (!body || typeof body.batchId !== "string" || typeof body.ticket !== "string" || typeof body.revision !== "string") return {code:400,body:{error:"缺少批次、作品票据或修订号"}};
		const choice = body.choice;
		if (choice !== "usable" && choice !== "needs-work" && choice !== "later") return {code:400,body:{error:"评价选项不合法"}};
		try {
			saveReviewEvaluation(defaultLabRoot(), body.batchId, body.ticket, { choice, revision: body.revision, ...(typeof body.note === "string" ? { note: body.note } : {}), ...(body.selfMarked === true ? { selfMarked: true } : {}) });
			return {code:200,body:getPublicReview(defaultLabRoot(), body.batchId)};
		} catch (error) {
			const status = error instanceof ReviewError ? error.status : 500;
			return {code:status,body:{error:error instanceof Error ? error.message : "保存失败"}};
		}
	}
	if (url.pathname === "/api/apps/lab/review" || url.pathname === "/api/apps/lab/review/preview-ticket") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (url.pathname === "/api/apps/lab/review/preview-ticket") {
			if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
			const body = await readJson(req, 16000);
			if (!body || typeof body.batchId !== "string" || typeof body.ticket !== "string") return {code:400,body:{error:"缺少批次或作品票据"}};
			try { return {code:200,body:issueReviewPreviewTicket(defaultLabRoot(), body.batchId, body.ticket)}; }
			catch (error) { return {code:error instanceof ReviewError ? error.status : 500,body:{error:error instanceof Error ? error.message : "无法预览"}}; }
		}
		if (req.method === "GET") {
			const batchId = url.searchParams.get("batchId") ?? "";
			if (!batchId) return {code:400,body:{error:"缺少批次号"}};
			try { return {code:200,body:getPublicReview(defaultLabRoot(), batchId)}; }
			catch (error) { return {code:error instanceof ReviewError ? error.status : 500,body:{error:error instanceof Error ? error.message : "读取失败"}}; }
		}
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		const body = await readJson(req, 16000);
		if (!body || typeof body.batchId !== "string") return {code:400,body:{error:"缺少批次号"}};
		try { return {code:200,body:sealBatchReview(defaultLabRoot(), body.batchId)}; }
		catch (error) { return {code:error instanceof ReviewError ? error.status : 400,body:{error:error instanceof Error ? error.message : "封批失败"}}; }
	}
	if (url.pathname === "/api/apps/lab/preview-ticket") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		const body = await readJson(req, 16000);
		if (!body || typeof body.trialId !== "string") return {code:400,body:{error:"缺少试做号"}};
		try { return {code:200,body:issueLabPreviewTicket(defaultLabRoot(), body.trialId)}; }
		catch (error) {
			const status = error instanceof PreviewError ? error.status : 500;
			return {code:status,body:{error:error instanceof Error ? error.message : "无法预览"}};
		}
	}
	if (url.pathname === "/api/apps/lab/trace") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method !== "GET") return {code:405,body:{error:"轨迹只支持读取"}};
		const trialId = url.searchParams.get("trialId") ?? "";
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(trialId)) return {code:400,body:{error:"试做号不合法"}};
		const afterSeq = Number(url.searchParams.get("afterSeq") ?? 0);
		const limit = Number(url.searchParams.get("limit") ?? 100);
		try { assertTraceReadable(defaultLabRoot(), trialId); }
		catch (error) { return {code:error instanceof ReviewError ? error.status : 500,body:{error:error instanceof Error ? error.message : "轨迹暂不可读"}}; }
		const page = readTrialTrace(defaultLabRoot(), trialId, { afterSeq: Number.isFinite(afterSeq) ? afterSeq : 0, limit: Number.isFinite(limit) ? limit : 100 });
		if ("error" in page) return {code:404,body:{error:page.error}};
		return {code:200,body:page};
	}
	if (url.pathname === "/api/apps/lab/batches") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method === "GET") {
			try { return {code:200,body:labBatchesState(defaultLabRoot())}; }
			catch (error) { return {code:500,body:{error:error instanceof Error?error.message:String(error)}}; }
		}
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		const body = await readJson(req, 64000);
		if (!body) return {code:400,body:{error:"请求格式不对"}};
		return labBatchAction(defaultLabRoot(), body);
	}
	if (url.pathname === "/api/apps/lab/trial") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		if (req.method === "GET") {
			try { return {code:200,body:labTrialState(defaultLabRoot())}; }
			catch (error) { return {code:500,body:{error:error instanceof Error?error.message:String(error)}}; }
		}
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		const body = await readJson(req, 16000);
		if (!body) return {code:400,body:{error:"请求格式不对"}};
		return labTrialStart(defaultLabRoot(), body);
	}
	if (url.pathname === "/api/apps/lab" || url.pathname === "/api/apps/lab/check") {
		if (mode !== "authenticated") return {code:401,body:{error:"需要鉴权"}};
		const check = url.pathname.endsWith("/check");
		if (!check && req.method === "GET") return labSettings({kind:"read"});
		if (req.method !== "POST") return {code:405,body:{error:"请求不支持"}};
		return labSettings({kind:check?"check":"save",body:await readJson(req, 320000)});
	}
	const login = req.method === "POST" && url.pathname === "/api/apps/cockpit/login";
	const write = login || req.method === "POST" && url.pathname === "/api/apps/cockpit/change";
	if ((!write && req.method !== "GET" && !(req.method === "POST" && (url.pathname === "/api/apps/aiusage/backfill" || url.pathname === "/api/apps/quota/refresh" || url.pathname === "/api/apps/network" || url.pathname === "/api/apps/prompts" || url.pathname === "/api/apps/tools" || url.pathname === "/api/apps/skills" || url.pathname === "/api/apps/ideas/file" || url.pathname === "/api/apps/feedback" || url.pathname === "/api/apps/task-app/ticket" || url.pathname === "/api/apps/task-app/revert" || url.pathname === "/api/apps/chat-app/ticket"))) || (url.search && url.pathname !== "/api/apps/aiusage" && url.pathname !== "/api/apps/prompts" && url.pathname !== "/api/apps/network" && url.pathname !== "/api/apps/tools" && url.pathname !== "/api/apps/skills" && url.pathname !== "/api/apps/ideas/file" && url.pathname !== "/api/apps/feedback" && url.pathname !== "/api/apps/task-app" && url.pathname !== "/api/apps/task-app/versions" && url.pathname !== "/api/apps/chat-app")) return { code: 400, body: { error: "请求不支持" } };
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
		// The Skill roots decide whether a shadowed file is personal or project; the catalog needs both.
		const skillRootsArg = { cwd: session.sessionManager.getHeader()?.cwd,
			agentDir: process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent") };
		// Clearing drops only the captured records for this session; the session file and its messages are untouched.
		if (url.searchParams.get("view") === "requests" && req.method === "POST") {
			if (url.searchParams.get("environment") !== "host") return { code: 400, body: { error: "仅支持当前本机会话的记录" } };
			const inspection = sessionInspection(session);
			const cleared = inspection?.clear({ environment: "host", sessionFile: toolFile }) ?? 0;
			return { code: 200, body: { cleared, retention: "仅本次进程内存，重启后为空", capacity: inspection?.capacity() ?? 400 } };
		}
		if (req.method === "GET") {
			// The body as it is on disk right now, located through this session (so the cwd is never guessed).
			if (url.searchParams.get("view") === "skill") {
				const name = url.searchParams.get("name") ?? "";
				const file = url.searchParams.get("file") ?? undefined;
				const cwd = session.sessionManager.getHeader()?.cwd ?? process.cwd();
				const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
				try {
					return { code: 200, body: readSkillBody(session, { cwd, agentDir }, name, file) };
				} catch (error) {
					return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
				}
			}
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
			return { code: 200, body: { ...listSessionTools(session), skills: listSessionSkills(session, disabledSkills(session.sessionManager), skillRootsArg), events } };
		}
		const body = await readJson(req);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const names = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
		const skillView = () => listSessionSkills(session, disabledSkills(session.sessionManager), skillRootsArg);
		// Session-level Skill state: disabling writes a session record, editing the body writes the shared file.
		if (body.skillDisabled !== undefined) {
			const disabled = setDisabledSkills(session, names(body.skillDisabled));
			return { code: 200, body: { ...listSessionTools(session), skills: skillView(), events: (found.trace?.list() ?? []).slice(0, 40), disabled } };
		}
		if (typeof body.skillName === "string" && (typeof body.skillBody === "string" || body.skillTrash === true)) {
			const cwd = session.sessionManager.getHeader()?.cwd ?? process.cwd();
			const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
			// A covered row shares its name with the winner, so the file decides which one is meant.
			const file = typeof body.skillFile === "string" ? body.skillFile : undefined;
			try {
				const result = typeof body.skillBody === "string"
					? editSkillBody(session, { cwd, agentDir }, body.skillName, body.skillBody, file)
					: trashSkillAt(session, { cwd, agentDir }, body.skillName, file);
				return { code: 200, body: { ...result, ...listSessionTools(session), skills: skillView() } };
			} catch (error) {
				return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
			}
		}
		const result = applyToolSelection(session, { enable: names(body.enable), disable: names(body.disable) });
		return { code: 200, body: { ...listSessionTools(session), events: (found.trace?.list() ?? []).slice(0, 40), selection: result } };
	}
	if (url.pathname === "/api/apps/prompts") {
		const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		const cwd = url.searchParams.get("cwd") ?? process.cwd();
		if (req.method === "POST") return await writePromptSetting(req, cwd, agentDir);
		return { code: 200, body: promptStatus(cwd, agentDir) };
	}
	/** The task the caller asked about, together with its directory; shared by both version routes. */
	const taskTarget = (sessionFile: unknown, taskId: unknown): { cwd: string; taskId: string } | { error: string } => {
		const found = lookup?.(typeof sessionFile === "string" ? sessionFile : "");
		if (!found) return { error: "会话未打开，先在手机上打开这个会话" };
		const cwd = found.session.sessionManager.getHeader()?.cwd ?? "";
		if (!cwd || typeof taskId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(taskId)) return { error: "任务号不合法" };
		return { cwd, taskId };
	};
	if (url.pathname === "/api/apps/task-app/versions") {
		const target = taskTarget(url.searchParams.get("sessionFile"), url.searchParams.get("taskId"));
		if ("error" in target) return { code: 400, body: { error: target.error } };
		return { code: 200, body: { current: readAppMeta(target.cwd, target.taskId), versions: listAppVersions(target.cwd, target.taskId) } };
	}
	if (url.pathname === "/api/apps/task-app/revert") {
		const body = await readJson(req);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const target = taskTarget(body.sessionFile, body.taskId);
		if ("error" in target) return { code: 400, body: { error: target.error } };
		const found = lookup?.(String(body.sessionFile ?? ""));
		try {
			const stored = revertTaskApp(target.cwd, target.taskId, typeof body.hash === "string" ? body.hash : "");
			// The task record must describe the version that is now current.
			found?.session && (found.session as unknown as { collab?: { checklist: { recordApp(session: unknown, taskId: string, app: { hash: string; at: string; size: number }): void } } }).collab?.checklist.recordApp(found.session, target.taskId, { hash: stored.hash, at: stored.at, size: stored.size });
			return { code: 200, body: { current: { hash: stored.hash, at: stored.at, size: stored.size }, versions: listAppVersions(target.cwd, target.taskId) } };
		} catch (error) {
			return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
		}
	}
	if (url.pathname === "/api/apps/chat-app/ticket") {
		// A page the conversation made for itself: same one-time ticket, no token inside the frame.
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		const body = await readJson(req);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const found = lookup?.(typeof body.sessionFile === "string" ? body.sessionFile : "");
		if (!found) return { code: 409, body: { error: "会话未打开，先在手机上打开这个会话" } };
		const cwd = found.session.sessionManager.getHeader()?.cwd ?? "";
		const appId = typeof body.appId === "string" ? body.appId : "";
		if (!cwd || !/^[A-Za-z0-9_-]{1,64}$/.test(appId)) return { code: 400, body: { error: "应用名不合法" } };
		const file = pathMod.join(cwd, ".pi", "apps", appId, "app.html");
		if (!fs.existsSync(file)) return { code: 404, body: { error: "这个应用还没有页面" } };
		return { code: 200, body: { ticket: issueAppTicket(file) } };
	}
	if (url.pathname === "/api/apps/chat-app") {
		const file = consumeAppTicket(url.searchParams.get("ticket") ?? "");
		if (!file) return { code: 404, body: { error: "这个链接已失效，请重新打开" } };
		return { code: 200, body: fs.readFileSync(file, "utf8"), type: "text/html; charset=utf-8",
			headers: { "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" } };
	}
	if (url.pathname === "/api/apps/task-app/ticket") {
		// The frame gets a one-time ticket instead of the API token; the page runs without it.
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		const body = await readJson(req);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const found = lookup?.(typeof body.sessionFile === "string" ? body.sessionFile : "");
		if (!found) return { code: 409, body: { error: "会话未打开，先在手机上打开这个会话" } };
		const cwd = found.session.sessionManager.getHeader()?.cwd ?? "";
		const taskId = typeof body.taskId === "string" ? body.taskId : "";
		if (!cwd || !/^[A-Za-z0-9_-]{1,64}$/.test(taskId)) return { code: 400, body: { error: "任务号不合法" } };
		const file = pathMod.join(cwd, ".pi", "tasks", taskId, "app.html");
		if (!fs.existsSync(file)) return { code: 404, body: { error: "这个任务还没有应用" } };
		return { code: 200, body: { ticket: issueAppTicket(file), url: `/api/apps/task-app?ticket=` } };
	}
	if (url.pathname === "/api/apps/task-app") {
		const ticket = url.searchParams.get("ticket") ?? "";
		const file = consumeAppTicket(ticket);
		if (!file) return { code: 404, body: { error: "这个链接已失效，请重新打开" } };
		// Served as its own document, sandboxed: it may run scripts but gets an opaque origin and no network.
		return { code: 200, body: fs.readFileSync(file, "utf8"), type: "text/html; charset=utf-8",
			headers: { "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" } };
	}
	if (url.pathname === "/api/apps/ideas/file") {
		// An idea's picture or file is written under that directory's own ideas folder, never elsewhere.
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		const body = await readJson(req, 12 * 1024 * 1024);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const found = lookup?.(typeof body.sessionFile === "string" ? body.sessionFile : "");
		if (!found) return { code: 409, body: { error: "会话未打开，先在手机上打开这个会话" } };
		const cwd = found.session.sessionManager.getHeader()?.cwd ?? "";
		const asked = typeof body.cwd === "string" ? body.cwd : "";
		if (!cwd || pathMod.resolve(asked) !== pathMod.resolve(cwd)) return { code: 400, body: { error: "灵感目录与会话不匹配" } };
		if (typeof body.name !== "string" || typeof body.data !== "string") return { code: 400, body: { error: "缺附件内容" } };
		try {
			return { code: 200, body: saveIdeaFile(cwd, body.name, String(body.mime ?? ""), body.data) };
		} catch (error) {
			return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
		}
	}
	if (url.pathname === "/api/apps/feedback") {
		// 全局工具反馈：读取与手机上的处理动作（采纳/忽略/重开/删除）加开关；模型写入走 tool_use，不在这里。
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		if (!apps.includes("feedback")) return { code: 404, body: { error: "应用不可用" } };
		if (req.method === "GET") {
			try {
				return { code: 200, body: readToolFeedback() };
			} catch (error) {
				return { code: 500, body: { error: error instanceof Error ? error.message : String(error) } };
			}
		}
		const body = await readJson(req);
		if (!body) return { code: 400, body: { error: "请求格式不对" } };
		const revision = typeof body.revision === "string" ? body.revision : undefined;
		try {
			if (typeof body.enabled === "boolean") {
				const next = setToolFeedbackEnabled(body.enabled);
				// 开关变了要让已打开的会话立即重建 tool_use（描述里出现或撤下 feedback.submit）。
				onFeedbackToggle?.(next.enabled);
			}
			else if (body.action === "accept" || body.action === "ignore") setToolFeedbackStatus(String(body.id ?? ""), body.action === "accept" ? "accepted" : "ignored", revision);
			else if (body.action === "reopen") setToolFeedbackStatus(String(body.id ?? ""), "open", revision);
			else if (body.action === "delete") deleteToolFeedback(String(body.id ?? ""), revision);
			else return { code: 400, body: { error: "不支持的反馈操作" } };
			return { code: 200, body: readToolFeedback() };
		} catch (error) {
			return { code: 400, body: { error: error instanceof Error ? error.message : String(error) } };
		}
	}
	if (url.pathname === "/api/apps/skills") {
		// Skill management is file-level, like prompts: it works on cwd + agentDir and never needs a live session.
		// No cwd means no project identity: only the personal scope is reported, never the server's own directory.
		const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		const cwd = url.searchParams.get("cwd") ?? undefined;
		if (req.method === "POST") return await writeSkillSetting(req, cwd, agentDir);
		return { code: 200, body: skillsStatus(cwd, agentDir) };
	}
	if (url.pathname === "/api/apps/qwen") {
		if (!apps.includes("qwen")) return { code: 404, body: { error: "应用不可用" } };
		const root = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		return { code: 200, body: qwenUsage(root) };
	}
	if (url.pathname === "/api/apps/opencode-go") {
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		if (!apps.includes("opencode-go")) return { code: 404, body: { error: "应用不可用" } };
		// Default read is the local observation cache: opening a page never calls the upstream quota API.
		return { code: 200, body: readCachedOpenCodeSnapshot() };
	}
	if (url.pathname === "/api/apps/quota") {
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		if (!apps.includes("qwen")) return { code: 404, body: { error: "应用不可用" } };
		if (req.method !== "GET") return { code: 405, body: { error: "只支持读取" } };
		return { code: 200, body: readQuotaView() };
	}
	if (url.pathname === "/api/apps/quota/refresh") {
		if (mode !== "authenticated") return { code: 401, body: { error: "需要鉴权" } };
		if (!apps.includes("qwen")) return { code: 404, body: { error: "应用不可用" } };
		if (req.method !== "POST") return { code: 405, body: { error: "请求不支持" } };
		const body = await readJson(req, 10000);
		if(body?.channel==="openai-codex"){const result=await refreshCodex();return {code:200,body:{quota:readQuotaView(),result}}}
		if (!body || body.channel !== "opencode-go") return { code: 400, body: { error: "不支持的渠道" } };
		const result = await refreshOpenCodeQuota();
		return { code: 200, body: { quota: readQuotaView(), result } };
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
	if ((!write && url.pathname !== "/api/apps/cockpit") || !apps.includes("cockpit") || !grantPath) {
		return { code: 404, body: { error: "应用不可用" } };
	}
	const denied = { code: 403, body: { error: "Cockpit 主机授权不可用" } };
	const grant = await readGrant(grantPath).catch(() => undefined);
	if (!grant) return denied;
	let refreshAccount: string | undefined;
	let refreshHandled = false;
	try {
		const payload = write ? await readOperation(req, login ? "login" : "change").catch(() => undefined) : undefined;
		if (write && !payload) return { code: 400, body: { error: "操作无效" } };
		if (write && !login) {
			const parsed = JSON.parse(payload!) as { id?: string; action?: string };
			if (parsed.action === "refresh" && typeof parsed.id === "string") {
				const gate = beginCockpitRefresh(parsed.id);
				if (!gate.allowed) return { code: 429, body: { error: gate.message } };
				refreshAccount = parsed.id;
			}
		}
		const response = await send(port, grant, login ? "login" : write ? "change" : "snapshot", payload);
		if (response.statusCode === 401 || response.statusCode === 403) {
			if (refreshAccount && !refreshHandled) { finishCockpitRefresh(refreshAccount, "failed"); refreshHandled = true; }
			return denied;
		}
		if (!login && write && response.statusCode === 204) {
			if (refreshAccount) { finishCockpitRefresh(refreshAccount, "ok"); refreshHandled = true; }
			return { code: 200, body: { ok: true } };
		}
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
		if (!write && !login) recordCockpitSnapshot(body);
		return { code: 200, body };
	} catch {
		if (refreshAccount && !refreshHandled) finishCockpitRefresh(refreshAccount, "failed");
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
