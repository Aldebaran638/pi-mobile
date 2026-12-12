// pi mobile server — bridges a phone PWA to the local pi coding agent.
// Runs the exact same pi source tree as the `pi` CLI (via tsx + monorepo tsconfig).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { gzip } from "node:zlib";
import { execFile } from "node:child_process";
import { WebSocketServer, WebSocket } from "ws";
import {
	createAgentSession,
	ModelRuntime,
	SessionManager,
	getAgentDir,
	DefaultResourceLoader,
	type AgentSession,
	type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";
import type { ImageContent } from "@earendil-works/pi-ai";
import { MobileCollaboration } from "./collaboration.mts";
import { configureModelNetwork } from "./model-network.mts";
import { getThemePack, parseThemePackRequest, prepareThemePack } from "./theme-pack.mts";
import { selectWebDirectory } from "./web-directory.mts";
import { ShortcutStore } from "./shortcuts.mts";
import { AliasStore } from "./directory-aliases.mts";

configureModelNetwork();

// readSessionTailId was a local helper in the older pi tree; the new tree dropped it,
// so we inline it here. It reads the last complete entry without loading the whole history.
async function readSessionTailId(filePath: string, size: number): Promise<string | undefined> {
	const file = await fs.promises.open(filePath, "r");
	try {
		let end = size;
		let foundTerminator = false;
		let chunks: Buffer[] = [];
		while (end > 0) {
			const start = Math.max(0, end - 8192);
			const buffer = Buffer.allocUnsafe(end - start);
			const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
			if (bytesRead !== buffer.length) return undefined;
			let lineEnd = buffer.length;
			for (let i = buffer.length - 1; i >= 0; i--) {
				if (buffer[i] !== 10) continue;
				if (foundTerminator) {
					chunks.push(buffer.subarray(i + 1, lineEnd));
					try {
						const entry = JSON.parse(Buffer.concat(chunks.reverse()).toString("utf8"));
						if (entry && entry.type !== "session" && typeof entry.id === "string") return entry.id;
					} catch {}
					chunks = [];
				}
				foundTerminator = true;
				lineEnd = i;
			}
			if (foundTerminator) chunks.push(buffer.subarray(0, lineEnd));
			end = start;
		}
		chunks.reverse();
		try {
			const entry = JSON.parse(Buffer.concat(chunks).toString("utf8"));
			return entry && entry.type !== "session" && typeof entry.id === "string" ? entry.id : undefined;
		} catch {
			return undefined;
		}
	} finally {
		await file.close();
	}
}

const PORT = Number(process.env.PI_MOBILE_PORT || 4780);
const HOST = process.env.PI_MOBILE_HOST || "0.0.0.0";
// 后端文件在 server/ 子目录；静态前端是 frontend/dist 的构建产物，主题在项目根的 themes/。
const ROOT_DIR = path.join(import.meta.dirname, "..");
const WEB_DIR = selectWebDirectory(ROOT_DIR, process.env.PI_MOBILE_WEB);
const THEMES_DIR = path.join(ROOT_DIR, "themes"); // 主题/素材包目录(独立于前端构建产物, 需单独路由)
// 快捷键绑定存项目目录下的 shortcuts.json，手改也能生效（重启后读回）。
const shortcuts = new ShortcutStore(path.join(ROOT_DIR, "shortcuts.json"));
// 目录别名存项目根目录的 directories.json，侧栏「活跃目录」用别名显示。
const aliases = new AliasStore(path.join(ROOT_DIR, "directories.json"));
const TOKEN_DIR = path.join(os.homedir(), ".pi-mobile");
const TOKEN_FILE = path.join(TOKEN_DIR, "token");
const NO_AUTH = process.env.PI_MOBILE_NO_AUTH === "1";

function loadToken(): string {
	if (NO_AUTH) return "no-auth";
	try {
		const t = fs.readFileSync(TOKEN_FILE, "utf8").trim();
		if (t) return t;
	} catch {}
	const t = crypto.randomBytes(16).toString("hex");
	fs.mkdirSync(TOKEN_DIR, { recursive: true });
	fs.writeFileSync(TOKEN_FILE, t + "\n", { mode: 0o600 });
	return t;
}
const TOKEN = loadToken();

// 只注入 mobile 会话的系统提示(TUI 走自己的 DefaultResourceLoader,不受影响)。
// 教 AI 用 `file:` 链接把文件发给用户下载;并告知用户上传文件落在 uploads/ 子目录。
const FILE_SEND_INSTRUCTION = [
	"【给用户的文件】当你想让用户下载某个文件时,在回复里输出一行 Markdown 链接,",
	"格式 `[文件名](file:/绝对路径)` —— 客户端会把这种 `file:` 链接渲染成下载按钮。",
	"只用于你确实想交给用户的文件(生成物、截图、报告等)。",
	"", 
	"【用户上传的文件】用户从手机端上传的文件会保存在工作目录的 `uploads/` 子目录下,",
	"你可以直接用 read 工具读取;图片则会同时以图像形式提供给你。",
].join("\n");

// ---------------------------------------------------------------------------
// Session state
// ---------------------------------------------------------------------------
let modelRuntime: Awaited<ReturnType<typeof ModelRuntime.create>> | undefined;
type QueueFilePayload = { name: string; mime?: string; isImage?: boolean; path?: string; size?: number };
type QueueItemPayload = { id: string; text: string; files: QueueFilePayload[] };

interface SessionEntry {
	session: AgentSession;
	sm: InstanceType<typeof SessionManager>;
	cwd: string;
	unsubscribe: () => void;
	// P5: 最后活动时间。回收器靠它判定"闲置多久"; 任何事件都会刷新它。
	lastActive: number;
	// P3: 事件驱动的"运行中"标志(非 stale getter)。running = streaming || compacting,
	// 驱动会话列表蓝点——turn 和压缩都算"运行中"。
	streaming: boolean;
	compacting: boolean;
	// 最后一次 queue_update 的快照。刷新/重连时 hello 要把它带上，否则队列气泡
	// 要等到下一次队列变化才会重新出现。*Items 是带附件的结构化版本。
	queue?: { steering: string[]; followUp: string[] };
	queueItems?: { steering: QueueItemPayload[]; followUp: QueueItemPayload[] };
	// 入队时记下的原始正文与附件元数据，queue_update 只有正文，靠它把附件配回去。
	queueMeta?: { text: string; files: QueueFilePayload[] }[];
	// 交互协作(选择题/计划模式/后台shell/工具权限)编排器。attach 后把 pi 的
	// setInteractiveHooks 接上, UI 调用经 MobileUIContext 桥到手机 WebSocket。
	collab?: MobileCollaboration;
}
// queue_update 只带正文；把入队时记下的附件按正文配回去，并按当前队列修剪记录。
// 同一段正文可能被排多次，所以按顺序逐个领走。
function attachQueueMeta(entry: SessionEntry): { steering: QueueItemPayload[]; followUp: QueueItemPayload[] } {
	const pool = (entry.queueMeta ?? []).map((meta, index) => ({ ...meta, index, used: false }));
	const take = (text: string, seq: number): QueueItemPayload => {
		const found = pool.find((meta) => !meta.used && meta.text === text.trim());
		if (found) found.used = true;
		return { id: `q${seq}:${found ? found.index : "x"}`, text, files: found?.files ?? [] };
	};
	const steering = (entry.queue?.steering ?? []).map((text, index) => take(text, index));
	const followUp = (entry.queue?.followUp ?? []).map((text, index) => take(text, steering.length + index));
	// 只有被当前队列用到的记录留着，消费掉的自然清空
	entry.queueMeta = pool.filter((meta) => meta.used).map(({ text, files }) => ({ text, files }));
	return { steering, followUp };
}

// All live sessions, keyed by sessionFile path. Multiple can coexist; a
// background session keeps its turn running even while it is not viewed.
const sessions = new Map<string, SessionEntry>();
// P3: 实时"正在跑"状态。key = sessionFile(绝对路径)。agent_start 时加入,
// agent_settled 时移除。与 viewedKey 无关——后台会话的翻转也会广播给所有连接,
// 驱动会话列表的状态灯(Q2.B)。
const running = new Set<string>();
// The session the connection is currently viewing. (P1: module-level single
// view; P2 makes this per-connection.)
let viewedKey: string | undefined;
// Viewed-session aliases so the bulk of existing code that reads
// `session`/`sm`/`cwd`/`unsubscribe` keeps working unchanged. They always
// point at the viewed entry; background sessions are read via the Map.
let session: AgentSession | undefined;
let sm: InstanceType<typeof SessionManager> | undefined;
let cwd: string | undefined;
let unsubscribe: (() => void) | undefined;
function setViewed(key?: string) {
	viewedKey = key;
	const e = key ? sessions.get(key) : undefined;
	session = e?.session;
	sm = e?.sm;
	cwd = e?.cwd;
	unsubscribe = e?.unsubscribe;
}
const clients = new Set<WebSocket>();
const completionStreams = new Set<http.ServerResponse>();
// viewed session 的协作编排器(collab 在 SessionEntry 上, AgentSession 别名上没有)。
function viewedCollab(): MobileCollaboration | undefined {
	return viewedKey ? sessions.get(viewedKey)?.collab : undefined;
}

function sendCompletion(sessionFile: string, entry: SessionEntry) {
	const line = JSON.stringify({ sessionFile, title: sessionTitleOf(entry), at: Date.now() }) + "\n";
	for (const stream of completionStreams) {
		if (stream.writableLength > 16_384) stream.destroy();
		else stream.write(line);
	}
}

// Keep the shared runtime (sessions hold a reference to it), but reload its local catalog
// when models.json changes. Serialize refreshes so requests never validate against a half-built catalog.
let runtimeSync: Promise<Awaited<ReturnType<typeof ModelRuntime.create>>> | undefined;
let modelsRevision: string | undefined;
async function getRuntime() {
	if (runtimeSync) return runtimeSync;
	runtimeSync = (async () => {
		let revision: string;
		try { revision = fs.readFileSync(path.join(getAgentDir(), "models.json"), "utf8"); }
		catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; revision = ""; }
		if (!modelRuntime) modelRuntime = await ModelRuntime.create();
		else if (revision !== modelsRevision) await modelRuntime.refresh({ allowNetwork: false });
		modelsRevision = revision;
		return modelRuntime;
	})();
	try { return await runtimeSync; } finally { runtimeSync = undefined; }
}

