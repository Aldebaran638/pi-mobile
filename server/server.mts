// pi mobile server — bridges a phone PWA to the local pi coding agent.
// Compose platform services with the installed Agent SDK.
import http from "node:http";
import { appResponse } from "./apps.mts";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { gzip } from "node:zlib";
import { execFile } from "node:child_process";
import { WebSocketServer, WebSocket } from "ws";
import {
	createAgentSession,
	createAgentSessionServices,
	ModelRuntime,
	SessionManager,
	getAgentDir,
	DefaultResourceLoader,
	type AgentSession,
	type AgentSessionEvent,
} from "./agent/pi.mts";
import type { UserMessage } from "./agent/pi.mts";
import type { ThinkingLevel } from "./agent/pi.mts";
import { MobileCollaboration } from "./agent/collaboration.mts";
import { UsageRecorder } from "./usage/ai-usage.mts";
import { DELIVERY_ENTRY, messageText, recordDeliveries } from "./delivery/delivery-index.mts";
import { DeliveryStore } from "./delivery/delivery-store.mts";
import { interrupted } from "./terminal/terminal-link.mts";
import { endpoint, owners, type Owner } from "./terminal/terminal-protocol.mts";
import { Handoff } from "./sessions/handoff.mts";
import { exportMarkdown } from "./tasks/task-export.mts";
import { GenerationJournal, type Generation } from "./sessions/generation-journal.mts";
import { MessageQueue } from "./sessions/message-queue.mts";
import { storeQueueUploads } from "./sessions/queue-uploads.mts";
import { stopBlocksResume } from "./sessions/queue-resume.mts";
import { listRecentSessionInfos } from "./sessions/recent-sessions.mts";
import { readIdeas, saveIdeas, sessionCwd } from "./ideas/ideas-store.mts";
import { SessionRegistry } from "./sessions/session-registry.mts";
import { promptText, promptTexts, summarizationPrompts } from "./prompts/prompt-runtime.mts";
import { configureModelNetwork } from "./network/model-network.mts";
import { getThemePack, parseThemePackRequest, prepareThemePack } from "./platform/theme-pack.mts";
import { selectWebDirectory } from "./platform/web-directory.mts";
import { ShortcutStore } from "./platform/shortcuts.mts";
import { AliasStore } from "./platform/directory-aliases.mts";
import { CONTAINER_TITLE, ContainerChat, containerFileSize, containerHistory, containerNameOf, containerPath, readContainerFile } from "./containers/container-chat.mts";
import { ContainerTerminal } from "./containers/container-terminal.mts";
import { bindSkillFilter, disabledSkills } from "./skills/skill-session.mts";
import { historyPage } from "./sessions/history-page.mts";
import {startCodex} from "./usage/codex.mts";
import { startOpenCodeAutoRefresh } from "./usage/opencode-auto.mts";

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
// Release code and static assets may roll back; user settings and the project document must not.
const WORKSPACE = process.env.PI_MOBILE_WORKSPACE || ROOT_DIR;
const WEB_DIR = selectWebDirectory(ROOT_DIR, process.env.PI_MOBILE_WEB, process.env.PI_MOBILE_RELEASE_WEB);
const THEMES_DIR = path.join(ROOT_DIR, "themes"); // 主题/素材包目录(独立于前端构建产物, 需单独路由)
// 快捷键绑定存项目目录下的 shortcuts.json，手改也能生效（重启后读回）。
const shortcuts = new ShortcutStore(path.join(WORKSPACE, "shortcuts.json"));
// 目录别名存项目根目录的 directories.json，侧栏「活跃目录」用别名显示。
const aliases = new AliasStore(path.join(WORKSPACE, "directories.json"));
const TOKEN_DIR = path.join(os.homedir(), ".pi-mobile");
const deliveries = new DeliveryStore(path.join(process.env.HOME ?? os.homedir(), ".pi-mobile", "deliveries"));
const usage = new UsageRecorder(path.join(TOKEN_DIR, "usage"));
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
const handoff = new Handoff();
// Which sessions were open and at what stage; a restart can rebuild them without the phone asking.
const registry = new SessionRegistry(TOKEN_DIR, WORKSPACE, PORT);
const generations = new GenerationJournal(TOKEN_DIR, WORKSPACE, PORT, getAgentDir(), session => {
	sendToViewing(session.sessionFile, { type: "error", sessionFile: session.sessionFile, message: "生成进度保存失败，意外退出后可能无法自动接续。" });
});