async function availableModels(rt: Awaited<ReturnType<typeof getRuntime>>) {
	return (await rt.getAvailable()).map((m) => ({ provider: m.provider, id: m.id, name: m.name, reasoning: m.reasoning, thinkingLevelMap: m.thinkingLevelMap }));
}

// 每个 WS 连接订阅的后台终端实时流: ws -> (terminalId -> {timer,lastLen})
// 连接断开时必须清掉定时器, 否则会一直空转轮询
const wsTermStreams = new WeakMap<WebSocket, Map<string, { previous: string; timer: ReturnType<typeof setInterval> | null }>>();

function stopTermStreams(ws: WebSocket) {
	const subs = wsTermStreams.get(ws);
	if (!subs) return;
	for (const sub of subs.values()) if (sub.timer) clearInterval(sub.timer);
	subs.clear();
	wsTermStreams.delete(ws);
}

function broadcast(msg: unknown) {
	const data = JSON.stringify(msg);
	for (const ws of clients) {
		if (ws.readyState !== WebSocket.OPEN) { clients.delete(ws); continue; }
		// a socket can die between the readyState check and the write; a throw here
		// would otherwise break the loop and starve every client after this one.
		try { ws.send(data); } catch { clients.delete(ws); }
	}
}
// P2: 每条 ws 连接各自记住自己在看哪个会话 (ws.viewedKey)。事件/状态只推给
// "正在查看该会话" 的连接, 不再全局广播 —— 多界面同跑互不串显、互不停住。
function connsViewing(key?: string): WebSocket[] {
	return [...clients].filter((c) => (c as any).viewedKey === key && c.readyState === WebSocket.OPEN);
}
function sendToViewing(key: string | undefined, msg: unknown) {
	const data = JSON.stringify(msg);
	for (const c of connsViewing(key)) { try { c.send(data); } catch { clients.delete(c); } }
}

function sessionName(e?: SessionEntry): string | undefined {
	return (e?.sm ?? sm)?.getSessionName();
}

// 头部标题: 显式会话名(TUI 里改过名)优先, 否则第一条用户消息
// (与会话列表行标题同一规则), 最后兜底"新会话"。服务器统一计算,
// 头部和会话列表永不漂移。
function sessionTitleOf(e?: SessionEntry): string {
	const name = sessionName(e);
	if (name) return name;
	for (const en of (e?.sm ?? sm)?.getEntries() ?? []) {
		if (en.type === "message" && en.message?.role === "user") {
			const text = normalizeUserText(en.message.content).replace(/\s+/g, " ").trim();
			if (text) return text.slice(0, 60);
		}
	}
	return "新会话";
}

// Drift = the in-memory session node differs from the last entry in the file
// (same condition the TUI footer refresh icon reacts to). External writers
// (TUI on the same machine, manual edits, compaction rewrites) advance the
// file tail without touching our SessionManager's in-memory tree.
async function sessionDrift(e?: SessionEntry): Promise<boolean> {
	const mgr = e?.sm ?? sm;
	const sess = e?.session ?? session;
	if (!mgr || !sess?.sessionFile) return false;
	try {
		const size = fs.statSync(sess.sessionFile).size;
		const tailId = await readSessionTailId(sess.sessionFile, size);
		if (tailId === undefined) return false;
		const branch = mgr.getBranch();
		const current = branch.length ? branch[branch.length - 1].id : null;
		return tailId !== current;
	} catch {
		return false;
	}
}

// pi 的 getContextUsage() 遇到"压缩条目之后仍缺 usage 的 assistant 条目"会直接抛
// (compaction.ts 里 calculateContextTokens(message.usage) 没有判空)。一个不完整的会话
// 文件不该让整份 state 快照失败: 否则 /api/open 报 500、compaction_end 后不再有 state,
// 客户端按钮永远停在"压缩中"。拿不到就把上下文用量当作未知。
function safeContextUsage(sess?: { getContextUsage?: () => unknown }) {
	try { return sess?.getContextUsage?.() ?? null; } catch { return null; }
}

async function stateOf(e?: SessionEntry) {
	const sess = e?.session ?? session;
	return {
		open: !!sess,
		cwd: e?.cwd ?? cwd,
		sessionFile: sess?.sessionFile,
		sessionName: sessionName(e),
		sessionTitle: sessionTitleOf(e),
		streaming: sess?.isStreaming ?? false,
		compacting: sess?.isCompacting ?? false,
		model: sess?.model ? { provider: sess.model.provider, id: sess.model.id, name: sess.model.name } : null,
		thinkingLevel: sess?.thinkingLevel,
		permissionMode: (e?.collab ?? sessions.get(viewedKey)?.collab)?.permissionMode ?? "ask",
		contextUsage: safeContextUsage(sess),
		drift: await sessionDrift(e),
	};
}
// Backward-compatible: state of the viewed session.
async function state() { return stateOf(); }

async function teardown() {
	if (!viewedKey) return;
	const closingKey = viewedKey;
	const e = sessions.get(closingKey);
	if (!e) { setViewed(undefined); return; }
	try { e.unsubscribe(); } catch {}
	try { e.session.dispose(); } catch {}
	sessions.delete(viewedKey);
	running.delete(viewedKey);
	setViewed(undefined);
	broadcast({ type: "closed", sessionFile: closingKey });
}

// Serialize open/close so concurrent requests don't fight over the runtime.
let exclusiveQueue: Promise<unknown> = Promise.resolve();
function withExclusive<T>(fn: () => Promise<T>): Promise<T> {
	const run = exclusiveQueue.then(fn, fn); // always run after the previous task, even if it failed
	exclusiveQueue = run.catch(() => {});
	return run;
}

function buildHistory(manager = sm) {
	const items: unknown[] = [];
	if (!manager) return items;
	for (const entry of manager.getBranch()) {
		const ts = entry.timestamp;
		const previousLength = items.length;
		switch (entry.type) {
			case "message": {
				const m = entry.message;
				if (m.role === "user") {
					// 用户上传的图片(image 块)也要带给前端渲染; 只抽 text 会把图片从历史里弄丢
					const images = typeof m.content === "string" ? [] : (m.content ?? []).filter((b) => b.type === "image").map((b) => ({ data: b.data, mimeType: b.mimeType }));
					items.push({ kind: "user", text: normalizeUserText(m.content), ...(images.length ? { images } : {}), timestamp: ts });
				} else if (m.role === "assistant") {
					const parts = (m.content ?? []).map((b) => {
						if (b.type === "text") return { type: "text", text: b.text };
						if (b.type === "thinking") return { type: "thinking", text: b.thinking };
						if (b.type === "toolCall") return { type: "toolCall", toolCallId: b.id, toolName: b.name, args: b.arguments };
						return null;
					}).filter(Boolean);
					items.push({
						kind: "assistant",
						messageTimestamp: m.timestamp,
						parts,
						model: m.model,
						provider: m.provider,
						usage: m.usage,
						stopReason: m.stopReason,
						errorMessage: m.errorMessage,
						timestamp: ts,
					});
				} else if (m.role === "toolResult") {
					const text = (m.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
					items.push({ kind: "toolResult", toolCallId: m.toolCallId, toolName: m.toolName, text, isError: m.isError, details: m.details, timestamp: ts });
				} else if (m.role === "bashExecution") {
					items.push({ kind: "bash", command: m.command, output: m.output, exitCode: m.exitCode, cancelled: m.cancelled, excluded: m.excludeFromContext, truncated: m.truncated, timestamp: ts });
				} else if (m.role === "custom") {
					const text = typeof m.content === "string" ? m.content : (m.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
					if (m.display) items.push({ kind: "custom", customType: m.customType, text, timestamp: ts });
				} else if (m.role === "compactionSummary") {
					items.push({ kind: "system", tone: "compaction", text: `Compaction — ${m.summary}`, timestamp: ts });
				} else if (m.role === "branchSummary") {
					items.push({ kind: "system", tone: "branch", text: `Branch summary — ${m.summary}`, timestamp: ts });
				}
				break;
			}
			case "model_change":
				items.push({ kind: "system", tone: "info", text: `Model → ${entry.provider}/${entry.modelId}`, timestamp: ts });
				break;
			case "thinking_level_change":
				items.push({ kind: "system", tone: "info", text: `Thinking level → ${entry.thinkingLevel}`, timestamp: ts });
				break;
			case "compaction":
				// 结构化载荷: 前端渲染成可折叠的压缩卡片(格式化 markdown 摘要),
				// 不再是 "Compaction: ..." 拼接的纯文本 sys pill
				items.push({ kind: "compaction", summary: entry.summary ?? "", tokensBefore: entry.tokensBefore ?? 0, timestamp: ts });
				break;
			case "branch_summary":
				items.push({ kind: "branch", summary: entry.summary ?? "", timestamp: ts });
				break;
			case "custom_message":
				if (entry.display) {
					const text = typeof entry.content === "string" ? entry.content : (entry.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
					items.push({ kind: "custom", customType: entry.customType, text, timestamp: ts });
				}
				break;
			case "label":
				if (entry.label) items.push({ kind: "system", tone: "label", label: entry.label, text: `📌 ${entry.label}`, timestamp: ts });
				break;
			case "session_info":
				// session name handled via state
				break;
		}
		if (items.length > previousLength) {
			(items[items.length - 1] as any).historyId = entry.id;
		}
	}
	return items;
}

function normalizeUserText(content: string | unknown[]): string {
	if (typeof content === "string") return content;
	const text = content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
	// strip skill blocks, keep the user's actual message (mirrors TUI display)
	const m = text.match(/^<skill name="[^"]+" location="[^"]+">\n[\s\S]*?\n<\/skill>(?:\n\n([\s\S]+))?$/);
	if (m) return m[1]?.trim() || text;
	return text;
}

// 权限模式持久化(遗留迁移): pi 现在会把模式原生写进会话文件(tool-permission-mode 条目)。
// 这里只保留一次性读取旧的 .pi/permission-mode.json —— 会话文件里没有原生条目时,
// 用旧值调 setPermissionMode(它会补写原生条目), 之后 json 不再写入。
const PERMISSION_MODE_FILE = path.join(getAgentDir(), "permission-mode.json");
function loadPermissionMode(sessionFile: string): "strict" | "ask" | "allow" | undefined {
	try {
		const data = JSON.parse(fs.readFileSync(PERMISSION_MODE_FILE, "utf8"));
		const m = data[sessionFile];
		return m === "strict" || m === "ask" || m === "allow" ? m : undefined;
	} catch { return undefined; }
}
async function openSession(targetCwd: string, sessionFile?: string, forceNew = false, replace?: SessionEntry): Promise<string> {
	const resolvedCwd = path.resolve(targetCwd);
	// If the exact same session is already live in the Map, just re-view it —
	// re-creating would abort any in-flight turn and drop queued follow-ups.
	// (Unlike the old single-session model, opening a DIFFERENT session no
	// longer tears the previous one down: it stays in the Map running in the
	// background. That is the whole point of multi-session.)
	if (sessionFile) {
		const key = path.resolve(sessionFile);
		if (!replace && sessions.has(key)) { setViewed(key); return key; }
	} else if (!forceNew) {
		// Open by cwd (no explicit file): resume the live session for this cwd
		// if one exists (switching back to a directory you were just in), else
		// create a fresh session. Without this, re-opening a cwd silently created
		// a brand-new empty session and the user's prior work in that directory
		// was orphaned in the background.
		// forceNew=true (「新会话」按钮) 跳过复用, 强制开新会话 —— 否则在有存活
		// 会话的目录里点「新会话」会跳回旧会话, 无法批量建会话。
		for (const [key, e] of sessions) if (e.cwd === resolvedCwd) { setViewed(key); return key; }
	}
	const rt = await getRuntime();
	if (!fs.statSync(resolvedCwd, { throwIfNoEntry: false })?.isDirectory()) {
		throw new Error(`Not a directory: ${resolvedCwd}`);
	}
	const manager = sessionFile ? SessionManager.open(sessionFile) : SessionManager.create(resolvedCwd);
	const headerCwd = manager.getHeader()?.cwd;
	const effectiveCwd = sessionFile && headerCwd && fs.existsSync(headerCwd) ? headerCwd : resolvedCwd;
	// 注入 mobile-only 的系统提示: 教 AI 用 file: 链接发文件 + 告知 uploads/ 目录。
	// TUI 直接跑 pi CLI 时不经过这里, 所以不受影响(pi 源码一行未动)。
	const resourceLoader = new DefaultResourceLoader({
		cwd: effectiveCwd,
		agentDir: getAgentDir(),
		systemPromptOverride: (base) => (base ? base + "\n\n" : "") + FILE_SEND_INSTRUCTION,
	});
	await resourceLoader.reload();
	const result = await createAgentSession({
		cwd: effectiveCwd,
		agentDir: getAgentDir(),
		modelRuntime: rt,
		sessionManager: manager,
		resourceLoader,
	});
	const key = result.session.sessionFile;
	if (!key) throw new Error("session has no file path");
	const entry: SessionEntry = { session: result.session, sm: manager, cwd: effectiveCwd, unsubscribe: () => {}, lastActive: Date.now(), streaming: false, compacting: false };
	// Session-aware subscription: forward full events ONLY while this session
	// is the viewed one. Background sessions keep their turns running; their
	// events persist to the file and are replayed on re-view (P4).
	entry.unsubscribe = result.session.subscribe(async (event: AgentSessionEvent) => {
		entry.lastActive = Date.now(); // P5: 任何事件都算活动, 推迟回收
		// 交互协作: 每个事件都喂给编排器(后台会话也喂, 它的 onSettled/onUserInput
		// 是 session 操作不是广播)。agent_settled 时计划状态可能已变, 推给手机。
		entry.collab?.onEvent(event);
		if (entry.collab && event.type === "agent_settled") {
			broadcast({ type: "plan-state", sessionFile: key, ...entry.collab.getPlanState() });
		}
		// 计划状态条目一落盘就推: 用户在手机上点「执行计划」时 pi 会先写
		// collaboration-plan-state(active:false) 再开新回合 —— 只等 agent_settled
		// 的话, 整个执行回合期间手机上的计划按钮都会停留在"开启"状态。
		if (entry.collab && event.type === "entry_appended") {
			const appended = event.entry;
			const isPlanEntry = appended?.type === "custom" && appended.customType === "collaboration-plan-state";
			if (isPlanEntry) broadcast({ type: "plan-state", sessionFile: key, ...entry.collab.getPlanState() });
		}
		// P3: running = streaming OR compacting. Event-driven booleans (NOT the stale
		// isStreaming/isCompacting getters — the compaction controller clears AFTER the
		// compaction_end event, so the getter is wrong at that instant). Update the running
		// set + broadcast session_status to ALL connections on any flip, so the session-list
		// lamp lights up for both turns and compactions.
		if (event.type === "agent_settled" && entry.streaming && !event.aborted && completionStreams.size) {
			sendCompletion(key, entry);
		}
		if (event.type === "agent_start") entry.streaming = true;
		else if (event.type === "agent_settled") entry.streaming = false;
		else if (event.type === "compaction_start") entry.compacting = true;
		else if (event.type === "compaction_end") entry.compacting = false;
		if (event.type === "agent_start" || event.type === "agent_settled" ||
		    event.type === "compaction_start" || event.type === "compaction_end") {
			const isRunning = entry.streaming || entry.compacting;
			if (isRunning && !running.has(key)) {
				running.add(key);
				broadcast({ type: "session_status", sessionFile: key, running: true });
			} else if (!isRunning && running.has(key)) {
				running.delete(key);
				broadcast({ type: "session_status", sessionFile: key, running: false });
			}
		}
		if (event.type === "queue_update") {
			const { steering, followUp } = event as { steering: readonly string[]; followUp: readonly string[] };
			entry.queue = { steering: [...steering], followUp: [...followUp] };
			const attached = attachQueueMeta(entry);
			entry.queueItems = { steering: attached.steering, followUp: attached.followUp };
			// 广播的事件也带上结构化条目，客户端不必等下一次快照
			event = { ...event, steeringItems: attached.steering, followUpItems: attached.followUp } as typeof event;
		}
		// 事件全量广播但带 sessionFile 标签; 客户端按自己在哪个会话过滤。
		// (不依赖服务端 viewedKey 簿记 —— 重连/刷新后 viewedKey 未建立会导致冻结)
		broadcast({ type: "event", sessionFile: key, event });
		// context usage changes when a turn ends or after compaction — push fresh state.
		// Must be agent_settled (not agent_end): pi clears its run-active flag only in
		// _emitAgentSettled, so a state() snapshot on agent_end still reports streaming:true
		// and would override the UI's just-cleared idle state.
		if (event.type === "agent_settled") {
			broadcast({ type: "state", sessionFile: key, ...(await stateOf(entry)) });
		} else if (event.type === "compaction_end") {
			// 压缩刚结束(成功或取消)。pi 在 _emit(compaction_end) 里同步回调本 handler,
			// 而清 _compactionAbortController(让 isCompacting 变 false)在 _emit 返回之后才做,
			// 所以此刻 stateOf 的快照仍读到 stale 的 compacting:true —— 它会盖掉客户端
			// compaction_end 事件刚置的 false, 让压缩按钮永久转圈、再点只发 abort 无反应。
			// 强制 compacting:false, 与 pi 的"压缩已结束"语义一致。
			broadcast({ type: "state", sessionFile: key, ...(await stateOf(entry)), compacting: false });
		}
	});
	if (replace && (sessions.get(key) !== replace || replace.session.isStreaming || replace.session.isCompacting)) {
		entry.unsubscribe();
		entry.session.dispose();
		return key;
	}
	if (replace) { replace.unsubscribe(); replace.session.dispose(); }
	sessions.set(key, entry);
	// 挂载交互协作(选择题/计划模式/后台shell/工具权限)。attach 设置 pi 的
	// interactive hooks, 必须在首次 prompt 前完成, 否则 agent 调不到 tool_use。
	// UI 调用经 MobileUIContext 桥到手机, 每条消息带 sessionFile 供前端区分会话。
	try {
		const collab = new MobileCollaboration(getAgentDir(), () => (type, payload) =>
			sendToViewing(key, { ...payload, type, sessionFile: key }),
		);
		await collab.attach(result.session);
		entry.collab = collab;
		// 权限模式以会话文件为准; 仅当会话里没有原生条目时, 迁移一次旧的 json 值。
		if (!collab.modeFromSessionFlag) {
			const savedPerm = loadPermissionMode(key);
			if (savedPerm && savedPerm !== collab.permissionMode) {
				collab.setPermissionMode(savedPerm);
				broadcast({ type: "permission-mode", sessionFile: key, mode: collab.permissionMode });
			}
		}
		broadcast({ type: "plan-state", sessionFile: key, ...(collab.getPlanState()) });
		broadcast({ type: "permission-mode", sessionFile: key, mode: collab.permissionMode });
		collab.pushTasks();
	} catch (e) {
		broadcast({ type: "error", message: "协作功能初始化失败: " + (e instanceof Error ? e.message : String(e)) });
	}
	if (replace) {
		if (viewedKey === key) setViewed(key);
		sendToViewing(key, { type: "state", ...(await stateOf(entry)) });
		return key;
	}
	setViewed(key);
	if (result.modelFallbackMessage) broadcast({ type: "event", event: { type: "custom_message", customType: "mobile", content: result.modelFallbackMessage, display: true, id: "fallback", parentId: null, timestamp: new Date().toISOString() } });
	broadcast({ type: "state", ...(await stateOf(entry)) });
	return key;
}

// 历史的轻量指纹: 条数 + 分支尾条目 id。客户端缓存命中时回传它,
// 服务端比较一致就省略完整 history(省掉每次启动的流量)。tailId 是
// 会话日志尾条目的 UUID, 唯一; count 是历史条目数。两者都一致 → 同一份历史。
function historyVersion(items: unknown[], manager = sm): { count: number; tailId: string | null } {
	const branch = manager?.getBranch();
	const tailId = branch && branch.length ? (branch[branch.length - 1].id ?? null) : null;
	return { count: items.length, tailId };
}

const HISTORY_PAGE_ITEMS = 40;
const HISTORY_PAGE_BYTES = 192 * 1024;
const HISTORY_INLINE_BYTES = 24 * 1024;

// Item IDs are session-log entry IDs, so appending a new turn does not move the cursor.
function historyPage(history: any[], sessionFile: string | undefined, before?: string) {
	const end = before ? history.findIndex(item => item.historyId === before) : history.length;
	if (end < 0) throw new Error("history cursor no longer exists");
	const page: any[] = [];
	let size = 0;
	let start = end;
	while (start > 0 && page.length < HISTORY_PAGE_ITEMS) {
		const item = history[start - 1];
		const bytes = Buffer.byteLength(JSON.stringify(item));
		// 大项: 保留 kind + 关键字段, 前端先渲染折叠卡片, 展开时才拉完整正文。
		const wireItem = bytes > HISTORY_INLINE_BYTES ? {
			kind: "deferred", historyId: item.historyId, timestamp: item.timestamp,
			itemKind: item.kind, toolName: item.toolName, bytes,
			...({
				compaction: { summary: item.summary ?? "", tokensBefore: item.tokensBefore ?? 0 },
				branch: { summary: item.summary ?? "" },
				user: { text: item.text ?? "" },
				assistant: { model: item.model, provider: item.provider, parts: (item.parts || []).slice(0, 2) },
				toolResult: { toolName: item.toolName, text: (item.text || "").slice(0, 200) },
				bash: { command: item.command ?? "", exitCode: item.exitCode },
				system: { tone: item.tone, text: item.text ?? "" },
				custom: { customType: item.customType, text: (item.text || "").slice(0, 200) },
			}[item.kind] || {}),
		} : item;
		const wireBytes = bytes > HISTORY_INLINE_BYTES ? Buffer.byteLength(JSON.stringify(wireItem)) : bytes;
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

function sendHistoryJson(req: http.IncomingMessage, res: http.ServerResponse, value: unknown) {
	const data = Buffer.from(JSON.stringify(value));
	const accepted = String(req.headers["accept-encoding"] || "").split(",")
		.some(encoding => /^\s*gzip\s*(?:;\s*q=(?!0(?:\.0*)?\s*$)[0-9.]+)?\s*$/i.test(encoding));
	if (!accepted || data.length < 1024) {
		res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Accept-Encoding" });
		res.end(data);
		return;
	}
	gzip(data, { level: 3 }, (error, compressed) => {
		if (res.destroyed) return;
		if (error) return sendJson(res, 500, { error: "history compression failed" });
		res.writeHead(200, {
			"Content-Type": "application/json", "Content-Encoding": "gzip",
			"Cache-Control": "no-store", Vary: "Accept-Encoding",
		});
		res.end(compressed);
	});
}

// Re-open idle sessions with invalid selections through the same SDK path as TUI.
// Do not append a model change from a stale SessionManager (the TUI may have written meanwhile).
async function syncModelSelection(key: string | undefined) {
	const rt = await getRuntime();
	const entry = key ? sessions.get(key) : undefined;
	if (key && entry && !entry.session.isStreaming && !entry.session.isCompacting && !entry.streaming && !entry.compacting) {
		const model = entry.session.model;
		const current = model && rt.getModel(model.provider, model.id);
		if (model && (!current || current.name !== model.name)) await openSession(entry.cwd, key, false, entry);
	}
	return rt;
}

async function helloPayload(clientVersion?: { count: number; tailId: string | null; format?: string }, paged = false, key = viewedKey) {
	const ve = key ? sessions.get(key) : undefined;
	const rt = await getRuntime().catch(() => undefined);
	let models: unknown[] = [];
	if (rt) {
		models = await availableModels(rt).catch(() => []);
	}
	const history = ve ? buildHistory(ve.sm) : [];
	const version = { ...historyVersion(history, ve?.sm), ...(paged ? { format: "paged-v1" } : {}) };
	// 客户端回传的指纹与服务端一致 → 它的 IndexedDB 缓存是新鲜的, 不必再
	// 把整份 history 灌过去(那是每次启动/重连的主要流量)。省掉它。
	const fresh = !!clientVersion && clientVersion.count === version.count && clientVersion.tailId === version.tailId
		&& (!paged || clientVersion.format === "paged-v1");
	const page = paged ? historyPage(history, ve?.session.sessionFile) : { history };
	// F3: 若当前查看的会话正在跑, 附带在途 assistant 消息的当前 blocks,
	// 让刷新/重连的客户端重建"进行中"的 turn (thinking/部分文本), 不丢已显示内容。
	let liveTail: unknown;
	if (ve?.session.isStreaming) {
		const msgs = ve.session.messages as any[];
		const last = msgs[msgs.length - 1];
		if (last && last.role === "assistant" && !history.some(item => {
			const prior = item as {kind?:string;messageTimestamp?:number};
			return prior.kind === "assistant" && prior.messageTimestamp === last.timestamp;
		})) {
			const parts = (last.content ?? []).map((b: any, contentIndex: number) =>
				b.type === "thinking" ? { type: "thinking", text: b.thinking, contentIndex } :
				b.type === "text" ? { type: "text", text: b.text, contentIndex } :
				b.type === "toolCall" ? { type: "toolCall", toolCallId:b.id, toolName:b.name, args:b.arguments, contentIndex } : null).filter(Boolean);
			if (parts.length) liveTail = { kind: "assistant", parts, timestamp: last.timestamp, streaming: true };
		}
	}
	const snapshot = ve ? await stateOf(ve) : { open:false, sessionTitle:"新会话", streaming:false, compacting:false, model:null, permissionMode:"ask", contextUsage:null, drift:false };
	const plan = ve?.collab?.getPlanState();
	return { type: "hello", dev: process.env.DEV === "1", state: { ...snapshot, planActive:plan?.active, planMarkdown:plan?.planMarkdown }, ...page,
		history: fresh ? null : page.history, historyVersion: version, models,
		queue: {
			...(ve?.queue ?? { steering: [], followUp: [] }),
			steeringItems: ve?.queueItems?.steering ?? [],
			followUpItems: ve?.queueItems?.followUp ?? [],
		},
		...(liveTail ? { liveTail } : {}) };
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
const MIME: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".webmanifest": "application/manifest+json; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
	".ico": "image/x-icon",
};

function readBody(req: http.IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		let data = "";
		req.setEncoding("utf8");
		req.on("data", (c) => { data += c; if (data.length > 1e6) { reject(new Error("body too large")); req.destroy(); } });
		req.on("end", () => resolve(data));
		req.on("error", reject);
	});
}

function sendJson(res: http.ServerResponse, code: number, obj: unknown) {
	const body = JSON.stringify(obj);
	res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
	res.end(body);
}

function checkAuth(req: http.IncomingMessage, url: URL): boolean {
	if (NO_AUTH) return true;
	const token = url.searchParams.get("token") ?? req.headers.authorization?.replace(/^Bearer\s+/i, "");
	if (!token) return false;
	const a = Buffer.from(token);
	const b = Buffer.from(TOKEN);
	return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function handleBrowse(url: URL, res: http.ServerResponse) {
	let p = url.searchParams.get("path") ?? os.homedir();
	p = p.replace(/^~(?=$|\/)/, os.homedir());
	p = path.resolve(p);
	if (!fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()) return sendJson(res, 400, { error: `Not a directory: ${p}` });
	const entries = await fs.promises.readdir(p, { withFileTypes: true });
	const dirs: string[] = [];
	const files: string[] = [];
	for (const e of entries) {
		if (e.isDirectory()) dirs.push(e.name);
		else if (e.isFile()) files.push(e.name);
	}
	dirs.sort((a, b) => a.localeCompare(b));
	files.sort((a, b) => a.localeCompare(b));
	const parent = path.dirname(p);
	sendJson(res, 200, { path: p, parent: parent === p ? null : parent, dirs, files });
}

// 下载助手发给用户的文件: 只允许当前会话 cwd 内的文件(防 ../ 穿越 + 防读 .env/密钥)。
// token 鉴权由上面的 checkAuth 统一做过。
async function handleFileDownload(url: URL, res: http.ServerResponse): Promise<void> {
	const reqPath = url.searchParams.get("path");
	const key = url.searchParams.get("sessionFile");
	const dir = key ? sessions.get(key)?.cwd : cwd;
	if (!reqPath || !dir) {
		res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("missing path or no session open");
	}
	const abs = path.resolve(dir, reqPath); // 相对路径相对 cwd 解析
	const rel = path.relative(dir, abs);
	if (rel.startsWith("..") || path.isAbsolute(rel)) {
		res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("path escapes working directory");
	}
	const st = fs.statSync(abs, { throwIfNoEntry: false });
	if (!st || !st.isFile()) {
		res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("file not found");
	}
	const canonical = path.relative(fs.realpathSync(dir), fs.realpathSync(abs));
	if (canonical.startsWith("..") || path.isAbsolute(canonical)) {
		res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("path escapes working directory");
	}
	const name = path.basename(abs);
	res.writeHead(200, {
		"Content-Type": MIME[path.extname(abs)] ?? "application/octet-stream",
		"Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
		"Content-Length": st.size,
		"Cache-Control": "no-store",
	});
	fs.createReadStream(abs).pipe(res);
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
	const t0 = Date.now();
	if (process.env.SRVLOG) console.log("[srv]", new Date().toISOString().slice(11, 19), req.socket.remoteAddress ?? "?", req.method, url.pathname);
	try {
		if (req.method === "GET" && url.pathname !== "/pimobile.apk" && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/ws")) {
			// 主题/素材包: /themes/*.js 从 themes/ 目录提供(独立于前端构建产物)。no-cache 便于开发时即时改。
			if (url.pathname.startsWith("/themes/")) {
				const file = url.pathname.replace(/^\/themes\//, "");
				const full = path.join(THEMES_DIR, path.normalize(file));
				if (!full.startsWith(THEMES_DIR) || !fs.existsSync(full)) {
					res.writeHead(404, { "Content-Type": "text/plain" });
					return res.end("not found");
				}
				res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" });
				return res.end(fs.readFileSync(full));
			}
			const file = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
			const full = path.join(WEB_DIR, path.normalize(file));
			if (!full.startsWith(WEB_DIR) || !fs.existsSync(full)) {
				res.writeHead(404, { "Content-Type": "text/plain" });
				return res.end("not found");
			}
			// 代码文件(js/css)一律 no-cache: SW 已提供离线兜底, HTTP 缓存只会
			// 在开发时挡住新代码(实测页面级 HTTP 缓存会把旧 CSS 留到 max-age 到期);
			// 图标/manifest 等静态资源保留 300s 缓存
			const ext = path.extname(full);
			res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream", "Cache-Control": (ext === ".js" || ext === ".css" || ext === ".html") ? "no-cache" : "public, max-age=300" });
			return res.end(fs.readFileSync(full));
		}

		if (!checkAuth(req, url)) return sendJson(res, 401, { error: "unauthorized" });

		if (url.pathname === "/api/theme-pack") {
			if (req.method === "POST") {
				const request = parseThemePackRequest(await readBody(req));
				if (!request) return sendJson(res, 400, { error: "主题制作包请求无效或过大" });
				return sendJson(res, 200, await prepareThemePack(request));
			}
			if (req.method === "GET") {
				const pack = getThemePack(url.searchParams.get("ticket"));
				if (!pack) return sendJson(res, 404, { error: "下载已过期，请重新生成" });
				res.writeHead(200, {
					"Content-Type": "application/zip",
					"Content-Disposition": `attachment; filename="${pack.name}"`,
					"Content-Length": pack.data.length, "Cache-Control": "no-store",
				});
				return res.end(pack.data);
			}
		}

		// Android pins a whole shell per navigation; API and session data are never bundled.
		if (req.method === "GET" && url.pathname === "/api/android-shell") {
			const files: Record<string, string> = {};
			let bytes = 0;
			function add(dir: string, prefix = "") {
				for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
					if (entry.name.startsWith(".")) continue;
					const key = prefix + "/" + entry.name;
					const full = path.join(dir, entry.name);
					if (entry.isDirectory()) add(full, key);
					else if (entry.isFile() && /\.(html|js|css|webmanifest|png|svg|webp|ico|woff2)$/.test(entry.name)) {
						bytes += fs.statSync(full).size;
						if (bytes > 4 * 1024 * 1024) throw new Error("Android shell exceeds size limit");
						files[key] = fs.readFileSync(full).toString("base64");
					}
				}
			}
			add(WEB_DIR);
			add(THEMES_DIR, "/themes");
			return sendJson(res, 200, { files });
		}

		if (req.method === "GET" && url.pathname === "/api/history") {
			const file = url.searchParams.get("sessionFile");
			const entry = file ? sessions.get(path.resolve(file)) : undefined;
			if (!entry) return sendJson(res, 404, { error: "会话已关闭，请重新打开" });
			const history = buildHistory(entry.sm) as any[];
			const itemId = url.searchParams.get("item");
			if (itemId) {
				const item = history.find(item => item.historyId === itemId);
				if (!item) return sendJson(res, 409, { error: "历史分支已变化，请刷新会话" });
				sendHistoryJson(req, res, { item });
				return;
			}
			const before = url.searchParams.get("before");
			if (before && !history.some(item => item.historyId === before)) {
				return sendJson(res, 409, { error: "历史分支已变化，请刷新会话" });
			}
			sendHistoryJson(req, res, historyPage(history, file!, before || undefined));
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/completions") {
			res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
			res.write(JSON.stringify({ connectedAt: Date.now() }) + "\n");
			completionStreams.add(res);
			const heartbeat = setInterval(() => {
				if (res.writableLength > 16_384) res.destroy();
				else res.write("\n");
			}, 10_000).unref();
			res.on("close", () => {
				completionStreams.delete(res);
				clearInterval(heartbeat);
			});
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/state") {
			const key = url.searchParams.get("sessionFile");
			const entry = key ? sessions.get(key) : undefined;
			if (key && !entry) return sendJson(res, 404, { error: "会话已关闭，请重新打开" });
			return sendJson(res, 200, { ...(await stateOf(entry)), token: NO_AUTH ? null : TOKEN });
		}

		// 下载助手发给用户的文件: 限定在当前会话 cwd 内(防 ../ 穿越 + 防读 .env/密钥), token 鉴权上面 checkAuth 已做。
		if (req.method === "GET" && url.pathname === "/api/file") {
			return await handleFileDownload(url, res);
		}

		// 临时: 直接下发 π Mobile APK(token 鉴权上面已做), 供手机浏览器下载安装。用后删。
		if (req.method === "GET" && (url.pathname === "/api/apk" || url.pathname === "/pimobile.apk")) {
			const apk = path.join(ROOT_DIR, "android", "pimobile.apk");
			if (!fs.existsSync(apk)) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("apk not found"); }
			const st = fs.statSync(apk);
			res.writeHead(200, { "Content-Type": "application/vnd.android.package-archive", "Content-Disposition": 'attachment; filename="pimobile.apk"', "Content-Length": st.size, "Cache-Control": "no-store" });
			return fs.createReadStream(apk).pipe(res);
		}

		if (req.method === "GET" && url.pathname === "/api/browse") {
			return await handleBrowse(url, res);
		}

		if (req.method === "GET" && url.pathname === "/api/portproxy") {
			return sendJson(res, 200, await handlePortproxy());
		}

/**
 * Windows netsh portproxy table, read via WSL interop (read-only queries
 * need no admin). Powers the 端口转发 panel: which ports are being
 * forwarded into WSL, and whether any rule still points at a stale WSL IP.
 */
interface PpRule {
	listenAddress: string; listenPort: number;
	connectAddress: string; connectPort: number;
	status: "ok" | "stale" | "windows" | "external";
}
function netshExe(...args: string[]): Promise<string> {
	return new Promise((resolve) => {
		execFile("netsh.exe", args, { timeout: 8000, encoding: "latin1" }, (err, stdout) => {
			resolve(err && !stdout ? "" : stdout ?? "");
		});
	});
}
function currentWslIp(): string | null {
	for (const ifaces of Object.values(os.networkInterfaces())) {
		for (const i of ifaces ?? []) {
			if (i.family === "IPv4" && !i.internal) return i.address;
		}
	}
	return null;
}
function isIpLike(s: string): boolean {
	return /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || s.includes(":");
}
function ruleStatus(connectAddress: string, wslIp: string | null): PpRule["status"] {
	if (connectAddress === "127.0.0.1" || connectAddress === "::1") return "windows";
	// WSL NAT addresses always live in 172.16.0.0/12; anything else in that
	// range than the current one is a stale rule (WSL was restarted).
	if (/^172\.(1[6-9]|2\d|3[01])\./.test(connectAddress)) return connectAddress === wslIp ? "ok" : "stale";
	return "external";
}
async function handlePortproxy(): Promise<{ wslIp: string | null; rules: PpRule[]; firewallRule: boolean; firewallLan: boolean }> {
	const wslIp = currentWslIp();
	const out = await netshExe("interface", "portproxy", "show", "all");
	const rules: PpRule[] = [];
	for (const line of out.split(/\r?\n/)) {
		const t = line.trim().split(/\s+/);
		if (t.length < 4) continue;
		const [la, lp, ca, cp] = t;
		if (!/^\d+$/.test(lp) || !/^\d+$/.test(cp)) continue; // skips headers/dashes
		if (!isIpLike(la) || !isIpLike(ca)) continue;
		rules.push({ listenAddress: la, listenPort: +lp, connectAddress: ca, connectPort: +cp, status: ruleStatus(ca, wslIp) });
	}
	const fwLan = await netshExe("advfirewall", "firewall", "show", "rule", "name=pi-mobile-4780-lan");
	const fwOld = await netshExe("advfirewall", "firewall", "show", "rule", "name=pi-mobile-4780");
	return { wslIp, rules, firewallRule: fwOld.includes("pi-mobile-4780"), firewallLan: fwLan.includes("pi-mobile-4780-lan") };
}

/**
 * Whether the last turn of a session file ended cleanly.
 * Reads only the tail of the file (last 64KB), so huge sessions stay cheap.
 * "Clean" = the last message entry is an assistant message with
 * stopReason "stop" (the model finished the turn on its own). Anything else
 * means the turn never finished: aborted (manual stop / kill — pi writes
 * the partial assistant message with stopReason "aborted"), length (cut by
 * the token cap), toolUse (crashed after the tool call, before its result),
 * error, or a missing stopReason (killed mid-write). A trailing
 * user/toolResult entry is cut off before the model's next message.
 */
function sessionCompleted(file: string): boolean {
	try {
		const stat = fs.statSync(file);
		if (stat.size === 0) return true;
		const fd = fs.openSync(file, "r");
		const chunk = Math.min(stat.size, 65536);
		const buf = Buffer.alloc(chunk);
		fs.readSync(fd, buf, 0, chunk, stat.size - chunk);
		fs.closeSync(fd);
		const lines = buf.toString("utf8").split("\n").filter((l) => l.trim());
		for (let i = lines.length - 1; i >= 0; i--) {
			let e: any;
			try { e = JSON.parse(lines[i]); } catch { continue; }
			if (e.type !== "message" || !e.message) continue;
			const m = e.message;
			if (m.role === "assistant") {
				// only a normally-finished turn counts as completed. aborted
				// (manual stop / crash), length (token cap), toolCalls (crash
				// after the tool call, before its result) and missing stopReason
				// (killed mid-write) all mean the last turn never finished.
				return m.stopReason === "stop";
			}
			// bashExecution/custom records are only written after they finished —
			// a session ending on one has no pending model work (bang commands
			// run synchronously after the turn completed)
			if (m.role === "bashExecution" || m.role === "custom") return true;
			return false; // user / toolResult: cut off before the model's next message
		}
		return true; // header only, nothing said yet
	} catch {
		return true; // unreadable file: don't flag
	}
}

function withStatus(list: any[]) {
	return list.map((s) => {
		const key = path.resolve(s.path);
		const e = sessions.get(key);
		return {
			...s,
			open: !!e,
			// live and mid-turn right now (drives the running lamp, P3).
			// Uses the running set — the same source the session_status broadcast uses —
			// so the list and the real-time lamp always agree.
			running: running.has(key),
			// the open session is mid-stream by definition — never flag it
			interrupted: !e && !sessionCompleted(s.path),
		};
	});
}

		if (req.method === "GET" && url.pathname === "/api/sessions") {
			const cwd = url.searchParams.get("cwd");
			if (!cwd) return sendJson(res, 400, { error: "cwd required" });
			const sessions = await SessionManager.list(path.resolve(cwd));
			return sendJson(res, 200, { sessions: withStatus(sessions) });
		}

		if (req.method === "GET" && url.pathname === "/api/sessions-all") {
			// limit 只截返回条数，不减少磁盘扫描；侧栏「最近会话」只要最近几条，
			// 不带 limit 时仍然是全量（老客户端行为不变）。
			const raw = Number(url.searchParams.get("limit"));
			const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 500) : 0;
			const all = await SessionManager.listAll();
			if (!limit || all.length <= limit) return sendJson(res, 200, { sessions: withStatus(all) });
			const recent = [...all].sort((a, b) => Date.parse(b.modified) - Date.parse(a.modified)).slice(0, limit);
			return sendJson(res, 200, { sessions: withStatus(recent) });
		}

		if (req.method === "POST" && url.pathname === "/api/open") {
			const body = JSON.parse((await readBody(req)) || "{}");
			if (!body.cwd) return sendJson(res, 400, { error: "cwd required" });
			const key = await withExclusive(() => openSession(body.cwd, body.sessionFile));
			return sendJson(res, 200, { ok: true, ...(await stateOf(sessions.get(key))) });
		}

		if (req.method === "POST" && url.pathname === "/api/close") {
			await withExclusive(teardown);
			return sendJson(res, 200, { ok: true });
		}

		if (req.method === "GET" && url.pathname === "/api/models") {
			const rt = await getRuntime();
			const models = (await rt.getAvailable()).map((m) => ({ provider: m.provider, id: m.id, name: m.name, reasoning: m.reasoning }));
			return sendJson(res, 200, { models });
		}

		sendJson(res, 404, { error: "not found" });
	} catch (e) {
		if (process.env.SRVLOG) console.log("[srv] ERR", url.pathname, e instanceof Error ? e.message : e);
		sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
	}
	if (process.env.SRVLOG) res.on("finish", () => console.log("[srv] done", url.pathname, Date.now() - t0, "ms"));
});

// ---------------------------------------------------------------------------
// Bang (!command / !!command) — mirrors the TUI's handleBashCommand:
// user_bash extension event, then session.executeBash() which records the
// bashExecution entry in the session log (identical to TUI behavior).
// ---------------------------------------------------------------------------
async function runBang(s: NonNullable<typeof session>, command: string, isExcluded: boolean): Promise<void> {
	const sessionFile = s.sessionFile;
	broadcast({ type: "bash_start", sessionFile, command, excluded: isExcluded });

	const eventResult = await s.extensionRunner.emitUserBash({
		type: "user_bash",
		command,
		extcludeFromContext: isExcluded,
		cwd,
	});

	if (eventResult?.result) {
		// extension handled it — record in session exactly like the TUI
		s.recordBashResult(command, eventResult.result, { excludeFromContext: isExcluded });
		broadcast({ type: "bash_result", sessionFile, output: eventResult.result.output, exitCode: eventResult.result.exitCode, cancelled: eventResult.result.cancelled, truncated: !!eventResult.result.truncated });
		return;
	}

	const result = await s.executeBash(
		command,
		(chunk) => broadcast({ type: "bash_chunk", sessionFile, chunk }),
		{ excludeFromContext: isExcluded, operations: eventResult?.operations },
	);
	broadcast({ type: "bash_result", sessionFile, output: result.output, exitCode: result.exitCode, cancelled: result.cancelled, truncated: result.truncated });
}

// ---------------------------------------------------------------------------
// WebSocket
// ---------------------------------------------------------------------------
const wss = new WebSocketServer({ server, path: "/ws", perMessageDeflate: {
	threshold: 1024, serverNoContextTakeover: true, clientNoContextTakeover: true,
	concurrencyLimit: 4, zlibDeflateOptions: { level: 3 },
} });
wss.on("connection", (ws, req) => {
	try {
		const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
		const authed = checkAuth(req, url);
		if (process.env.SRVLOG) console.log("[srv] WS", new Date().toISOString().slice(11, 19), req.socket.remoteAddress ?? "?", authed ? "auth ok" : "4401 REJECTED");
		if (!authed) { ws.close(4401, "unauthorized"); return; }
		const pagedHistory = url.searchParams.get("history") === "paged";
		clients.add(ws);
		ws.on("close", () => { stopTermStreams(ws); clients.delete(ws); });
		ws.on("error", () => { stopTermStreams(ws); clients.delete(ws); });
		// keepalive liveness flag (reaped by the ping interval below)
		(ws as any).lastPongAt = Date.now();
		// Native clients may be receiving a large history frame over a slow mobile link.
		(ws as any).pongTimeoutMs = req.headers["x-pi-mobile-transport"] === "android-service" ? 300000 : 60000;
		ws.on("pong", () => { (ws as any).lastPongAt = Date.now(); });
	ws.on("message", async (raw) => {
		let msg: any;
		try { msg = JSON.parse(String(raw)); } catch { return; }
		if (!msg || typeof msg !== "object") return;
		const requestId = typeof msg.requestId === "string" && msg.requestId.length <= 120 ? msg.requestId : undefined;
		// P2: 入站消息先把全局别名重指到该连接查看的会话, 后续 handler 读别名即正确。
		const vk = (ws as any).viewedKey as string | undefined;
		if (vk && vk !== viewedKey && sessions.has(vk)) setViewed(vk);
		try {
			switch (msg.type) {
				case "hello": {
					// Serialize with open/teardown: an async helloPayload captured
					// across a concurrent close would deliver a stale open=true
					// hello that yanks the client back into the chat screen.
					// msg.historyVersion: 客户端缓存指纹, 命中则省略完整 history。
					const payload = await withExclusive(() => helloPayload(msg.historyVersion, pagedHistory, vk));
					if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
					break;
				}
				case "refresh": {
					// Re-read the session file from disk: SessionManager keeps its
				// entries in memory after open, so external writes (TUI on the same
			// machine, compaction rewrites, manual edits) are invisible until the
			// file is re-opened. Same semantics as the TUI's footer refresh icon.
					const file = session?.sessionFile;
					const dir = cwd;
					if (!session || !file || !dir) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					if (session.isStreaming) { ws.send(JSON.stringify({ type: "error", message: "会话进行中,先停止再刷新" })); break; }
					try {
						const payload = await withExclusive(async () => { setViewed(file); await teardown(); await openSession(dir, file); (ws as any).viewedKey = file; return helloPayload(undefined, pagedHistory, file); });
						if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", requestId, message: "刷新失败:" + (e instanceof Error ? e.message : String(e)) }));
					}
					break;
				}
				case "prompt": {
					if (!session) return ws.send(JSON.stringify({ type: "error", message: "No session open" }));
					const text = String(msg.text ?? "");
					const rawFiles: unknown[] = Array.isArray(msg.files) ? (msg.files as unknown[]) : [];
					if (!text.trim() && rawFiles.length === 0) break;
					const trimmed = text.trimStart();
					const bangMode = msg.bang === 2 ? 2 : msg.bang === 1 ? 1 : 0;
					if (bangMode || trimmed.startsWith("!")) {
						// bang mode — same path as the TUI: session.executeBash() so the
						// bashExecution entry lands in the session log exactly like the TUI.
						const isExcluded = bangMode === 2 ? true : trimmed.startsWith("!!");
						const command = bangMode ? text.trim() : (isExcluded ? trimmed.slice(2) : trimmed.slice(1)).trim();
						if (!command) break;
						try {
							await runBang(session, command, isExcluded);
						} catch (e) {
							broadcast({ type: "error", sessionFile: vk ?? viewedKey, message: e instanceof Error ? e.message : String(e) });
						}
						break;
					}
					// ---- /reload: 原地重载当前会话的扩展与设置 (pi AgentSession.reload, 与 TUI 同语义) ----
					// 扩展默认在会话创建时加载; 没有这条命令时, 新增/修改的扩展只能拆会话重建才能生效。
					// 不走 session.prompt(): 不进模型、不产生用户消息。流式/压缩中 pi 会抛错, 这里先守卫。
					if (text.trim() === "/reload") {
						if (session.isStreaming) { ws.send(JSON.stringify({ type: "error", message: "会话进行中,先停止再重载" })); break; }
						if (session.isCompacting) { ws.send(JSON.stringify({ type: "error", message: "压缩进行中,先等压缩完成再重载" })); break; }
						try {
							await withExclusive(async () => { await session.reload(); });
							broadcast({ type: "reload_done" });
						} catch (e) {
							broadcast({ type: "error", message: "重载失败: " + (e instanceof Error ? e.message : String(e)) });
						}
						break;
					}
					// ---- 文件上传: 落盘 <cwd>/uploads/, 图片另建 ImageContent 喂视觉模型, 非图片附注让 AI 用 read 读 ----
					let uploadNotes = "";
					const images: ImageContent[] = [];
					const queueFiles: QueueFilePayload[] = [];
					if (rawFiles.length > 0 && cwd) {
						const upDir = path.join(cwd, "uploads");
						try { fs.mkdirSync(upDir, { recursive: true }); } catch {}
						for (const f of rawFiles as Array<Record<string, unknown>>) {
							const name = path.basename(String(f.name ?? "")); // basename 去目录, 防穿越
							const data = String(f.data ?? "");
							if (!name || !data) continue;
							try {
								fs.writeFileSync(path.join(upDir, name), Buffer.from(data, "base64"));
							} catch (e) {
								broadcast({ type: "error", message: "上传保存失败: " + name + " (" + (e instanceof Error ? e.message : String(e)) + ")" });
								continue;
							}
							queueFiles.push({
								name,
								mime: String(f.mime ?? "application/octet-stream"),
								isImage: f.isImage === true,
								path: path.join("uploads", name),
								size: Buffer.byteLength(data, "base64"),
							});
							if (f.isImage === true) {
								images.push({ type: "image", data, mimeType: String(f.mime ?? "image/png") });
							} else {
								uploadNotes += `\n📎 用户上传了文件 ${path.join("uploads", name)},请读取处理。`;
							}
						}
					}
					// 附注只喂给 AI(会话日志); 广播仍发原始 text, 客户端渲染用户真正输入的内容。
					const finalText = text.trim()
						? text + uploadNotes
						: (uploadNotes.trim() || (images.length > 0 ? "（用户上传了图片，请查看）" : ""));
					if (!finalText.trim()) break;
					const streaming = session.isStreaming;
					const behavior = streaming ? (msg.queue === "followUp" ? "followUp" : "steer") : undefined;
					if (behavior) {
						// 排队时记下附件：queue_update 只带正文，靠这里按正文配回去
						const owner = session.sessionFile ? sessions.get(session.sessionFile) : undefined;
						if (owner) owner.queueMeta = [...(owner.queueMeta ?? []), { text: text.trim(), files: queueFiles }];
					}
					broadcast({ type: "user_prompt", text, queued: behavior });
					try {
						await session.prompt(finalText, { ...(behavior ? { streamingBehavior: behavior } : {}), ...(images.length > 0 ? { images } : {}) });
					} catch (e) {
						broadcast({ type: "error", message: e instanceof Error ? e.message : String(e) });
					}
					break;
				}
				case "abort": {
					if (session?.isStreaming) await session.abort();
					// 停止按钮兼作压缩取消: 没有进行中的压缩时是空操作
					session?.abortCompaction();
					break;
				}
				case "bash_abort": {
					session?.abortBash();
					break;
				}
				case "compact": {
					if (!session) { ws.send(JSON.stringify({ type: "error", message: "没有打开的会话" })); break; }
					if (session.isCompacting) { ws.send(JSON.stringify({ type: "error", message: "压缩已在进行中" })); break; }
					// pi 语义: compact() 会先中止进行中的回合再压缩;
					// compaction_start/end 事件由 subscribe 广播, 前端据此显示反馈
					void (async () => {
						try { await session.compact(); }
						catch (e) { broadcast({ type: "error", message: "压缩失败: " + (e instanceof Error ? e.message : String(e)) }); }
					})();
					break;
				}
				case "model-catalog": {
					const key = vk;
					const models = await withExclusive(async () => availableModels(await syncModelSelection(key)));
					if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "models", models }));
					break;
				}
				case "model": {
					if (!session || !msg.provider || !msg.id) break;
					const key = viewedKey;
					await withExclusive(async () => {
						const rt = await syncModelSelection(key);
						const entry = key ? sessions.get(key) : undefined;
						if (!entry) return;
						const model = rt.getModel(msg.provider, msg.id);
						if (!model) {
							ws.send(JSON.stringify({ type: "models", models: await availableModels(rt) }));
							return ws.send(JSON.stringify({ type: "error", message: `Model not found: ${msg.provider}/${msg.id}` }));
						}
						await entry.session.setModel(model);
						sendToViewing(key, { type: "state", ...(await stateOf(entry)) });
					});
					break;
				}
				case "rename": {
					if (!session) break;
					const name = String(msg.name ?? "").replace(/[\r\n]+/g, " ").trim();
					// TUI 语义: 空名 = 取消, 不用空串清名
					if (!name) break;
					session.setSessionName(name); // 内部发 session_info_changed 事件
					broadcast({ type: "state", ...(await state()) }); // 重算 sessionTitle
					break;
				}
				case "thinking": {
					if (!session) break;
					session.setThinkingLevel(msg.level);
					broadcast({ type: "state", ...(await state()) });
					break;
				}
				case "new-session": {
					const target = typeof msg.cwd === "string" && msg.cwd ? msg.cwd : cwd;
					if (!target) { ws.send(JSON.stringify({ type:"error", requestId, message:"cwd required" })); break; }
					const payload = await withExclusive(async () => {
						const key = await openSession(target, undefined, true);
						(ws as any).viewedKey = key;
						return requestId ? helloPayload(undefined, pagedHistory, key) : undefined;
					});
					if (payload && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
					break;
				}
				case "close": {
					const key = vk ?? viewedKey;
					await withExclusive(async () => { if (key && sessions.has(key)) { setViewed(key); await teardown(); } });
					if (requestId && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type:"closed", sessionFile:key, requestId }));
					break;
				}
				case "open": {
					if (!msg.cwd) return ws.send(JSON.stringify({ type: "error", message: "cwd required" }));
					const payload = await withExclusive(async () => { const key = await openSession(msg.cwd, msg.sessionFile); (ws as any).viewedKey = key; return helloPayload(undefined, pagedHistory, key); });
					if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
					break;
				}
				// ---- 交互协作: 手机回答 MobileUIContext 弹出的对话框(选择题/确认/输入/编辑)。 ----
				// 对话框属于某个 session 的协作器, 可能在后台; 按 id 遍历所有会话解析。
				case "ui-select-answer":
				case "ui-confirm-answer":
				case "ui-input-answer":
				case "ui-editor-answer": {
					let resolved = false;
					for (const [key,e] of sessions) {
						if (typeof msg.sessionFile === "string" && key !== msg.sessionFile) continue;
						if (e.collab?.ui.answer(String(msg.id), msg.value)) { resolved = true; break; }
					}
					if (!resolved) ws.send(JSON.stringify({ type: "error", message: "对话框不存在或已超时" }));
					break;
				}
				case "ui-question-answer": {
					// 新问答接口: 回传 QuestionAnswer(带 status/deferred/draft)。
					let resolved = false;
					for (const [key,e] of sessions) {
						if (typeof msg.sessionFile === "string" && key !== msg.sessionFile) continue;
						if (e.collab?.ui.answer(String(msg.id), msg.answer)) { resolved = true; break; }
					}
					if (!resolved) ws.send(JSON.stringify({ type: "error", message: "对话框不存在或已超时" }));
					break;
				}
				// ---- 持久终端管理(terminal.*) ----
				case "terminal-close":
				case "shell-stop": { // shell-stop 是旧名别名
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = await collab.closeTerminal(String(msg.id ?? ""));
					ws.send(JSON.stringify({ type: "terminal-result", ...r }));
					break;
				}
				case "terminal-interrupt": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = collab.interruptTerminal(String(msg.id ?? ""));
					ws.send(JSON.stringify({ type: "terminal-result", ...r }));
					break;
				}
				// ---- 后台终端实时流(弹层用) ----
				// 订阅后服务端定时轮询 preview(), 只把"新增的后半段"推进去, 不占模型自己的
				// read 游标; 取消订阅或断开连接即停。
				case "terminal-subscribe": {
					const id = String(msg.id ?? "");
					if (!id) break;
					if (!wsTermStreams.has(ws)) wsTermStreams.set(ws, new Map());
					const subs = wsTermStreams.get(ws)!;
					if (subs.has(id)) break;
					const sessionFile = vk ?? viewedKey;
					const collab = sessionFile ? sessions.get(sessionFile)?.collab : undefined;
					const sub = { previous: "", timer: null as ReturnType<typeof setInterval> | null };
					const tick = () => {
						if (!collab) return;
						const r = collab.previewTerminal(id);
						if (!r.ok || r.text === undefined) return;
						const text = r.text;
						if (text === sub.previous) return;
						const reset = !text.startsWith(sub.previous);
						const chunk = reset ? text : text.slice(sub.previous.length);
						sub.previous = text;
						ws.send(JSON.stringify({
							type: "terminal-data",
							sessionFile,
							id, text: chunk, reset,
							state: r.state, commandState: r.commandState, exitCode: r.exitCode, command: r.command,
						}));
					};
					subs.set(id, sub);
					const first = collab?.previewTerminal(id);
					if (first?.ok && first.text !== undefined) {
						sub.previous = first.text;
						ws.send(JSON.stringify({
							type: "terminal-data", sessionFile, id,
							text: first.text, reset: true,
							state: first.state, commandState: first.commandState, exitCode: first.exitCode, command: first.command,
						}));
					}
					sub.timer = setInterval(tick, 200);
					break;
				}
				case "terminal-unsubscribe": {
					const subs = wsTermStreams.get(ws);
					const sub = subs?.get(String(msg.id ?? ""));
					if (sub?.timer) clearInterval(sub.timer);
					subs?.delete(String(msg.id ?? ""));
					break;
				}
				case "terminal-input": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = collab.writeTerminal(String(msg.id ?? ""), String(msg.data ?? ""));
					if (!r.ok) ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
					break;
				}
				case "terminal-signal": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					if (String(msg.signal ?? "SIGINT").toUpperCase() === "SIGINT") {
						const r = collab.interruptTerminal(String(msg.id ?? ""));
						if (!r.ok) ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
					}
					break;
				}
				case "terminal-view":
				case "shell-view": { // shell-view 是旧名别名
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = collab.getTerminalOutput(String(msg.id ?? ""));
					if (r.ok) broadcast({ type: "terminal-output", sessionFile: viewedKey, ...r });
					else ws.send(JSON.stringify({ type: "error", message: r.error ?? "Unknown terminal" }));
					break;
				}
				case "terminals":
				case "shell-tasks": { // shell-tasks 是旧名别名
					viewedCollab()?.pushTasks();
					break;
				}
				case "terminal-start":
				case "shell-start": { // shell-start 是旧名别名
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = collab.startTask(
						String(msg.name ?? ""),
						String(msg.description ?? ""),
						String(msg.command ?? ""),
					);
					ws.send(JSON.stringify({ type: "terminal-start-result", ...r }));
					if (r.ok) collab.pushTasks();
					break;
				}
				// ---- 计划模式 ----
				case "plan-mode": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					try {
						await collab.togglePlanMode();
						broadcast({ type: "plan-state", sessionFile: viewedKey, ...collab.getPlanState() });
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
					}
					break;
				}
				case "plan-review": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					try { await collab.reviewPlan(); }
					catch (e) { ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) })); }
					break;
				}
				// ---- 快捷键绑定（存 shortcuts.json）----
				case "shortcuts-get": {
					ws.send(JSON.stringify({ type: "shortcuts", bindings: shortcuts.current, requestId }));
					break;
				}
				case "shortcuts-set": {
					try {
						broadcast({ type: "shortcuts", bindings: shortcuts.save(msg.bindings) });
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
					}
					break;
				}
				// ---- 目录别名（存 directories.json）----
				case "aliases-get": {
					ws.send(JSON.stringify({ type: "aliases", aliases: aliases.current, requestId }));
					break;
				}
				case "aliases-set": {
					try {
						broadcast({ type: "aliases", aliases: aliases.set(msg.cwd, msg.alias) });
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
					}
					break;
				}
				// ---- 工具权限模式 ----
				case "permission-mode": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					try {
						collab.setPermissionMode(msg.mode as "strict" | "ask" | "allow"); // 原生写入会话文件
						broadcast({ type: "permission-mode", sessionFile: viewedKey, mode: collab.permissionMode });
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
					}
					break;
				}
				default:
					ws.send(JSON.stringify({ type: "error", message: `Unknown message type: ${msg.type}` }));
			}
		} catch (e) {
			ws.send(JSON.stringify({ type: "error", requestId, message: e instanceof Error ? e.message : String(e) }));
		}
	});
		const payload = withExclusive(() => helloPayload(undefined, pagedHistory)).catch((e) => ({ type: "error", message: e.message }));
		payload.then((p) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(p)); });
	} catch (e) {
		console.error("WS connection error:", e);
		try { ws.close(1011); } catch {}
	}
});
// P5: 后台会话回收。streaming 中的会话永不回收; 查看中的会话永不回收;
// 闲置(无活动)超 5 分钟且非查看的会话才回收(历史已在文件里, LLM 会话重开可还原)。
// 纯 bash 会话不落盘, 回收后其 bash 历史丢失 —— 可接受(bash 是临时的)。
const REAP_IDLE_MS = Number(process.env.PI_MOBILE_REAP_IDLE_MS || 5 * 60 * 1000);
const REAP_INTERVAL_MS = Number(process.env.PI_MOBILE_REAP_INTERVAL_MS || 30 * 1000);
setInterval(() => {
	const now = Date.now();
	for (const [key, e] of [...sessions]) {
		if (key === viewedKey) continue;          // 全局查看中的不回收
		if ([...clients].some((c) => (c as any).viewedKey === key)) continue; // 被任一连接查看的不回收
		if (running.has(key)) continue;            // 正在跑的不回收
		if (e.session.isStreaming) continue;       // 双保险: pi 自己的 streaming 标志
		if (now - e.lastActive < REAP_IDLE_MS) continue; // 还不够闲
		try { e.unsubscribe(); } catch {}
		try { e.session.dispose(); } catch {}
		sessions.delete(key);
		running.delete(key);
		console.error("[reap] 回收闲置后台会话:", key.split("/").pop());
	}
}, REAP_INTERVAL_MS).unref();
// Ping/pong keepalive: idle TCP connections on relayed/NAT paths (phone screen
// sleep, ZeroTier relay, carrier NAT) are dropped silently. Without a heartbeat
// the server would keep broadcasting to dead sockets and the client would only
// notice on its next write. Native clients have a longer timeout to allow
// large history frames to finish transferring before their pong can arrive.
setInterval(() => {
	for (const c of wss.clients) {
		if (Date.now() - (c as any).lastPongAt > (c as any).pongTimeoutMs) {
			clients.delete(c);
			try { c.terminate(); } catch {}
			continue;
		}
		try { c.ping(); } catch {}
	}
}, 30000).unref();
process.on("uncaughtException", (e) => console.error("uncaught:", e));
process.on("unhandledRejection", (e) => console.error("unhandled rejection:", e));