// 只注入 mobile 会话的系统提示(TUI 走自己的 DefaultResourceLoader,不受影响)。
// 教 AI 用 `file:` 链接把文件发给用户下载;并告知用户上传文件落在 uploads/ 子目录。
const FILE_SEND_INSTRUCTION = [
	"【运行环境】你运行在 Pi Mobile 后端中。禁止用 shell、kill 或服务管理命令重启宿主。仅在用户允许时单独调用 mobile.restart；工具不可用则不要重启。",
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

interface SessionEntry {
	session: AgentSession;
	sm: SessionManager;
	cwd: string;
	unsubscribe: () => void;
	// P5: 最后活动时间。回收器靠它判定"闲置多久"; 任何事件都会刷新它。
	lastActive: number;
	// P3: 事件驱动的"运行中"标志(非 stale getter)。running = streaming || compacting,
	// 驱动会话列表蓝点——turn 和压缩都算"运行中"。
	streaming: boolean;
	compacting: boolean;
	// 模型调用已发出但还没收到带 usage 的收尾消息(用量埋点用)。
	usagePending: boolean;
	lastStatus?: ReturnType<typeof liveStatus>;
	queue: MessageQueue;
	// 更新交接带过来的排队消息：等"继续未完成工作"那一轮跑完再接续，不能在那一轮开头就插进去。
	activateQueueAfterResume?: boolean;
	// 交互协作(选择题/计划模式/后台shell/工具权限)编排器。attach 后把 pi 的
	// setInteractiveHooks 接上, UI 调用经 MobileUIContext 桥到手机 WebSocket。
	collab?: MobileCollaboration;
}
// An explicit stop after the queue last changed forbids automatic resumption. Kept in a side
// file so acknowledging a stop never advances the session branch.
function stopMarker(file: string): string {
	const key = crypto.createHash("sha256").update(path.resolve(file)).digest("hex");
	return path.join(TOKEN_DIR, "stops", `${key}.json`);
}

function recordStop(file: string): void {
	try {
		const target = stopMarker(file);
		fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
		fs.writeFileSync(`${target}.tmp`, JSON.stringify({ at: Date.now() }), { mode: 0o600 });
		fs.renameSync(`${target}.tmp`, target);
	} catch {
		// Losing the marker only makes the manual confirmation come back.
	}
}

function endedByStop(entry: SessionEntry): boolean {
	const file = entry.session.sessionFile;
	if (!file) return false;
	try {
		const marker = JSON.parse(fs.readFileSync(stopMarker(file), "utf8")) as { at?: unknown };
		return stopBlocksResume(marker.at, entry.queue.updatedAt);
	} catch {
		return false;
	}
}

// 更新交接带过来的队列：续跑轮结束后才接续，顺序是"先做完上一条，再处理排队消息"。
async function activateCarriedQueue(entry: SessionEntry) {
	const { queue, session, collab } = entry;
	if (!collab || queue.asking || !queue.autoResumable || !session.isIdle || handoff.owns(session)) return;
	queue.asking = true;
	try {
		const count = queue.count;
		await queue.activate("handoff");
		await session.sendCustomMessage({
			customType: "mobile-queue", display: true,
			content: `已接续 ${count} 条未送达的排队消息。请处理接下来的用户消息，不要重复执行已经完成或结果未知的操作。`,
		}, { triggerTurn: true });
		collab.ui.notify(`已接续 ${count} 条排队消息。`, "info");
	} catch (error) {
		if (session.isIdle) queue.hold();
		collab.ui.notify(`恢复队列失败：${String(error)}`, "error");
	} finally { queue.asking = false; }
}

// A pending queue precludes automatic crash recovery. Reopening is not consent to send it.
async function offerQueue(entry: SessionEntry) {
	const { queue, session, collab } = entry;
	// 更新交接带过来的队列由续跑轮结束后的 activateCarriedQueue 接续；这里不能再抢着问一次。
	if (entry.activateQueueAfterResume) return;
	if (!collab || !queue.held || queue.asking || !session.isIdle || handoff.owns(session)) return;
	if (endedByStop(entry) || !queue.autoResumable) return;
	queue.asking = true;
	try {
		const count = queue.count;
		await queue.activate("confirmed");
		await session.sendCustomMessage({
			customType: "mobile-queue", display: true,
			content: `已自动接续 ${count} 条未送达的排队消息。请处理接下来的用户消息，不要重复执行已经完成或结果未知的操作。`,
		}, { triggerTurn: true });
		collab.ui.notify(`已自动接续 ${count} 条未送达的排队消息。`, "info");
	} catch (error) {
		if (session.isIdle) queue.hold();
		collab.ui.notify(`恢复队列失败：${String(error)}`, "error");
	} finally { queue.asking = false; }
}

// All live sessions, keyed by sessionFile path. Multiple can coexist; a
// background session keeps its turn running even while it is not viewed.
const sessions = new Map<string, SessionEntry>();
// 重启请求发出时立刻把排队消息从 Pi 内存队列摘出，否则工具结束后当前 run 会把 followUp
// 顺手拉进来先处理，更新被拖住、排队消息也插到了续跑前面。摘出后仍由 checkpoint 带走。
handoff.onRestartRequest = (session) => {
	const file = session.sessionFile;
	const entry = file ? sessions.get(file) : undefined;
	if (!entry || entry.session !== session) return;
	if (entry.queue.suspendForHandoff()) entry.activateQueueAfterResume = true;
};

// ---- 开发容器会话：Pi 在容器内运行，这里只转发 RPC，工具与会话都不落到本机 ----
// 支持多个容器：按容器名各自一个 RPC 进程与终端集合，会话 sessionFile 为 "container:<name>"。
const containerChats = new Map<string, ContainerChat>();
function container(name: string): ContainerChat {
	let chat = containerChats.get(name);
	if (chat) return chat;
	chat = new ContainerChat(name);
	const sessionFile = `container:${name}`;
	chat.subscribe((event) => {
		if (event.type === "agent_start" || event.type === "agent_settled") void broadcastContainerState(name);
		// Container deliveries are copied out too: the index lives on the host, so a reset cannot lose them.
		if (event.type === "message_end" && (event.message as { role?: string } | undefined)?.role === "assistant") {
			const text = messageText(event.message as { content?: { type?: string; text?: string }[] });
			if (text.includes("file:")) {
				const messageId = String((event.message as { id?: string }).id ?? Date.now());
				void recordDeliveries({
					markdown: text,
					messageId,
					environment: "container",
					workspace: "/workspace",
					read: async absolutePath => {
						try {
							return await readContainerFile(absolutePath, name);
						} catch {
							return undefined;
						}
					},
					write: () => undefined,
					persist: (record, data) =>
						deliveries.save(data, {
							messageId,
							sessionFile,
							environment: "container",
							path: record.path,
							kind: record.kind,
							mime: record.mime,
						}),
				}).catch(() => undefined);
			}
		}
		for (const client of clients)
			if ((client as WebSocket & { viewedKey?: string }).viewedKey === sessionFile)
				client.send(JSON.stringify({ type: "event", sessionFile, event }));
	});
	containerChats.set(name, chat);
	return chat;
}
function containerState(name: string) {
	const chat = containerChats.get(name);
	return {
		open: true, cwd: `container:${name}`, sessionFile: `container:${name}`, sessionTitle: name === "pi-mobile-dev" ? CONTAINER_TITLE : `容器 · ${name}`,
		streaming: chat?.streaming ?? false, compacting: false, model: chat?.model ?? null, thinkingLevel: chat?.thinkingLevel,
		permissionMode: "allow", contextUsage: null, drift: false,
		taskRun: containerTaskRuns.get(name),
	};
}
const containerTaskRuns = new Map<string, { state: string }>();
// 容器会话的持久终端：在容器内起 shell，由服务端保持进程，手机可执行/查看/中断/关闭，
// 离开聊天重进仍能接回。容器会话无 Collaboration，终端不走协作层，单独走 ContainerTerminal。
const containerTerminals = new Map<string, ContainerTerminal>();
function containerTerm(name: string): ContainerTerminal {
	let term = containerTerminals.get(name);
	if (term) return term;
	term = new ContainerTerminal(name);
	containerTerminals.set(name, term);
	return term;
}
async function broadcastContainerState(name: string) {
	// Refresh the run state from the container's volume so the phone's task bar matches the nudge extension.
	containerTaskRuns.set(name, await container(name).getTaskRun().catch(() => undefined));
	const sessionFile = `container:${name}`;
	const payload = { type: "state", ...containerState(name) };
	for (const client of clients)
		if ((client as WebSocket & { viewedKey?: string }).viewedKey === sessionFile) client.send(JSON.stringify(payload));
}
async function containerHello(name: string) {
	const chat = container(name);
	await chat.ensure();
	await chat.state();
	const history = containerHistory(await chat.messages());
	const tail = history.at(-1) as { historyId?: string } | undefined;
	return {
		type: "hello", dev: process.env.DEV === "1", state: containerState(name), history,
		models: chat.model ? [chat.model] : [],
		historyVersion: { count: history.length, tailId: tail?.historyId ?? null },
		queue: { steering: [], followUp: [], steeringItems: [], followUpItems: [] },
	};
}
// Container chats only support what the container agent exposes; everything else must not fall through to a host session.
const CONTAINER_ALLOWED = new Set(["hello", "open", "prompt", "prompt-status", "abort", "close", "refresh", "terminals", "terminal-unsubscribe", "terminal-start", "terminal-input", "terminal-signal", "terminal-view", "terminal-close", "terminal-interrupt", "shortcuts-get", "aliases-get", "compact", "model", "thinking", "model-catalog", "extension-ui-response", "task-run"]);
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
let sm: SessionManager | undefined;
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
let extensionCatalogRevision: string | undefined;

// Extensions registered through settings.json can add providers/models (for example OpenCode Console).
// The session loader only registers them after a session is opened; the catalog must see them before that.
function extensionCatalogSignature() {
	const settingsPath = path.join(getAgentDir(), "settings.json");
	const files = new Set<string>([settingsPath]);
	try {
		const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as { extensions?: unknown };
		if (Array.isArray(settings.extensions)) {
			for (const entry of settings.extensions) if (typeof entry === "string") files.add(entry);
		}
	} catch { /* missing or half-written settings: the directory stat still changes when it is replaced */ }
	return [...files].map((file) => {
		try {
			const stat = fs.statSync(file);
			return `${file}:${stat.mtimeMs}:${stat.size}`;
		} catch {
			return `${file}:missing`;
		}
	}).join("|");
}

async function loadCatalogExtensions(rt: Awaited<ReturnType<typeof ModelRuntime.create>>) {
	const signature = extensionCatalogSignature();
	if (signature === extensionCatalogRevision) return;
	extensionCatalogRevision = signature;
	try {
		const services = await createAgentSessionServices({
			cwd: getAgentDir(),
			agentDir: getAgentDir(),
			modelRuntime: rt,
			resourceLoaderOptions: { noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true },
		});
		if (process.env.SRVLOG) for (const item of services.diagnostics) if (item.type !== "info") console.log("[srv] extension", item.type, item.message);
	} catch (error) {
		if (process.env.SRVLOG) console.log("[srv] extension catalog", error instanceof Error ? error.message : String(error));
	}
}

async function getRuntime() {
	if (runtimeSync) return runtimeSync;
	runtimeSync = (async () => {
		let revision: string;
		try { revision = fs.readFileSync(path.join(getAgentDir(), "models.json"), "utf8"); }
		catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; revision = ""; }
		if (!modelRuntime) modelRuntime = await ModelRuntime.create();
		else if (revision !== modelsRevision) await modelRuntime.refresh({ allowNetwork: false });
		modelsRevision = revision;
		await loadCatalogExtensions(modelRuntime);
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
const wsBrowserStreams = new WeakMap<WebSocket, Map<string, ReturnType<typeof setInterval>>>();
const wsClientIds = new WeakMap<WebSocket, string>();

function stopBrowserStreams(ws: WebSocket) {
	const subs = wsBrowserStreams.get(ws);
	if (!subs) return;
	for (const timer of subs.values()) clearInterval(timer);
	subs.clear();
	wsBrowserStreams.delete(ws);
}

function stopTermStreams(ws: WebSocket) {
	const subs = wsTermStreams.get(ws);
	if (!subs) return;
	for (const sub of subs.values()) if (sub.timer) clearInterval(sub.timer);
	subs.clear();
	wsTermStreams.delete(ws);
}

// Open sessions use the active branch, not the last bytes of a possibly different branch.
function liveStatus(key: string, entry: SessionEntry) {
	const last = entry.session.messages.at(-1);
	const busy = running.has(key);
	const incomplete = last?.role === "user" || last?.role === "toolResult" ||
		(last?.role === "assistant" && last.stopReason !== "stop" && last.stopReason !== "aborted");
	const ui = entry.collab?.ui;
	const board = entry.collab?.checklist.phoneSnapshot();
	let dialogs = ui?.pendingCount ?? 0;
	// Reopening a deferred question doesn't create another item to decide.
	ui?.replay((type, payload) => {
		if ((type === "ui-question" || type === "ui-batch") && payload.canDefer && ui.backgroundQuestions.length) dialogs--;
	});
	return {
		running: busy, phase: busy ? "running" : incomplete ? "interrupted" : "ended",
		pending: {
			questions: ui?.backgroundQuestions.length ?? 0, dialogs, queue: entry.queue.count,
			blocked: board?.project.filter(row => row.status === "blocked").length ?? 0,
			// Reviewable = a current new-style plan draft. Legacy books keep status "draft" forever and must not light the dot.
			reviews: board?.plan ? 1 : 0,
		},
	};
}

function broadcastStatus(key: string) {
	const entry = sessions.get(key);
	if (!entry?.collab) return;
	const status = liveStatus(key, entry);
	const prior = entry.lastStatus;
	const a = prior?.pending, b = status.pending;
	if (prior?.phase === status.phase && a && a.questions === b.questions && a.dialogs === b.dialogs &&
		a.queue === b.queue && a.blocked === b.blocked && a.reviews === b.reviews) return;
	entry.lastStatus = status;
	broadcast({ type: "session_status", sessionFile: key, ...status });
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
		// thinkingLevelMap/reasoning 随模型一起下发: 客户端要按同一套规则决定显示哪些档位,
		// 否则它只能猜, 猜错了就出现"点了没反应"的档位。
		model: sess?.model
			? {
					provider: sess.model.provider,
					id: sess.model.id,
					name: sess.model.name,
					reasoning: sess.model.reasoning,
					thinkingLevelMap: sess.model.thinkingLevelMap,
				}
			: null,
		thinkingLevel: sess?.thinkingLevel,
		permissionMode: (e?.collab ?? viewedCollab())?.permissionMode ?? "ask",
		contextUsage: safeContextUsage(sess),
		drift: await sessionDrift(e),
		...(e?.collab ? { planActive: e.collab.getPlanState().active } : {}),
	};
}
// Backward-compatible: state of the viewed session.
async function state() { return stateOf(); }

async function teardown() {
	if (!viewedKey) return;
	const closingKey = viewedKey;
	const e = sessions.get(closingKey);
	if (!e) { setViewed(undefined); return; }
	if (e.queue.failed && e.queue.count) throw new Error("排队消息未能落盘，暂不能关闭会话");
	try { e.unsubscribe(); } catch {}
	generations.end(e.session);
	handoff.cancelResume(e.session);
	e.collab?.ui.discardAll();
	try { e.session.dispose(); } catch {}
	sessions.delete(viewedKey);
	running.delete(viewedKey);
	registry.remove(closingKey);
	setViewed(undefined);
	broadcast({ type: "closed", sessionFile: closingKey });
}

// Serialize open/close so concurrent requests don't fight over the runtime.
let exclusiveQueue: Promise<unknown> = Promise.resolve();
function withExclusive<T>(fn: () => Promise<T>): Promise<T> {
	handoff.operations++;
	const run = exclusiveQueue.then(fn, fn).finally(() => { handoff.operations--; });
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
						...(m.usage !== undefined && m.usage !== null ? { usage: m.usage } : {}),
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
				items.push({ kind: "branch", summary: entry.summary ?? "", ...(typeof (entry as { tokensBefore?: number }).tokensBefore === "number" ? { tokensBefore: (entry as { tokensBefore?: number }).tokensBefore } : {}), timestamp: ts });
				break;
			case "custom": {
				if (entry.customType !== "mobile-interrupted") break;
				if (typeof entry.data === "string") {
					items.push({ kind: "system", tone: "info", text: `中断前的未完成回复：\n${entry.data}`, timestamp: ts });
				}
				break;
			}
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

function normalizeUserText(content: UserMessage["content"]): string {
	if (typeof content === "string") return content;
	const text = content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
	// strip skill blocks, keep the user's actual message (mirrors TUI display)
	const m = text.match(/^<skill name="([^"]+)" location="[^"]+">\n[\s\S]*?\n<\/skill>(?:\n\n([\s\S]+))?$/);
	// A message that was only a skill command has no words of its own: name the skill instead of
	// dumping the injected body into the title.
	if (m) return m[2]?.trim() || `技能 · ${m[1]}`;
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
function eligibleForRecovery({ session, queue, collab }: SessionEntry) {
	return collab && !collab.active && !collab.ui.pendingCount && collab.collaboration.canWake &&
		!collab.collaboration.active && !session.isBashRunning && !session.hasPendingBashMessages &&
		!session.pendingMessageCount && !queue.count && !queue.busy && !queue.failed;
}

async function prepareGeneration(point: Generation) {
	if (sessions.has(point.file) || handoff.frozen) throw new Error("Session already in use");
	const original = fs.statSync(point.file);
	if (original.size !== point.size || original.mtimeMs !== point.modified) throw new Error("Session file changed");
	const manager = SessionManager.open(point.file);
	if (manager.getSessionId() !== point.sessionId || manager.getLeafId() !== point.leaf || manager.getCwd() !== point.cwd)
		throw new Error("Session changed");
	const rt = await getRuntime();
	if (!rt.getModel(point.provider, point.model)) throw new Error("Original model unavailable");
	const key = await openSession(point.cwd, point.file, "background");
	const entry = sessions.get(key);
	const stat = fs.statSync(point.file);
	if (!entry || key !== point.file || stat.size !== point.size || stat.mtimeMs !== point.modified ||
		entry.sm.getLeafId() !== point.leaf || entry.session.sessionId !== point.sessionId ||
		entry.session.model?.provider !== point.provider || entry.session.model.id !== point.model ||
		entry.session.thinkingLevel !== point.thinkingLevel || !entry.session.isIdle || !eligibleForRecovery(entry))
		throw new Error("Cannot safely resume generation");
	return entry.session;
}

async function openSession(targetCwd: string, sessionFile?: string, mode: "view" | "new" | "background" = "view", replace?: SessionEntry): Promise<string> {
	const resolvedCwd = path.resolve(targetCwd);
	// If the exact same session is already live in the Map, just re-view it —
	// re-creating would abort any in-flight turn and drop queued follow-ups.
	// (Unlike the old single-session model, opening a DIFFERENT session no
	// longer tears the previous one down: it stays in the Map running in the
	// background. That is the whole point of multi-session.)
	if (sessionFile) {
		const key = path.resolve(sessionFile);
		if (!replace && sessions.has(key)) { setViewed(key); return key; }
	} else if (mode !== "new") {
		// Open by cwd (no explicit file): resume the live session for this cwd
		// if one exists (switching back to a directory you were just in), else
		// create a fresh session. Without this, re-opening a cwd silently created
		// a brand-new empty session and the user's prior work in that directory
		// was orphaned in the background.
		// mode=new (「新会话」按钮) 跳过复用, 强制开新会话 —— 否则在有存活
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
	// Per-session Skill disabling: the session record decides which names the model is told about. Nothing
	// on disk moves, so other sessions and the Skill manager keep seeing the full catalog.
	bindSkillFilter(result.session, disabledSkills(manager));
	let queue: MessageQueue;
	try {
		queue = new MessageQueue(path.join(TOKEN_DIR, "queues"), result.session,
			message => sendToViewing(key, {type:"error",sessionFile:key,message}),
			() => {
				broadcast({type:"event",sessionFile:key,event:{type:"queue_update",...queue.snapshot()}});
				broadcastStatus(key);
			});
	} catch (error) {
		result.session.dispose();
		throw error;
	}
	const entry: SessionEntry = { session: result.session, sm: manager, cwd: effectiveCwd, queue, unsubscribe: () => {}, lastActive: Date.now(), streaming: false, compacting: false, usagePending: false };
	// Session-aware subscription: forward full events ONLY while this session
	// is the viewed one. Background sessions keep their turns running; their
	// events persist to the file and are replayed on re-view (P4).
	handoff.track(result.session, signal => {
		if (eligibleForRecovery(entry)) generations.begin(entry.session, signal);
	});
	// message_end 先于 pi 的 appendMessage 到达订阅者；等同一任务落盘后再补 historyId 广播，
	// 期间其余会话事件按原顺序排队，避免工具/重试事件跑到 message_end 前面。
	let pendingEvents: Array<{ event: AgentSessionEvent; assistantMessage?: unknown }> | undefined;
	const flushPendingEvents = () => {
		const queued = pendingEvents ?? [];
		pendingEvents = undefined;
		for (const item of queued) {
			const row = item.assistantMessage
				? entry.session.sessionManager.getBranch().findLast(entryRow => entryRow.type === "message" && entryRow.message === item.assistantMessage)
				: undefined;
			broadcast({
				type: "event", sessionFile: key,
				event: row ? { ...item.event, historyId: row.id } : item.event,
			});
		}
	};
	const forwardSessionEvent = (ev: AgentSessionEvent, assistantMessage?: unknown) => {
		if (pendingEvents) {
			pendingEvents.push({ event: ev, ...(assistantMessage ? { assistantMessage } : {}) });
			return;
		}
		broadcast({ type: "event", sessionFile: key, event: ev });
	};
	const unsubscribeSession = result.session.subscribe(async (event: AgentSessionEvent) => {
		const assistantEnded = event.type === "message_end" && event.message.role === "assistant" ? event.message : undefined;
		if (assistantEnded && !pendingEvents) {
			pendingEvents = [];
			queueMicrotask(flushPendingEvents);
		}
		generations.observe(entry.session, event);
		entry.lastActive = Date.now(); // P5: 任何事件都算活动, 推迟回收
		// 交互协作: 每个事件都喂给编排器(后台会话也喂, 它的 onSettled/onUserInput
		// 是 session 操作不是广播)。agent_settled 时计划状态可能已变, 推给手机。
		if (event.type === "agent_start") { handoff.started(entry.session); registry.record(entry.session, "generating"); }
		if (event.type === "message_start" && event.message.role === "assistant") entry.usagePending = true;
		if (event.type === "compaction_end" && event.errorMessage !== "Compaction failed: Nothing to compact (session too small)" && event.errorMessage !== "Compaction failed: Already compacted") {
			usage.recordCompaction(key, event.result, event.aborted, entry.session.model);
		}
		if (event.type === "agent_settled" && event.aborted && entry.usagePending && !entry.compacting) {
			entry.usagePending = false;
			const model = entry.session.model;
			usage.recordInterrupted(key, model?.provider ?? "unknown", model?.id ?? "unknown", entry.collab?.collaboration.active ? "plan" : entry.collab?.checklist.mode ? "execute" : "chat");
		}
		if (event.type === "message_end" && event.message.role === "assistant") {
			handoff.requestEnded(entry.session);
			entry.usagePending = false;
			const purpose = entry.collab?.collaboration.active ? "plan" : entry.collab?.checklist.mode ? "execute" : "chat";
			usage.recordAssistant(event.message, entry.session.sessionFile ?? "", purpose);
			// Only explicit file: links are deliveries; their identity is read from this session's own workspace.
			const delivered = messageText(event.message);
			if (delivered.includes("file:")) {
				const manager = entry.session.sessionManager;
				void recordDeliveries({
					markdown: delivered,
					messageId: String((event.message as { id?: string }).id ?? Date.now()),
					environment: "host",
					workspace: manager.getCwd(),
					read: async absolutePath => {
						try {
							return await fs.promises.readFile(absolutePath);
						} catch {
							return undefined;
						}
					},
					write: data => manager.appendCustomEntry(DELIVERY_ENTRY, data),
					persist: (record, data) =>
						deliveries.save(data, {
							messageId: String((event.message as { id?: string }).id ?? Date.now()),
							sessionFile: entry.session.sessionFile ?? "",
							environment: "host",
							path: record.path,
							kind: record.kind,
							mime: record.mime,
						}),
				}).catch(() => undefined);
			}
		}
		if (event.type === "turn_end" && event.message.role === "assistant" && event.message.stopReason === "toolUse" &&
			event.toolResults.length && event.toolResults.every(result => !result.isError && result.toolName !== "tool_use") &&
			queue.canTransfer && entry.collab?.canTransferTerminals && !entry.collab.ui.pendingCount) handoff.boundary(entry.session);
		if (event.type === "agent_settled") {
			if (!entry.compacting) registry.record(entry.session, "idle");
			handoff.settled(entry.session, event.aborted);
			// A stop outside a handoff is the user's; remember it so the queue is not sent on its own.
			if (event.aborted && !handoff.owns(entry.session) && key) recordStop(key);
			if (entry.activateQueueAfterResume && !handoff.owns(entry.session)) {
				entry.activateQueueAfterResume = false;
				if (!event.aborted) void activateCarriedQueue(entry);
			}
			if (queue.count && !handoff.owns(entry.session) && !queue.asking) {
				queue.hold();
				entry.collab?.ui.notify(`还有 ${queue.count} 条排队消息，已暂存。`);
			}
		}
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
		else if (event.type === "compaction_start") { entry.compacting = true; registry.record(entry.session, "compacting"); }
		else if (event.type === "compaction_end") entry.compacting = false;
		if (event.type === "agent_start" || event.type === "agent_settled" ||
		    event.type === "compaction_start" || event.type === "compaction_end") {
			const isRunning = entry.streaming || entry.compacting;
			if (isRunning && !running.has(key)) {
				running.add(key);
				broadcastStatus(key);
			} else if (!isRunning && running.has(key)) {
				running.delete(key);
				broadcastStatus(key);
			}
		}
		if (event.type === "queue_update") {
			queue.observe(event);
			forwardSessionEvent({ type: "queue_update", ...queue.snapshot() } as AgentSessionEvent);
			broadcastStatus(key);
			return;
		}
		// 事件全量广播但带 sessionFile 标签; 客户端按自己在哪个会话过滤。
		// (不依赖服务端 viewedKey 簿记 —— 重连/刷新后 viewedKey 未建立会导致冻结)
		forwardSessionEvent(event, assistantEnded);
		// context usage changes when a turn ends or after compaction — push fresh state.
		// Must be agent_settled (not agent_end): pi clears its run-active flag only in
		// _emitAgentSettled, so a state() snapshot on agent_end still reports streaming:true
		// and would override the UI's just-cleared idle state.
		if (event.type === "agent_settled") {
			broadcast({ type: "state", ...(await stateOf(entry)), sessionFile: key });
		} else if (event.type === "compaction_end") {
			// 压缩刚结束(成功或取消)。pi 在 _emit(compaction_end) 里同步回调本 handler,
			// 而清 _compactionAbortController(让 isCompacting 变 false)在 _emit 返回之后才做,
			// 所以此刻 stateOf 的快照仍读到 stale 的 compacting:true —— 它会盖掉客户端
			// compaction_end 事件刚置的 false, 让压缩按钮永久转圈、再点只发 abort 无反应。
			// 强制 compacting:false, 与 pi 的"压缩已结束"语义一致。
			broadcast({ type: "state", ...(await stateOf(entry)), sessionFile: key, compacting: false });
		}
	});
	entry.unsubscribe = () => { entry.collab?.detach(); unsubscribeSession(); queue.dispose(); };
	if (replace && (sessions.get(key) !== replace || replace.session.isStreaming || replace.session.isCompacting)) {
		entry.unsubscribe();
		entry.session.dispose();
		return key;
	}
	if (replace) { replace.unsubscribe(); replace.session.dispose(); }
	registry.record(result.session, "idle");
	sessions.set(key, entry);
	// 挂载交互协作(选择题/计划模式/后台shell/工具权限)。attach 设置 pi 的
	// interactive hooks, 必须在首次 prompt 前完成, 否则 agent 调不到 tool_use。
	// UI 调用经 MobileUIContext 桥到手机, 每条消息带 sessionFile 供前端区分会话。
	try {
		const collab = new MobileCollaboration(getAgentDir(), () => (type, payload) => {
			sendToViewing(key, { ...payload, type, sessionFile: key });
			// Dialogs and answers change "what is waiting on the user" — keep the session row honest.
			if (/^(ui-(select|confirm|input|editor|question|batch|dismiss)|questions-state)$/.test(type)) broadcastStatus(key);
		});
		await collab.attach(result.session, handoff);
		collab.onModelChanged = async () => broadcast({ type: "state", ...(await state()) });
		entry.collab = collab;
		// The session is ready: record that start on its own trace, so the tool view can show where a turn began.
		collab.trace.record({ boundary: "session-start", actor: "mobile", effect: "observe", summary: "会话已打开，工具与提示词已就绪" });
		// Summarization text comes from the prompt layers, read at every compaction so an edit applies next time.
		// Summarization text comes from the prompt layers, read at every compaction so an edit applies next time.
		// A broken layer must never stop compaction: the provider falls back to Pi's built-in wording.
		result.session.setSummarizationPrompts(() => {
			try {
				return summarizationPrompts(promptTexts(result.session.cwd ?? key));
			} catch {
				return undefined;
			}
		});
		broadcastStatus(key);
		let lastRevision = collab.checklist.snapshot().revision;
		collab.checklist.onChange = () => {
			const board = collab.checklist.phoneSnapshot();
			if (board.revision !== lastRevision) {
				collab.trace.record({ boundary: "task", actor: "task-board", effect: "observe", summary: `任务表修订 ${lastRevision} → ${board.revision}` });
				lastRevision = board.revision;
			}
			sendToViewing(key, { type: "task-state", sessionFile: key, board });
			broadcastStatus(key);
		};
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
	if (mode === "background") return key;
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
	if (key && entry && !entry.queue.busy && !entry.queue.failed && !entry.collab?.ui.pendingCount && !handoff.owns(entry.session) && !entry.session.isStreaming && !entry.session.isCompacting && !entry.streaming && !entry.compacting) {
		const model = entry.session.model;
		const current = model && rt.getModel(model.provider, model.id);
		if (model && (!current || current.name !== model.name)) await openSession(entry.cwd, key, "view", entry);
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
	// A user message with nothing after it and no live run is unanswered: say so instead of looking sent-and-forgotten.
	const tail = history.at(-1) as { kind?: string; historyId?: string } | undefined;
	const pendingUser = tail?.kind === "user" && !ve?.session.isStreaming ? tail.historyId : undefined;
	const plan = ve?.collab?.getPlanState();
	return { type: "hello", dev: process.env.DEV === "1", state: { ...snapshot, planActive:plan?.active, pendingExecution:ve?.collab?.pendingExecution, planMarkdown:plan?.planMarkdown }, ...page,
		history: fresh ? null : page.history, historyVersion: version, models,
		board: ve?.collab?.checklist.phoneSnapshot(),
		questions: ve?.collab?.ui.backgroundQuestions,
		queue: ve?.queue.snapshot() ?? { steering: [], followUp: [], steeringItems: [], followUpItems: [] },
		...(liveTail ? { liveTail } : {}), ...(pendingUser ? { pendingUser } : {}),
		// Per-message delivery digests, so an old message opens the copy taken when it was handed over.
		deliveries: ve?.session.sessionFile
			? deliveries.list({ sessionFile: ve.session.sessionFile }).map(item => ({
					messageId: item.messageId,
					path: item.path,
					sha256: item.sha256,
					kind: item.kind,
					size: item.size,
					mime: item.mime,
				}))
			: [],
	};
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
	".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
	".gif": "image/gif", ".bmp": "image/bmp",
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

// 下载助手发给用户的文件。用户明确要求不限制目录：AI 经常把截图写到 /tmp 或父仓库，
// 按 cwd 限制会让手机端只拿到 403、图裂开且没有提示。鉴权仍在 checkAuth（token 即边界）。
async function handleFileDownload(url: URL, res: http.ServerResponse, method: string) {
	// A saved delivery is opened by digest: it stays the version that was handed over, even if the file changed.
	const digest = url.searchParams.get("delivery");
	if (digest) {
		const data = deliveries.blob(digest);
		if (!data) {
			res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
			return res.end("delivery not found");
		}
		const record = deliveries.list().findLast(item => item.sha256 === digest);
		res.writeHead(200, {
			"Content-Type": record?.mime ?? "application/octet-stream",
			"Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(record?.path ?? "delivery"))}`,
			"Content-Length": data.byteLength,
			"Cache-Control": "no-store",
		});
		return res.end(method === "HEAD" ? undefined : data);
	}
	const reqPath = url.searchParams.get("path");
	const key = url.searchParams.get("sessionFile");
	const keyContainer = key ? containerNameOf(key) : undefined;
	if (keyContainer && reqPath) return handleContainerFileDownload(reqPath, res, method, keyContainer);
	const dir = key ? sessions.get(key)?.cwd : cwd;
	if (!reqPath || !dir) {
		res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("missing path or no session open");
	}
	const abs = path.resolve(dir, reqPath); // 相对路径相对 cwd 解析
	const st = fs.statSync(abs, { throwIfNoEntry: false });
	if (!st || !st.isFile()) {
		res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("file not found");
	}
	const name = path.basename(abs);
	res.writeHead(200, {
		"Content-Type": MIME[path.extname(abs).toLowerCase()] ?? "application/octet-stream",
		"Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
		"Content-Length": st.size,
		"Cache-Control": "no-store",
	});
	if (method === 'HEAD') return res.end();
	fs.createReadStream(abs).on('error', () => res.destroy()).pipe(res);
}

// 开发容器里的附件：只从容器内读，路径越不出容器；容器停了就明说，不回落本机同名文件。
async function handleContainerFileDownload(reqPath: string, res: http.ServerResponse, method: string, containerName: string) {
	const abs = containerPath(reqPath);
	const name = path.posix.basename(abs);
	try {
		const size = await containerFileSize(abs, containerName);
		if (size === undefined) {
			res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
			return res.end("file not found in dev container");
		}
		res.writeHead(200, {
			"Content-Type": MIME[path.posix.extname(abs).toLowerCase()] ?? "application/octet-stream",
			"Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
			"Content-Length": size,
			"Cache-Control": "no-store",
		});
		if (method === "HEAD") return res.end();
		res.end(await readContainerFile(abs, containerName));
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const down = message === "开发容器未运行";
		res.writeHead(down ? 503 : 404, { "Content-Type": "text/plain; charset=utf-8" });
		res.end(message);
	}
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

		// Sandboxed lab preview: the opaque ticket is the capability; the frame URL carries no Mobile token.
		if ((req.method === "GET" || req.method === "HEAD") && url.pathname.startsWith("/api/apps/lab/preview/")) {
			const result = await appResponse(req, url, NO_AUTH ? "anonymous" : "authenticated", undefined, undefined, undefined, undefined);
			const page = result as { code: number; body: unknown; type?: string; headers?: Record<string, string> };
			if (page.type) {
				res.writeHead(page.code, { "Content-Type": page.type, "Cache-Control": "no-store", ...(page.headers ?? {}) });
				res.end(req.method === "HEAD" ? undefined : (page.body as string | Buffer));
				return;
			}
			return sendJson(res, result.code, page.body);
		}
		if (!checkAuth(req, url)) return sendJson(res, 401, { error: "unauthorized" });
		if (handoff.frozen && req.method !== "GET") return sendJson(res, 503, {error:"正在切换后端，请稍后重试"});

		if (url.pathname === "/api/apps" || url.pathname.startsWith("/api/apps/")) {
			const result = await appResponse(req, url, NO_AUTH ? "anonymous" : "authenticated", undefined, undefined,
				(file) => {
			const entry = sessions.get(file);
			return entry?.session ? { session: entry.session, trace: entry.collab?.trace } : undefined;
		},
				// 工具反馈开关一改，已打开的会话立刻重建 tool_use，不等重开。
				() => { for (const entry of sessions.values()) entry.collab?.syncFeedbackAction(); });
			// A page for the sandboxed frame is served as itself, with its own headers; everything else is JSON.
			const page = result as { code: number; body: unknown; type?: string; headers?: Record<string, string> };
			if (page.type) {
				res.writeHead(page.code, { "Content-Type": page.type, "Cache-Control": "no-store", ...page.headers });
				res.end(String(page.body));
				return;
			}
			return sendJson(res, result.code, result.body);
		}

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

		// 图片加载失败时只取响应头，避免重新传输整张图。
		if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/api/file") {
			return await handleFileDownload(url, res, req.method);
		}

		// 临时: 直接下发 π Mobile APK(token 鉴权上面已做), 供手机浏览器下载安装。用后删。
		if (req.method === "GET" && (url.pathname === "/api/apk" || url.pathname === "/pimobile.apk")) {
			const apk = path.join(WORKSPACE, "android", "pimobile.apk");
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
				return m.stopReason === "stop" || m.stopReason === "aborted";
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

// 列表接口不需要全文：513 条会话的 allMessagesText 加起来 4.4M 字符、响应 8.65MB，
// 浏览器解析要好几秒，会话页和首页 KPI 因此一直「正在加载…」。前端也没用到这个字段。
// 会话列表扫描代价高（每个文件都要读一遍）：并发请求合并成一次，结果留 1.5 秒。
const SESSION_LIST_TTL_MS = 1500;
const sessionListCache = new Map<number, { at: number; sessions: unknown[] }>();
const sessionListInflight = new Map<number, Promise<unknown[]>>();

function trimSessionText<T extends { path: string; allMessagesText?: string }>(list: T[]): T[] {
	return list.map(s => (s.allMessagesText ? { ...s, allMessagesText: "" } : s));
}

function withStatus<T extends { path: string }>(list: T[]) {
	return list.map(s => {
		const key = path.resolve(s.path);
		const entry = sessions.get(key);
		if (entry) {
			const status = liveStatus(key, entry);
			return { ...s, open: true, ...status, interrupted: status.phase === "interrupted" };
		}
		const cut = !sessionCompleted(key);
		return { ...s, open: false, running: false, interrupted: cut, phase: cut ? "interrupted" : "ended" };
	});
}

		if (req.method === "GET" && url.pathname === "/api/sessions") {
			const cwd = url.searchParams.get("cwd");
			if (!cwd) return sendJson(res, 400, { error: "cwd required" });
			const sessions = await SessionManager.list(path.resolve(cwd));
			return sendJson(res, 200, { sessions: trimSessionText(withStatus(sessions)) });
		}

		if (req.method === "GET" && url.pathname === "/api/sessions-all") {
			// limit 现在真的少扫文件：先按 mtime 排序再只解析前 N 个（侧栏「最近会话」只要 10 条）。
			const raw = Number(url.searchParams.get("limit"));
			const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 500) : 0;
			// 并发去重 + 短缓存：会话页与侧栏会同时各请求一次，同一个全量扫描不该跑两遍。
			// 513 个会话文件一次要 3 秒以上，跑两遍就是 13 秒。
			const key = limit;
			const now = Date.now();
			const cached = sessionListCache.get(key);
			if (cached && now - cached.at < SESSION_LIST_TTL_MS) return sendJson(res, 200, { sessions: cached.sessions });
			let pending = sessionListInflight.get(key);
			if (!pending) {
				pending = (async () => {
					// 侧栏只要最近几条：只读文件头尾，不能把几百 MB 的活跃会话全文扫一遍。
					const sessions = limit
						? withStatus(await listRecentSessionInfos(path.join(getAgentDir(), "sessions"), limit))
						: trimSessionText(withStatus(await SessionManager.listAll(undefined, undefined, undefined, { text: false })));
					sessionListCache.set(key, { at: Date.now(), sessions });
					return sessions;
				})().finally(() => sessionListInflight.delete(key));
				sessionListInflight.set(key, pending);
			}
			return sendJson(res, 200, { sessions: await pending });
		}

		if (req.method === "POST" && url.pathname === "/api/open") {
			const body = JSON.parse((await readBody(req)) || "{}");
			if (handoff.frozen) return sendJson(res, 503, {error:"正在切换后端，请稍后重试"});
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
			const models = (await rt.getAvailable()).map((m) => ({
				provider: m.provider,
				id: m.id,
				name: m.name,
				reasoning: m.reasoning,
				thinkingLevelMap: m.thinkingLevelMap,
			}));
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
	generations.end(s);
	broadcast({ type: "bash_start", sessionFile, command, excluded: isExcluded });

	const eventResult = await s.extensionRunner.emitUserBash({
		type: "user_bash",
		command,
		excludeFromContext: isExcluded,
		cwd: s.sessionManager.getCwd(),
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
		ws.on("close", () => { stopTermStreams(ws);
	stopBrowserStreams(ws); clients.delete(ws); });
		ws.on("error", () => { stopTermStreams(ws);
	stopBrowserStreams(ws); clients.delete(ws); });
		// keepalive liveness flag (reaped by the ping interval below)
		(ws as any).lastPongAt = Date.now();
		// Native clients may be receiving a large history frame over a slow mobile link.
		(ws as any).pongTimeoutMs = req.headers["x-pi-mobile-transport"] === "android-service" ? 300000 : 60000;
		ws.on("pong", () => { (ws as any).lastPongAt = Date.now(); });
	ws.on("message", async (raw) => {
		let msg: any;
		try { msg = JSON.parse(String(raw)); } catch { return; }
		if (!msg || typeof msg !== "object") return;
		if (handoff.frozen) return ws.send(JSON.stringify({type:"error",message:"正在切换后端，请稍后重试"}));
		const requestId = typeof msg.requestId === "string" && msg.requestId.length <= 120 ? msg.requestId : undefined;
		// P2: 入站消息先把全局别名重指到该连接查看的会话, 后续 handler 读别名即正确。
		const vk = (ws as any).viewedKey as string | undefined;
		if (vk && vk !== viewedKey && sessions.has(vk)) setViewed(vk);
		// 该连接查看的是哪个容器会话（undefined 表示本机）。容器名从 sessionFile "container:<name>" 解析。
		const vkContainer = vk ? containerNameOf(vk) : undefined;
		handoff.operations++;
		try {
			if (vkContainer && !CONTAINER_ALLOWED.has(msg.type)) {
				if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "error", sessionFile: vk, message: "开发容器会话暂不支持这个操作" }));
				return;
			}
			if (/^(terminal-|shell-|terminals$)/.test(msg.type) && !vkContainer &&
				(!vk || !sessions.has(vk) || (msg.sessionFile && msg.sessionFile !== vk))) throw new Error("终端会话不匹配，请重新打开");
			switch (msg.type) {
				case "hello": {
					// Container chats answer their own hello; host payloads must never leak a host session here.
					if (vkContainer) {
						try {
							const payload = await containerHello(vkContainer);
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
						} catch (error) {
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "error", sessionFile: vk, message: error instanceof Error ? error.message : String(error) }));
						}
						break;
					}
					// Serialize with open/teardown: an async helloPayload captured
					// across a concurrent close would deliver a stale open=true
					// hello that yanks the client back into the chat screen.
					// msg.historyVersion: 客户端缓存指纹, 命中则省略完整 history。
					const payload = await withExclusive(() => helloPayload(msg.historyVersion, pagedHistory, vk));
					if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
					break;
				}
				case "refresh": {
					if (vkContainer) {
						try {
							const payload = await containerHello(vkContainer);
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
						} catch (error) {
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "error", requestId, message: "刷新失败:" + (error instanceof Error ? error.message : String(error)) }));
						}
						break;
					}
					// Re-read the session file from disk: SessionManager keeps its
				// entries in memory after open, so external writes (TUI on the same
			// machine, compaction rewrites, manual edits) are invisible until the
			// file is re-opened. Same semantics as the TUI's footer refresh icon.
					const file = session?.sessionFile;
					const dir = cwd;
					if (!session || !file || !dir) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					if (session.isStreaming || viewedCollab()?.ui.pendingCount || handoff.owns(session)) { ws.send(JSON.stringify({ type: "error", requestId, message: "请先结束当前任务或回答待处理的问题" })); break; }
					try {
						const payload = await withExclusive(async () => { setViewed(file); await teardown(); await openSession(dir, file); (ws as any).viewedKey = file; return helloPayload(undefined, pagedHistory, file); });
						if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", requestId, message: "刷新失败:" + (e instanceof Error ? e.message : String(e)) }));
					}
					break;
				}
				case "question-open": {
					const entry = vk ? sessions.get(vk) : undefined;
					if (!entry?.collab || msg.sessionFile !== vk || typeof msg.id !== "string") {
						throw new Error("问题与当前会话不匹配，请重新打开");
					}
					const { ui, collaboration } = entry.collab;
					if (handoff.owns(entry.session) || entry.session.isCompacting || ui.pendingCount || !collaboration.canWake) {
						throw new Error("请先处理当前对话框，或等待会话切换结束");
					}
					if (!ui.backgroundQuestions.some(question => question.id === msg.id)) {
						ws.send(JSON.stringify({ type: "questions-state", sessionFile: vk, questions: ui.backgroundQuestions }));
						throw new Error("问题已处理或不在当前会话");
					}
					generations.end(entry.session);
					await collaboration.openQuestions(msg.id);
					break;
				}
				case "ideas-get":
				case "ideas-save": {
					const key = vk ?? (typeof msg.sessionFile === "string" ? msg.sessionFile : undefined);
					if (!key || key !== msg.sessionFile || !requestId) throw new Error("灵感会话不匹配");
					// 池属于目录，不需要会话在内存里：直接打开 #/ideas 或刷新那一页时它并未打开。
					// 依次退到注册表记录与会话文件头；没有会话实例时只认同机会话目录里的文件。
					const entry = sessions.get(key);
					const ownedBy = entry?.cwd ?? registry.list().find(record => record.file === key)?.cwd;
					const fromFile = ownedBy ?? sessionCwd(key);
					if (!fromFile) throw new Error("找不到这个会话所在的目录");
					if (!ownedBy && !path.resolve(key).startsWith(path.resolve(path.join(getAgentDir(), "sessions")) + path.sep)) {
						throw new Error("灵感会话不匹配");
					}
					const cwd = typeof msg.cwd === "string" ? msg.cwd : "";
					if (!cwd || path.resolve(cwd) !== path.resolve(fromFile)) throw new Error("灵感目录与会话不匹配");
					try {
						const saving = msg.type === "ideas-save";
						const change = saving ? msg.change : undefined;
						const snapshot = saving
							? saveIdeas(cwd, change?.items ?? [], change?.revision)
							: readIdeas(cwd);
						// key 而不是 vk：没有打开会话时（直接进灵感页）vk 是空的，帧会被前端协议拒收。
						ws.send(JSON.stringify({ type: "ideas-result", cwd, sessionFile: key, requestId, snapshot }));
						if (saving) sendToViewing(key, { type: "ideas-changed", cwd, sessionFile: key, revision: snapshot.revision });
					} catch (error) {
						ws.send(JSON.stringify({ type: "ideas-result", cwd, sessionFile: key, requestId, error: error instanceof Error ? error.message : "暂时无法同步灵感" }));
					}
					break;
				}
				case "task-mode": {
					const entry = vk ? sessions.get(vk) : undefined;
					if (!entry?.collab || vk !== msg.sessionFile || typeof msg.enabled !== "boolean")
						throw new Error("任务模式需要当前会话和开关状态");
					if (handoff.owns(entry.session) || entry.session.isCompacting) throw new Error("会话正在切换或压缩，请稍后重试");
					if (msg.enabled && entry.collab.pendingExecution) throw new Error("请在会话菜单处理已批准任务");
					entry.collab.checklist.setTaskMode(entry.session, msg.enabled);
					break;
				}
				case "task-export": {
					const entry = vk ? sessions.get(vk) : undefined;
					if (!entry?.collab || vk !== msg.sessionFile || !requestId) throw new Error("任务会话不匹配，请重新打开");
					const snapshot = entry.collab.checklist.phoneSnapshot();
					const stamp = new Date().toISOString().slice(0, 10);
					ws.send(JSON.stringify({
						type: "task-export-result", sessionFile: vk, requestId,
						filename: `pi-mobile-tasks-${stamp}.md`,
						content: exportMarkdown(snapshot.project, snapshot.book ?? undefined),
					}));
					break;
				}
				case "task-edit":
				case "task-import": {
					const entry = vk ? sessions.get(vk) : undefined;
					if (!entry?.collab || vk !== msg.sessionFile || !requestId) throw new Error("任务会话不匹配，请重新打开");
					const board = entry.collab.checklist;
					let error: string | undefined;
					try {
						if (handoff.owns(entry.session) || entry.session.isCompacting) throw new Error("会话正在切换或压缩，请稍后重试");
						if (msg.type === "task-import") {
							if (board.snapshot().revision !== msg.revision) throw new Error("清单已变化，请重新导入");
							const source = fs.readFileSync(path.join(WORKSPACE, "docs", "requirements.md"), "utf8");
							entry.collab.ui.notify(board.importProject(entry.session, source));
						} else await board.edit(entry.session, msg.revision, msg.edit);
					} catch (e) {
						error = e instanceof Error ? e.message : String(e);
					}
					ws.send(JSON.stringify({ type: "task-result", sessionFile: vk, requestId, error, board: board.phoneSnapshot() }));
					break;
				}
				case "prompt-status":
				case "prompt": {
					const promptContainer = vkContainer ?? (typeof msg.sessionFile === "string" ? containerNameOf(msg.sessionFile) : undefined);
					if (promptContainer) {
						const messageId = typeof msg.messageId === "string" ? msg.messageId : undefined;
						const reply = (status: string) => {
							if (messageId && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "prompt-receipt", sessionFile: vk, messageId, status }));
						};
						if (msg.type === "prompt-status") { reply("saved"); break; }
						const text = String(msg.text ?? "").trim();
						if (!text) break;
						try {
							await container(promptContainer).prompt(text);
							if (messageId) reply("saved");
							else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "user_prompt", sessionFile: vk, text }));
						} catch (error) {
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "error", sessionFile: vk, message: error instanceof Error ? error.message : String(error) }));
						}
						break;
					}
					if (!session) return ws.send(JSON.stringify({ type: "error", message: "No session open" }));
					const owner = session.sessionFile ? sessions.get(session.sessionFile) : undefined;
					if (!owner || (vk && vk !== session.sessionFile)) throw new Error("请重新打开原会话");
					// 用户发来新消息＝接管：取消还挂着的交接/暂停恢复。以前只有"停止"会清，
					// 用户中途发言会让旧的更新请求永远占着，后面再发起更新都被拒（An update is already in progress）。
					if (msg.type === "prompt" && handoff.owns(session)) handoff.cancelResume(session);
					const messageId: unknown = msg.messageId;
					const report = () => {
						if (typeof messageId === "string" && ws.readyState === WebSocket.OPEN)
							ws.send(JSON.stringify({ type: "prompt-receipt", sessionFile: vk, messageId, status: owner.queue.status(messageId) }));
					};
					if (messageId !== undefined || msg.type === "prompt-status") {
						if (!vk || msg.sessionFile !== vk || typeof messageId !== "string" || !/^[a-f0-9]{32}$/.test(messageId))
							throw new Error("消息编号或会话不匹配");
						// Check before writing any attachments or yielding to another socket.
						if (msg.type === "prompt-status" || owner.queue.status(messageId) !== "missing") {
							report();
							break;
						}
						if (msg.bang || /^[!/]/.test(String(msg.text).trimStart())) throw new Error("命令不支持消息重试");
					}
					if (owner.queue.busy) throw new Error("队列正在恢复，稍后再发送");
					const text = String(msg.text ?? "");
					if (!msg.bang && !msg.files?.length && /^\/tasks(?:\s|$)/.test(text.trim())) {
						const collab = owner.collab;
						if (!collab || !session.isIdle || collab.ui.pendingCount || handoff.owns(session)) {
							throw new Error("请在会话空闲且无待答问题时管理任务");
						}
						if (text.trim() === "/tasks import") {
							const source = fs.readFileSync(path.join(WORKSPACE, "docs", "requirements.md"), "utf8");
							collab.ui.notify(collab.checklist.importProject(session, source));
						} else if (text.trim() === "/tasks") {
							await collab.checklist.review(session, collab.ui);
						} else throw new Error("使用 /tasks 查看清单，或 /tasks import 导入项目需求");
						break;
					}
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
							await withExclusive(async () => { await owner.session.reload(); });
							broadcast({ type: "reload_done" });
						} catch (e) {
							broadcast({ type: "error", message: "重载失败: " + (e instanceof Error ? e.message : String(e)) });
						}
						break;
					}
					// ---- 文件上传: 落盘 <cwd>/uploads/, 图片另建 ImageContent 喂视觉模型, 非图片附注让 AI 用 read 读 ----
					const uploads = rawFiles.length > 0 && cwd ? storeQueueUploads(cwd, rawFiles) : { files: [], images: [], notes: "" };
					const uploadNotes = uploads.notes;
					const images = uploads.images;
					const queueFiles = uploads.files;
					// 附注只喂给 AI(会话日志); 广播仍发原始 text, 客户端渲染用户真正输入的内容。
					const finalText = text.trim()
						? text + uploadNotes
						: (uploadNotes.trim() || (images.length > 0 ? "（用户上传了图片，请查看）" : ""));
					if (!finalText.trim()) break;
					const streaming = session.isStreaming;
					const behavior = streaming ? (msg.queue === "followUp" ? "followUp" : "steer") : undefined;
					if (typeof messageId === "string") {
						let confirmed = false;
						try {
							await owner.queue.prompt(text, finalText, queueFiles, images, behavior, messageId, () => {
								confirmed = true;
								report();
							});
						} finally {
							if (!confirmed) report();
						}
						break;
					}
					broadcast({ type: "user_prompt", sessionFile:session.sessionFile, text, queued: behavior });
					try {
						await owner.queue.prompt(text, finalText, queueFiles, images, behavior);
					} catch (e) {
						broadcast({ type: "error", message: e instanceof Error ? e.message : String(e) });
					}
					break;
				}
				case "queue-edit":
				case "queue-delete":
				case "queue-send": {
					if (!session) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const owner = session.sessionFile ? sessions.get(session.sessionFile) : undefined;
					if (!owner || (vk && vk !== session.sessionFile)) throw new Error("请重新打开原会话");
					if (handoff.owns(session)) throw new Error("正在切换后端，稍后再试");
					if (msg.type === "queue-edit") {
						await owner.queue.editPending(String(msg.id ?? ""), String(msg.text ?? ""), { keep: msg.keep, files: msg.files });
						break;
					}
					if (msg.type === "queue-delete") {
						await owner.queue.deletePending(String(msg.id ?? ""));
						break;
					}
					if (!(await owner.queue.sendHead())) throw new Error("没有可发送的排队消息");
					break;
				}
				case "abort": {
					if (vkContainer) { await container(vkContainer).abort().catch(() => {}); break; }
					if (session) {
						generations.end(session);
						handoff.cancelResume(session);
						if (session.isIdle && session.sessionFile) sessions.get(session.sessionFile)?.queue.hold();
					}
					viewedCollab()?.checklist.pause();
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
					if (vkContainer) {
						void container(vkContainer).compact().catch((e) => broadcast({ type: "error", message: "容器压缩失败: " + (e instanceof Error ? e.message : String(e)) }));
						break;
					}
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
					if (vkContainer) {
						const models = await container(vkContainer).availableModels().catch(() => [] as unknown[]);
						if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "models", models }));
						break;
					}
					const key = vk;
					const models = await withExclusive(async () => availableModels(await syncModelSelection(key)));
					if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "models", models }));
					break;
				}
				case "extension-ui-response": {
					// The phone's answer to a container Pi's extension UI request (question/input/confirm).
					if (vkContainer) {
						const requestId = typeof msg.id === "string" ? msg.id : "";
						if (!requestId) break;
						const response: { value?: string; confirmed?: boolean; cancelled?: boolean } = {};
						if (msg.cancelled === true) response.cancelled = true;
						else if (typeof msg.confirmed === "boolean") response.confirmed = msg.confirmed;
						else response.value = typeof msg.value === "string" ? msg.value : "";
						void container(vkContainer).extensionUiResponse(requestId, response);
						break;
					}
					break;
				}
				case "task-run": {
					// Container task run: the phone controls the run state, stored in the container's own volume.
					if (!vkContainer) break;
					const change = msg.change as { kind?: string } | undefined;
					if (!change) break;
					try {
						if (change.kind === "start") await container(vkContainer).setTaskRun("running");
						else if (change.kind === "pause") await container(vkContainer).setTaskRun("paused");
						else if (change.kind === "cancel") await container(vkContainer).setTaskRun("cancelled");
						await broadcastContainerState(vkContainer);
					} catch (e) {
						if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "error", sessionFile: vk, message: "容器任务运行失败: " + (e instanceof Error ? e.message : String(e)) }));
					}
					break;
				}
				case "model": {
					if (vkContainer) {
						if (!msg.provider || !msg.id) break;
						try {
							await container(vkContainer).setModel(String(msg.provider), String(msg.id));
							await container(vkContainer).state(); // refresh the local model cache from the container Pi
							await broadcastContainerState(vkContainer);
						} catch (e) { ws.send(JSON.stringify({ type: "error", message: "容器切模型失败: " + (e instanceof Error ? e.message : String(e)) })); }
						break;
					}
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
						entry.collab?.noteSelection();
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
					if (vkContainer) {
						if (!msg.level) break;
						try {
							await container(vkContainer).setThinkingLevel(String(msg.level));
							await container(vkContainer).state(); // refresh the local thinkingLevel cache from the container Pi
							await broadcastContainerState(vkContainer);
						} catch (e) { ws.send(JSON.stringify({ type: "error", message: "容器切思考档失败: " + (e instanceof Error ? e.message : String(e)) })); }
						break;
					}
					if (!session) break;
					session.setThinkingLevel(msg.level);
					viewedCollab()?.noteSelection(undefined, msg.level as ThinkingLevel);
					broadcast({ type: "state", ...(await state()) });
					break;
				}
				case "new-session": {
					const target = typeof msg.cwd === "string" && msg.cwd ? msg.cwd : cwd;
					if (!target) { ws.send(JSON.stringify({ type:"error", requestId, message:"cwd required" })); break; }
					const payload = await withExclusive(async () => {
						const key = await openSession(target, undefined, "new");
						stopTermStreams(ws);
	stopBrowserStreams(ws);
						(ws as any).viewedKey = key;
						return requestId ? helloPayload(undefined, pagedHistory, key) : undefined;
					});
					if (payload && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
					break;
				}
				case "close": {
					if (vkContainer) {
						container(vkContainer).stop();
						for (const client of clients) {
							if ((client as WebSocket & { viewedKey?: string }).viewedKey !== vk) continue;
							(client as unknown as { viewedKey?: string }).viewedKey = undefined;
							client.send(JSON.stringify({ type: "closed", sessionFile: vk, requestId }));
						}
						break;
					}
					const key = vk ?? viewedKey;
					stopTermStreams(ws);
	stopBrowserStreams(ws);
					await withExclusive(async () => { if (key && sessions.has(key)) { setViewed(key); await teardown(); } });
					if (requestId && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type:"closed", sessionFile:key, requestId }));
					break;
				}
				case "open": {
					const openContainer = containerNameOf(typeof msg.cwd === "string" ? msg.cwd : "");
					if (openContainer) {
						try {
							(ws as WebSocket & { viewedKey?: string }).viewedKey = `container:${openContainer}`;
							setViewed(undefined);
							const payload = await containerHello(openContainer);
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ...payload, requestId }));
						} catch (error) {
							if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "error", requestId, message: error instanceof Error ? error.message : String(error) }));
						}
						break;
					}
					if (!msg.cwd) return ws.send(JSON.stringify({ type: "error", message: "cwd required" }));
					const payload = await withExclusive(async () => {
						const key = await openSession(msg.cwd, msg.sessionFile);
						if (key !== (ws as WebSocket & {viewedKey?:string}).viewedKey) stopTermStreams(ws);
	stopBrowserStreams(ws);
						(ws as WebSocket & {viewedKey?:string}).viewedKey = key;
						return helloPayload(undefined, pagedHistory, key);
					});
					if (ws.readyState === WebSocket.OPEN) {
						ws.send(JSON.stringify({ ...payload, requestId }));
						const file = (ws as WebSocket & {viewedKey?:string}).viewedKey;
						const entry = file ? sessions.get(file) : undefined;
						entry?.collab?.ui.replay((type, data) => ws.send(JSON.stringify({type,...data,sessionFile:file})));
						if (entry?.collab?.terminalLost) ws.send(JSON.stringify({type:"error", sessionFile:file, message:interrupted}));
						if (entry) void offerQueue(entry);
					}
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
						if (e.collab?.ui.answer(String(msg.id), msg.value, msg.type)) { resolved = true; break; }
					}
					if (!resolved) ws.send(JSON.stringify({ type: "error", message: "对话框不存在或已超时" }));
					break;
				}
				case "ui-batch-answer": {
					let resolved = false;
					for (const [key, e] of sessions) {
						if (typeof msg.sessionFile === "string" && key !== msg.sessionFile) continue;
						if (e.collab?.ui.answer(String(msg.id), { answers: msg.answers }, msg.type)) { resolved = true; break; }
					}
					if (!resolved) ws.send(JSON.stringify({ type: "error", message: "对话框不存在或已超时" }));
					break;
				}
				case "ui-question-answer": {
					// 新问答接口: 回传 QuestionAnswer(带 status/deferred/draft)。
					let resolved = false;
					for (const [key,e] of sessions) {
						if (typeof msg.sessionFile === "string" && key !== msg.sessionFile) continue;
						if (e.collab?.ui.answer(String(msg.id), msg.answer, msg.type)) { resolved = true; break; }
					}
					if (!resolved) ws.send(JSON.stringify({ type: "error", message: "对话框不存在或已超时" }));
					break;
				}
				// ---- 持久终端管理(terminal.*) ----
				case "terminal-close":
				case "shell-stop": { // shell-stop 是旧名别名
					if (vkContainer) {
						const r = await containerTerm(vkContainer).closeTerminal(String(msg.id ?? ""));
						ws.send(JSON.stringify({ type: "terminal-result", ...r }));
						break;
					}
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = await collab.closeTerminal(String(msg.id ?? ""));
					ws.send(JSON.stringify({ type: "terminal-result", ...r }));
					break;
				}
				case "terminal-interrupt": {
					if (vkContainer) {
						const r = await containerTerm(vkContainer).interruptTerminal(String(msg.id ?? ""));
						ws.send(JSON.stringify({ type: "terminal-result", ...r }));
						break;
					}
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = await collab.interruptTerminal(String(msg.id ?? ""));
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
					const subContainer = sessionFile ? containerNameOf(sessionFile) : undefined;
					const collab = !subContainer && sessionFile ? sessions.get(sessionFile)?.collab : undefined;
					const preview = subContainer
						? (id: string) => containerTerm(subContainer).previewTerminal(id)
						: (collab ? (id: string) => collab.previewTerminal(id) : undefined);
					const sub = { previous: "", timer: null as ReturnType<typeof setInterval> | null };
					let reading = false;
					let first = true;
					const tick = async () => {
						if (!preview || reading || ws.readyState !== WebSocket.OPEN) return;
						reading = true;
						const r = await preview(id);
						reading = false;
						if (subs.get(id) !== sub || ws.readyState !== WebSocket.OPEN) return;
						if (!r.ok || r.text === undefined) {
							if (sub.timer) clearInterval(sub.timer);
							subs.delete(id);
							ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
							return;
						}
						const text = r.text;
						if (!first && text === sub.previous) return;
						const reset = first || !text.startsWith(sub.previous);
						first = false;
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
					void tick();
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
					if (vkContainer) {
						const r = await containerTerm(vkContainer).writeTerminal(String(msg.id ?? ""), String(msg.data ?? ""));
						if (!r.ok) ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
						break;
					}
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = await collab.writeTerminal(String(msg.id ?? ""), String(msg.data ?? ""));
					if (!r.ok) ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
					break;
				}
				case "terminal-signal": {
					if (vkContainer) {
						if (String(msg.signal ?? "SIGINT").toUpperCase() === "SIGINT") {
							const r = await containerTerm(vkContainer).interruptTerminal(String(msg.id ?? ""));
							if (!r.ok) ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
						}
						break;
					}
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					if (String(msg.signal ?? "SIGINT").toUpperCase() === "SIGINT") {
						const r = await collab.interruptTerminal(String(msg.id ?? ""));
						if (!r.ok) ws.send(JSON.stringify({ type: "terminal-result", ok: false, error: r.error }));
					}
					break;
				}
				case "terminal-view":
				case "shell-view": { // shell-view 是旧名别名
					if (vkContainer) {
						const r = await containerTerm(vkContainer).previewTerminal(String(msg.id ?? ""));
						if (r.ok) ws.send(JSON.stringify({ type: "terminal-output", sessionFile: vk, ok: true, output: r.text, state: r.state, commandState: r.commandState, exitCode: r.exitCode, command: r.command }));
						else ws.send(JSON.stringify({ type: "error", message: r.error ?? "Unknown terminal" }));
						break;
					}
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = await collab.getTerminalOutput(String(msg.id ?? ""));
					if (r.ok) ws.send(JSON.stringify({ type: "terminal-output", sessionFile: vk, ...r }));
					else ws.send(JSON.stringify({ type: "error", message: r.error ?? "Unknown terminal" }));
					break;
				}
				case "terminals":
				case "shell-tasks": { // shell-tasks 是旧名别名
					if (vkContainer) {
						const terminals = containerTerm(vkContainer).list().map(t => ({
							id: t.id, name: t.name, description: t.description, cwd: vk,
							state: t.state, commandState: t.command?.state, command: t.command?.command,
							exitCode: t.command?.state === "finished" ? t.command.exitCode : t.state === "exited" ? t.exitCode : undefined,
							signal: undefined, startedAt: Date.now(),
						}));
						ws.send(JSON.stringify({ type: "terminals", sessionFile: vk, terminals }));
						break;
					}
					viewedCollab()?.pushTasks();
					break;
				}
				case "terminal-start":
				case "shell-start": { // shell-start 是旧名别名
					if (vkContainer) {
						const r = await containerTerm(vkContainer).startTask(
							String(msg.name ?? ""),
							String(msg.description ?? ""),
							String(msg.command ?? ""),
						);
						ws.send(JSON.stringify({ type: "terminal-start-result", ...r }));
						if (r.ok) {
							const terminals = containerTerm(vkContainer).list().map(t => ({
								id: t.id, name: t.name, description: t.description, cwd: vk,
								state: t.state, commandState: t.command?.state, command: t.command?.command,
								exitCode: t.command?.state === "finished" ? t.command.exitCode : t.state === "exited" ? t.exitCode : undefined,
								signal: undefined, startedAt: Date.now(),
							}));
							ws.send(JSON.stringify({ type: "terminals", sessionFile: vk, terminals }));
						}
						break;
					}
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					if (session) generations.end(session);
					const r = await collab.startTask(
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
						await collab.togglePlanMode(); // 内部推送 plan-state
					} catch (e) {
						ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
					}
					break;
				}
				case "browsers": {
					if (vkContainer) { ws.send(JSON.stringify({ type: "error", message: "容器会话不使用宿主浏览器" })); break; }
					viewedCollab()?.pushBrowser();
					break;
				}
				case "browser-subscribe": {
					if (vkContainer) break;
					if (!wsBrowserStreams.has(ws)) wsBrowserStreams.set(ws, new Map());
					const subs = wsBrowserStreams.get(ws)!;
					if (subs.has("frame")) break;
					const collabAtSub = viewedCollab();
					if (!collabAtSub) break;
					let sending = false;
					const tick = async () => {
						if (sending || ws.readyState !== WebSocket.OPEN || !subs.has("frame")) return;
						sending = true;
						try {
							const data = await collabAtSub.browserFrame();
							if (data && ws.readyState === WebSocket.OPEN && subs.has("frame"))
								ws.send(JSON.stringify({ type: "browser-frame", sessionFile: vk, data }));
						} finally { sending = false; }
					};
					const timer = setInterval(() => void tick(), 500);
					subs.set("frame", timer);
					void tick();
					break;
				}
				case "browser-unsubscribe": {
					const subs = wsBrowserStreams.get(ws);
					if (subs?.has("frame")) { clearInterval(subs.get("frame")); subs.delete("frame"); }
					break;
				}
				case "browser-takeover":
				case "browser-release": {
					const collab = viewedCollab();
					if (!collab || vkContainer) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const clientId = wsClientIds.get(ws) ?? wsClientIds.set(ws, crypto.randomUUID()).get(ws)!;
					const r = msg.type === "browser-takeover" ? collab.browserTakeover(clientId) : collab.browserRelease(clientId);
					ws.send(JSON.stringify({ type: "browser-result", ok: r.ok, error: r.error }));
					break;
				}
				case "browser-input": {
					const collab = viewedCollab();
					if (!collab || vkContainer) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const clientId = wsClientIds.get(ws) ?? wsClientIds.set(ws, crypto.randomUUID()).get(ws)!;
					const r = await collab.browserInput(clientId, {
						kind: String(msg.kind ?? ""), x: Number(msg.x), y: Number(msg.y),
						dx: Number(msg.dx ?? 0), dy: Number(msg.dy ?? 0),
						text: msg.text !== undefined ? String(msg.text) : undefined,
						key: msg.key !== undefined ? String(msg.key) : undefined,
					});
					if (!r.ok) ws.send(JSON.stringify({ type: "browser-result", ok: false, error: r.error }));
					break;
				}
				case "browser-activate": {
					const collab = viewedCollab();
					if (!collab || vkContainer) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					const r = collab.browserActivate(String(msg.id ?? ""));
					if (!r.ok) ws.send(JSON.stringify({ type: "browser-result", ok: false, error: r.error }));
					break;
				}
				case "plan-review": {
					const collab = viewedCollab();
					if (!collab) { ws.send(JSON.stringify({ type: "error", message: "No session open" })); break; }
					if (session) generations.end(session);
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
		} finally { handoff.operations--; }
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
		if (e.session.isStreaming || e.queue.busy || e.queue.failed || e.collab?.ui.pendingCount || e.collab?.active || handoff.owns(e.session)) continue;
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

const socket = handoff.managed ? process.env.PI_MOBILE_SOCKET : undefined;

async function restoreTerminal(owner: Owner) {
	if (!fs.existsSync(owner.file)) {
		// The session is gone, so nothing can be restored: drop the dead manifest and socket
		// instead of failing every later update on a terminal nobody can attach to.
		const stale = endpoint(path.dirname(socket!), owner.file);
		fs.rmSync(`${stale}.json`, { force: true });
		fs.rmSync(stale, { force: true });
		return;
	}
	const manager = SessionManager.open(owner.file);
	if (manager.getSessionId() !== owner.sessionId || manager.getCwd() !== owner.cwd ||
		(owner.anchor && !manager.getBranch().some(entry => entry.id === owner.anchor))) throw new Error("终端会话分支已变化");
	if (!sessions.has(owner.file)) await openSession(owner.cwd, owner.file, "background");
	const collab = sessions.get(owner.file)?.collab;
	if (!collab || collab.terminalLost) throw new Error("未能接回原终端");
}

handoff.listen({
	async probe() {
		if (!server.listening) await new Promise<void>((resolve, reject) => {
			server.once("listening", resolve);
			server.once("error", reject);
		});
		await availableModels(await getRuntime());
		const files = generations.pending();
		const terminals = owners(path.dirname(socket!));
		const known = registry.list().filter((record) => !sessions.has(record.file));
		// Queue ahead of phone reconnects, but probe must return before the guardian can promote us.
		if (files.length || terminals.length || known.length) void withExclusive(async () => {
			if (!await handoff.confirmColdStart()) return;
			// Recovery first: reopening sessions must not change which records are claimed or in what order.
			await generations.recover(files, prepareGeneration, (session, point, text) => handoff.recover(session, point, text));
			for (const owner of terminals) {
				try { await restoreTerminal(owner); } catch { console.error("终端会话未能自动恢复，请核对状态"); }
			}
			for (const record of known.slice(0, 8)) {
				if (sessions.has(record.file)) continue;
				if (!fs.existsSync(record.file)) { registry.remove(record.file); continue; }
				try { await openSession(record.cwd, record.file, "background"); }
				catch { registry.remove(record.file); }
			}
		});
	},
	/** Called once when a switch starts: an idle plan review is dropped and re-offered after the switch. */
	release() {
		for (const entry of sessions.values()) {
			if (!entry.collab?.ui.pendingCount) continue;
			entry.collab.collaboration.suspendReview();
			if (entry.collab.ui.releasePlanReviews()) entry.collab.ui.notify("更新后会重新打开计划审阅", "info");
			// 待答问题不受影响：不记录成回答，切换后从待办里接着答。
			if (entry.collab.ui.releaseQuestions()) entry.collab.ui.notify("待答问题已保留，更新后可继续回答", "info");
		}
	},
	async restoreTerminals() {
		for (const owner of owners(path.dirname(socket!))) await restoreTerminal(owner);
	},
	activated() {
		for (const entry of sessions.values()) entry.collab?.activate();
	},
	blockers(generating) {
		// These reasons are also visible in other sessions and supervisor logs. Never include titles or tool input.
		const reasons = new Set<string>();
		for (const [key, entry] of sessions) {
			const { session, queue, collab } = entry;
			if (queue.failed) reasons.add("排队消息保存失败");
			if (queue.busy) reasons.add("正在恢复排队消息");
			if (collab && !collab.canTransferTerminals) reasons.add("终端尚未就绪或会话未保存");
			if (session.isBashRunning) reasons.add("仍有命令在运行");
			if (collab?.ui.pendingCount) reasons.add("仍有待回答问题或审批对话框");
			else if (session.isCompacting || entry.compacting) reasons.add("正在压缩会话");
			else if (running.has(key) || !session.isIdle) {
				if (queue.canTransfer && !queue.held && queue.count === session.pendingMessageCount &&
					!session.hasPendingBashMessages && handoff.canPauseGeneration(session)) generating.push(session);
				else reasons.add("有会话仍在生成或执行工具，尚未到达安全暂停点");
			}
		}
		return reasons.size ? [...reasons].join("；") : undefined;
	},
	notify(session, message) {
		const entry = session.sessionFile ? sessions.get(session.sessionFile) : undefined;
		if (entry?.session === session) entry.collab?.ui.notify(message);
	},
	queue(file) {
		const entry = sessions.get(file);
		// A queue that cannot move safely never holds up an update; it just stays out of the checkpoint.
		if (!entry || !entry.queue.canTransfer || entry.queue.held) return undefined;
		// 交接挂起时 Pi 队列已清空（pendingMessageCount 0），但消息还在 pending 里，要带走。
		if (entry.queue.detachedForHandoff) return entry.queue.count ? entry.queue.ids : undefined;
		if (entry.queue.count !== entry.session.pendingMessageCount) return undefined;
		return entry.queue.ids;
	},
	async restore(point) {
		if (SessionManager.open(point.file).getLeafId() !== point.leaf) throw new Error("Session history changed");
		const key = await openSession(point.cwd, point.file);
		const entry = sessions.get(key);
		if (!entry?.collab || !entry.session.model || entry.session.model.provider !== point.provider || entry.session.model.id !== point.model) {
			throw new Error("Unable to restore the original session model and collaboration");
		}
		const ids = entry.queue.ids;
		const carried = point.queue;
		const matches = !!carried && carried.length === ids.length && ids.every((id, i) => id === carried[i]);
		// 先不往 Pi 队列里塞：续跑那一轮一开始就把 steering 抽出来，会插到"继续未完成工作"前面。
		// 等那一轮结束（agent_settled）再 activateCarriedQueue 接续。
		if (ids.length && matches) entry.activateQueueAfterResume = true;
		return entry.session;
	},
});
server.listen(socket ? {path:socket} : {port:PORT,host:HOST}, () => {
	const ifaces = Object.values(os.networkInterfaces()).flat().filter(i => i !== undefined).filter(i => i.family === "IPv4" && !i.internal);
	const line = (s: string) => console.log(s);
	line("┌────────────────────────────────────────────────────────");
	line("│  pi mobile server");
	line("└────────────────────────────────────────────────────────");
	line(`  local:    http://127.0.0.1:${PORT}/`);
	for (const i of ifaces) line(`  lan:      http://${i.address}:${PORT}/`);
	if (!NO_AUTH && !socket) line(`  token:    ${TOKEN}   (saved in ~/.pi-mobile/token)`);
	line("");
	startCodex();
	if (process.env.PI_OFFLINE !== "1" && process.env.PI_MOBILE_OPENCODE_AUTO !== "0") {
		const auto = startOpenCodeAutoRefresh();
		line(`  quota:    OpenCode 额度每 ${Math.round(auto.intervalMs / 1000)} 秒自动刷新`);
	} else {
		line("  quota:    OpenCode 自动刷新已关闭");
	}
	line("  Phone (on the same network / via Windows host):");
	if (!socket) line(`    open http://<windows-host-ip>:${PORT}/?token=${TOKEN}`);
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

// 容器终端是 server 的子进程（docker exec）；server 退出时主动清理，避免残留。
process.on("exit", () => { for (const term of containerTerminals.values()) { try { term.closeAll(); } catch { /* 退出中 */ } } });