server.listen(PORT, HOST, () => {
	const ifaces = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal);
	const line = (s: string) => console.log(s);
	line("┌────────────────────────────────────────────────────────");
	line("│  pi mobile server");
	line("└────────────────────────────────────────────────────────");
	line(`  local:    http://127.0.0.1:${PORT}/`);
	for (const i of ifaces) line(`  lan:      http://${i.address}:${PORT}/`);
	if (!NO_AUTH) line(`  token:    ${TOKEN}   (saved in ~/.pi-mobile/token)`);
	line("");
	line("  Phone (on the same network / via Windows host):");
	line(`    open http://<windows-host-ip>:${PORT}/?token=${TOKEN}`);
	line("  WSL2 note: Windows 11 forwards WSL2 localhost ports to the");
	line("  Windows host, so the phone can use the host's LAN IP.");
	if (process.env.DEV === "1") {
		line("  dev:      live-reload ON (fs.watch on frontend/dist, __dev_reload broadcast)");
		// 构建是"写 dist.next 再 rename 顶替"，目录被换掉后旧 watcher 失效，所以要重新挂。
		const arm = () => {
			const watcher = fs.watch(WEB_DIR, (event, filename) => {
				if (!filename) return;
				console.log("[dev]", event, filename);
				broadcast({ type: "__dev_reload", file: String(filename) });
			});
			watcher.on("error", () => {});
			return watcher;
		};
		let watcher = arm();
		// rename 会在父目录连续触发多次（dist→dist.prev、dist.next→dist），合并成一次重挂。
		// 重挂之后主动广播一次：旧 watcher 在目录被替换的那一刻就不再收到事件，
		// 光靠它可能漏掉这次构建，浏览器要等下次改动才刷新。
		let rearm: ReturnType<typeof setTimeout> | undefined;
		fs.watch(path.dirname(WEB_DIR), (event, filename) => {
			if (filename !== "dist") return;
			clearTimeout(rearm);
			rearm = setTimeout(() => {
				try { watcher.close(); } catch {}
				watcher = arm();
				broadcast({ type: "__dev_reload", file: "dist" });
			}, 200);
		});
	}
});
