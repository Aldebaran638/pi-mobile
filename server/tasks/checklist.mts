// One branch-local requirement tree for the phone, model and execution loop.
import fs from "node:fs";
import path from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { ThinkingLevel } from "../agent/pi.mts";
import type { AgentSession } from "../agent/pi.mts";
import type { ToolUseAction } from "../agent/pi.mts";
import type { MobileUIContext } from "../agent/ui-bridge.mts";
import { Control, RunKey, TaskRun } from "./task-run.mts";
import { Book, verdict } from "./task-book.mts";
import { backupTasks, reconcile, recordChanges, type History, type Review } from "./task-history.mts";
import { chatGuidance, savedPlan } from "../agent/plan-draft.mts";
import { TASK_ASK_GOAL, TASK_BLOCKERS, TASK_MODE_OFF, TASK_MODE_ON_IDLE, TASK_MODE_ON_RUNNING, TASK_STEPS, TASK_VERIFY } from "../prompts/prompt-defaults.mts";
import { mergeTasks } from "./task-merge.mts";
import {
	projectTaskContext,
	rowDigests,
	taskContextDigest,
	parseTaskContextTag,
	TASK_CONTEXT_STATE,
	TASK_CONTEXT_TYPE,
	type TaskContextBaseline,
	type TaskContextState,
} from "./task-context.mts";
import { stallLimitFrom } from "./task-stall.mts";
import {
	Checks,
	available,
	appendTasks,
	applyStatusBatch,
	editTasks,
	Id,
	Links,
	validateTree,
	Notes,
	Project,
	protectedGroup,
	type Requirements,
	Status,
	TaskEdit,
	Text,
} from "./task-edit.mts";

const TASKS = "mobile-checklist";
const StepItem = Type.Object(
	{ text: Text, status: Status, group: Type.Optional(Text), parent: Type.Optional(Id), ...Notes },
	{ additionalProperties: false },
);
const Steps = Type.Object({ items: Type.Array(StepItem, { maxItems: 40 }) }, { additionalProperties: false });
// One flat object instead of a union: the model sees every field at once, and a wrong shape is
// answered by the entry-point errors below instead of by whichever union branch typebox tried first.
// Status is optional: without it the call records result/next and leaves the state alone.
const Params = Type.Object(
	{
		read: Type.Optional(
			Type.Union([
				Type.Literal(true),
				Type.Object({ ids: Type.Array(Id, { minItems: 1, maxItems: 200 }) }, { additionalProperties: false }),
				Type.Object({ full: Type.Literal(true) }, { additionalProperties: false }),
			]),
		),
		ids: Type.Optional(Type.Array(Id, { minItems: 1, maxItems: 200, description: "Task ids. For a single task use {ids:[id]} or the {id,...} shorthand; batch ids only record progress (never checks)." })),
		// Single-task shorthand; kept in schema so a valid {id,status,...} call does not bounce.
		id: Type.Optional(Type.String({ pattern: "^[A-Z][0-9]{2,}$", description: "Single task shorthand for ids:[id]; do not pass together with ids." })),
		status: Type.Optional(Status),
		checks: Type.Optional(Checks),
		items: Type.Optional(Type.Array(StepItem, { maxItems: 40 })),
		list: Type.Optional(Type.Literal("project")),
		change: Type.Optional(TaskEdit.properties.change),
		fill: Type.Optional(Type.Literal(true)),
		...Notes,
	},
	{ additionalProperties: false },
);
const BookKey = "mobile-task-book";
const StepRecords = Type.Object({
	items: Type.Array(Type.Object({ id: Id, text: Text, status: Status, ...Notes, ...Links }), { maxItems: 40 }),
});
const ProjectKey = "mobile-requirements";
// Explicit opt-in. Without it a checklist update is stored but never becomes a standing instruction.
const ModeKey = "mobile-task-mode";
const Mode = Type.Object({ enabled: Type.Boolean() });
const Audit = Type.Array(Type.Object({ id: Id, reason: Text, original: Type.Optional(Text), status: Type.Optional(Text) }));
const ProjectWithRemovals = Type.Object({ items: Project, removed: Type.Array(Id), review: Type.Optional(Audit) });
const Unified = Type.Object({ ...ProjectWithRemovals.properties, unified: Type.Literal(true) });
type StepList = Static<typeof Steps>;
const markers = { pending: "待办", active: "进行中", done: "完成", blocked: "阻塞" };
const statuses = ["pending", "active", "done", "blocked"] as const;

function render(items: Requirements) {
	return items
		.map(
			(item) =>
				`${item.id}${item.parent ? ` (子项，属于 ${item.parent})` : ""}${item.depends?.length ? ` (依赖 ${item.depends.join("、")})` : ""} [${markers[item.status]}] ${item.text}${item.acceptance ? ` · 预期：${item.outcome} · 逐项验收：${item.acceptance.map((text,i)=>`${i+1}. ${text}`).join("；")}` : ""}${item.result ? ` · 结果：${item.result}` : ""}${item.next ? ` · 下一步：${item.next}` : ""}`,
		)
		.join("\n");
}

function parseProject(markdown: string): Requirements {
	const items: Requirements = [];
	const ids = new Set<string>();
	let group = "";
	for (const line of markdown.split(/\r?\n/)) {
		if (line.startsWith("## ")) group = line.slice(3).trim();
		if (!line.startsWith("- [")) continue;
		const match = /^- \[([ xX])\] ([A-Z]\d{2,}) (.+)$/.exec(line);
		if (!match || !group.startsWith(`${match[2][0]} · `)) throw new Error("任务编号或分组格式不正确");
		const [, checked, id, text] = match;
		if (ids.has(id)) throw new Error(`重复任务编号 ${id}`);
		ids.add(id);
		const status = checked !== " " ? "done" : protectedGroup(group) ? "blocked" : "pending";
		items.push({ id, group, text, status });
	}
	if (!items.length || !Value.Check(Project, items)) throw new Error("需求文档为空或超出任务限制");
	return items;
}

// Optional project tuning; a missing or invalid file keeps the default limit.
function projectSettings(workspace: string): unknown {
	try {
		return JSON.parse(fs.readFileSync(path.join(workspace, ".pi", "settings.json"), "utf8"));
	} catch {
		return undefined;
	}
}

/** Task state lives in a hidden history block; set legacy to fall back to the old prompt path. */
function taskContextV2(workspace: string): boolean {
	const mode = process.env.PI_MOBILE_TASK_CONTEXT;
	if (mode === "v2") return true;
	if (mode === "legacy") return false;
	const settings = projectSettings(workspace) as { taskContext?: string } | undefined;
	return settings?.taskContext !== "legacy";
}

function progress(items: Requirements) {
	return `${items.filter((item) => item.status === "done").length}/${items.length}`;
}

/** Text of a message's content, whether string or blocks. */
function messageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) return content
		.filter(block => block && typeof block === "object" && (block as { type?: string }).type === "text")
		.map(block => String((block as { text?: string }).text ?? "")).join("\n");
	return "";
}

/** The newest task-context block still visible in the projected conversation (post-compaction). */
function lastProjectedContext(session: AgentSession): { digest: string; revision: string } | null {
	const projection = session.sessionManager.buildSessionProjection();
	for (let index = projection.messages.length - 1; index >= 0; index--) {
		const message = projection.messages[index] as { role?: string; content?: unknown };
		if (message.role !== "custom") continue;
		const parsed = parseTaskContextTag(messageText(message.content));
		if (parsed) return parsed;
	}
	return null;
}

function lastBaseline(session: AgentSession, digest: string): TaskContextBaseline | null {
	const entry = session.sessionManager.getBranch().findLast(row => row.type === "custom"
		&& row.customType === TASK_CONTEXT_STATE && (row.data as TaskContextBaseline | undefined)?.digest === digest);
	if (entry?.type !== "custom") return null;
	const data = entry.data as TaskContextBaseline;
	return Array.isArray(data.rows) ? data : null;
}

export class Checklist {
	private list: Static<typeof StepRecords> = { items: [] };
	private revision = "empty";
	private modelRevision = "empty";
	plan?: ReturnType<typeof savedPlan>;
	private feedbackId?: string;

	get reviewablePlan() {
		const plan = this.plan;
		return plan && plan.revision === this.revision && plan.id !== this.feedbackId ? plan : undefined;
	}

	requestRevision(session: AgentSession, id: string) {
		session.sessionManager.appendCustomEntry("mobile-plan-feedback", id);
		this.feedbackId = id;
		this.onChange?.();
	}

	onChange?: () => void;
	private project: Requirements = [];
	private removed: string[] = [];
	private history: History[] = [];
	private reviewRows: Review[] = [];
	private conflict = false;
	private archive = "";
	private legacyRevision?: string;
	private mode = false;
	private books: Book[] = [];
	/** New path: rules stay static, task state arrives as a hidden history block. */
	private taskContext = false;
	/** Visible-content digest the model is known to have seen; write protection compares against it. */
	private knownDigest?: string;
	run?: TaskRun;
	blocked: () => string | undefined = () => undefined;

	attach(session: AgentSession): ToolUseAction {
		const branch = session.sessionManager.getBranch();
		this.taskContext = taskContextV2(session.sessionManager.getCwd());
		this.plan = savedPlan(branch);
		this.feedbackId = this.plan && branch.some(e => e.type === "custom" && e.customType === "mobile-plan-feedback" && e.data === this.plan?.id) ? this.plan.id : undefined;
		const latest = branch.findLast((e) => e.type === "custom" && e.customType === TASKS);
		if (latest?.type === "custom") {
			if (Value.Check(StepRecords, latest.data)) this.list = latest.data;
			else if (Value.Check(Steps, latest.data)) this.list = this.numbered(latest.data);
			else throw new Error("已保存的步骤格式错误");
		}
		const run = branch.findLast((e) => e.type === "custom" && e.customType === RunKey);
		const mode = branch.findLast((e) => e.type === "custom" && e.customType === ModeKey);
		if (mode?.type === "custom") {
			if (Value.Check(Mode, mode.data)) this.mode = mode.data.enabled;
			else throw new Error("任务模式记录损坏");
		}
		this.revision =
			branch.findLast((e) => e === latest || e === run || e === mode || (e.type === "custom" && (e.customType === ProjectKey || e.customType === BookKey)))
				?.id ?? "empty";
		this.run = new TaskRun(
			session,
			run?.type === "custom" ? run.data : undefined,
			() => this.snapshot(),
			() => {
				const fresh = this.revision === this.modelRevision;
				this.changed(session, fresh ? "model" : "phone");
			},
			() => this.blocked(),
			() => this.mode,
			stallLimitFrom(projectSettings(session.sessionManager.getCwd())),
		);
		this.modelRevision = this.revision;
		const saved = branch.findLast((e) => e.type === "custom" && e.customType === ProjectKey);
		if (saved?.type === "custom") {
			if (this.plan && branch.some(entry => entry.type === "custom" && entry.customType === ProjectKey && Value.Check(Type.Object({ approvedDraft: Type.String() }), entry.data) && entry.data.approvedDraft === this.plan?.id)) this.plan = undefined;
			if (Value.Check(Project, saved.data)) this.project = saved.data;
			else if (Value.Check(ProjectWithRemovals, saved.data)) {
				this.project = saved.data.items;
				this.removed = saved.data.removed;
			} else throw new Error("已保存的需求清单格式错误");
		}
		this.history = [];
		let previousProject: Requirements = [];
		let previousSteps: Requirements = [];
		let previousRemoved: string[] = [];
		let unified = false;
		let legacyScope: string[] | undefined;
		const structured = new Set<string>();
		for (const entry of branch) {
			if (entry.type !== "custom" || (entry.customType !== TASKS && entry.customType !== ProjectKey)) continue;
			const key = entry.customType;
			const data: unknown = entry.data;
			if (data && typeof data === "object" && "treeVersion" in data && data.treeVersion === 2) structured.add(key);
			else if (structured.has(key)) this.conflict = true;
			const combined = key === ProjectKey && Value.Check(Unified, data);
			if (unified && !combined) this.conflict = true;
			if (combined && !unified) {
				const merged = mergeTasks(previousProject, previousSteps, previousRemoved, this.history);
				previousProject = merged.rows;
				legacyScope = merged.migrated.map(row => row.id);
				unified = true;
			}
			if (key === TASKS && (Value.Check(StepRecords, data) || Value.Check(Steps, data))) {
				const stored = Value.Check(StepRecords, data) ? data : this.numbered(data);
				const steps = stored.items.map(row => ({ ...row, group: "当前步骤" }));
				recordChanges(this.history, "steps", entry.timestamp, previousSteps, steps);
				previousSteps = steps;
			} else if (key === ProjectKey) {
				const rows = Value.Check(Project, data) ? data : Value.Check(ProjectWithRemovals, data) ? data.items : undefined;
				if (!rows) continue;
				recordChanges(this.history, "project", entry.timestamp, previousProject, rows);
				previousProject = rows;
				previousRemoved = Value.Check(ProjectWithRemovals, data) ? data.removed : [];
			}
		}
		if (this.conflict) {
			// A rollback may strip links, or leave dangling children. Keep the last verified tree visible.
			const lastTree = (key: string) => branch.findLast(entry => entry.type === "custom" && entry.customType === key && Value.Check(Type.Object({treeVersion:Type.Literal(2)}), entry.data));
			const project = unified ? branch.findLast(entry => entry.type === "custom" && entry.customType === ProjectKey && Value.Check(Unified, entry.data)) : lastTree(ProjectKey);
			const steps = lastTree(TASKS);
			if (project?.type === "custom" && Value.Check(ProjectWithRemovals, project.data)) {
				this.project = project.data.items;
				this.removed = project.data.removed;
			}
			if (steps?.type === "custom" && Value.Check(StepRecords, steps.data)) this.list = steps.data;
			this.mode = false;
			this.reviewRows = [{ id: "V02", reason: "回退期间旧版修改过任务，已锁定编辑，请对照备份复核" }];
		} else if (saved?.type === "custom" && Value.Check(ProjectWithRemovals, saved.data) && saved.data.review) {
			this.reviewRows = saved.data.review;
		} else if (saved?.type === "custom" && this.project.some(row => row.id === "S04")) {
			const file = path.join(process.env.PI_MOBILE_WORKSPACE ?? process.cwd(), "docs", "requirements.md");
			try {
				this.archive = fs.readFileSync(file, "utf8");
				this.reviewRows = reconcile(this.project, this.removed, parseProject(this.archive));
			} catch {
				this.reviewRows = [{ id: "V02", reason: "旧文档不可用或编号冲突，请核对原始记录" }];
			}
		}
		if (!unified && (latest || saved)) {
			this.legacyRevision = this.revision;
			const steps = this.list.items.map(row => ({ ...row, group: "当前步骤" }));
			const merged = mergeTasks(this.project, steps, this.removed, this.history);
			this.project = merged.rows;
			legacyScope = merged.migrated.map(row => row.id);
		}
		validateTree(this.project);
		this.run.restoreScope(legacyScope ?? [], this.conflict);
		for (const entry of branch) {
			if (entry.type !== "custom" || entry.customType !== BookKey) continue;
			if (!Value.Check(Book, entry.data)) throw new Error("已保存的任务书格式错误");
			this.books.push(entry.data);
		}
		if (this.taskContext) {
			// Known when projected history carries this exact state, or the board starts empty.
			const last = lastProjectedContext(session);
			const digest = taskContextDigest(this.taskState());
			this.knownDigest = last?.digest === digest || (last === null && this.project.length === 0) ? digest : undefined;
		}
		return {
			description:
				"One call, one entry point: {read:true} for a compact board (id, state, short text), {read:{ids:[...]}} for full rows. {ids:[...],status?,result?,next?,proof?,checks?} records progress for one or many tasks; {id,status?,result?,next?,proof?,checks?} is the single-task shorthand and is equivalent to {ids:[id],...}. Do not pass id and ids together. Batch ids are progress-only: checks applies only when exactly one task is targeted (one check per acceptance row in order; finishing a requirement with acceptance rows needs checks, or it is refused with the expected count). {items:[...]} appends tasks. {list:'project',change:{...}} makes one structural edit. Recording result/next without status leaves the state alone. Ordering is computed here, so a parent and its children can finish in the same call. The reply is short: changed ids and counts, never the whole board. Split creates children. Never treat the backlog as authorization.",
			parameters: Params,
			execute: async (input) => {
				const arg = input as Static<typeof Params>;
				// Book-shaped input is a removed entry point: name it instead of failing as "invalid".
				if ("breakdown" in (input as object) || "purpose" in (input as object))
					throw new Error("任务书入口已关闭：整理需求请用 tasks.draft");
				if (arg.read !== undefined) {
					this.modelRevision = this.revision;
					// Only a full board read tells the model enough to write; a partial detail does not.
					if (this.taskContext && (arg.read === true || "full" in arg.read)) {
						this.knownDigest = taskContextDigest(this.taskState());
						// Record the post-compaction observation so a retry after a reload stays allowed; no-compaction reads stay pure.
						if (session.sessionManager.getBranch().some(entry => entry.type === "compaction"))
							this.recordBaseline(session, this.knownDigest, this.revision);
					}
					if (arg.read === true) return this.summary();
					if ("ids" in arg.read) return this.detail(arg.read.ids);
					return this.summary(true);
				}
				if (arg.id !== undefined && arg.ids !== undefined)
					throw new Error("id 和 ids 只能给一个：单个任务可写 {id,...} 或 {ids:[id],...}");
				if (this.taskContext) {
					const digest = taskContextDigest(this.taskState());
					// A compaction removes what the model saw, so the baseline must still be valid too.
					if (this.knownDigest !== digest || !this.observationValid(session, digest))
						throw new Error("任务表已变化（可能被手机改过或刚压缩过），先用 tasks.update {read:true} 读取最新清单再写");
				} else if (this.modelRevision !== this.revision)
					throw new Error("清单已被用户修改，先用 tasks.update {read:true} 读取最新清单");
				if (arg.fill) {
					// One call fills the project list from the requirements document, same parser as /tasks import.
					const workspace = process.env.PI_MOBILE_WORKSPACE ?? process.cwd();
					const source = fs.readFileSync(path.join(workspace, "docs", "requirements.md"), "utf8");
					this.modelRevision = this.revision;
					if (this.taskContext) {
						this.knownDigest = taskContextDigest(this.taskState());
						if (session.sessionManager.getBranch().some(entry => entry.type === "compaction"))
							this.recordBaseline(session, this.knownDigest, this.revision);
					}
					const message = this.importProject(session, source);
					return { ok: true, message, counts: this.counts() };
				}
				if (arg.items) {
					if (!arg.items.length) throw new Error("请提供新任务，修改已有任务请使用编号");
					const before = new Set(this.project.map(row => row.id));
					const rows = appendTasks(this.project, arg.items.map(item => ({ ...item, status: item.status })));
					const added = rows.filter(row => !before.has(row.id)).map(row => ({ id: row.id, text: row.text }));
					this.saveProject(session, rows, this.removed, "model");
					this.run?.stepsUpdated();
					await session.sendCustomMessage(
						{ customType: TASKS, content: `任务表已更新，新增 ${added.length} 项。`, display: true },
						{ triggerTurn: false },
					);
					return { ok: true, added, counts: this.counts(), revision: this.revision };
				}
				if (arg.change) {
					if (arg.list !== "project") throw new Error("结构编辑要带 list:'project' 和 change");
					const edit = { list: "project", change: arg.change } as Static<typeof TaskEdit>;
					this.apply(session, edit, "model");
					const changed = "id" in edit.change ? [edit.change.id] : "ids" in edit.change ? edit.change.ids : [];
					return { ok: true, changed, counts: this.counts(), revision: this.revision,
						rows: changed.map(id => this.project.find(item => item.id === id)).filter(Boolean).map(item => ({ id: item!.id, status: item!.status })) };
				}
				const ids = arg.ids ?? (arg.id !== undefined ? [arg.id] : []);
				if (ids.length) {
					if (!arg.status && !arg.result && !arg.next && !arg.proof && !arg.checks)
						throw new Error("没有要记录的内容：给 status 改状态，或只给 result/next 记进展");
					if (arg.checks && ids.length !== 1)
						throw new Error("checks 只能给单条需求：用 {id,...} 或 {ids:[一个编号]}；多个任务请分开调用，或去掉 checks 只记进展");
					this.modelRevision = this.revision;
					const next = applyStatusBatch(
						this.project,
						ids.map((id) => ({ id, status: arg.status, result: arg.result, next: arg.next, proof: arg.proof, checks: arg.checks })),
						"model",
					);
					this.saveProject(session, next, this.removed, "model");
					return { ok: true, changed: ids, counts: this.counts(), revision: this.revision,
						rows: ids.map(id => this.project.find(item => item.id === id)).filter(Boolean).map(item => ({ id: item!.id, status: item!.status })) };
				}
				throw new Error(
					"参数形状不对：{read:true} 读任务表，{ids:[...],status?,result?,next?} 或 {id,status?,result?,next?} 记进展（单任务等价于 ids:[id]），{items:[...]} 追加，{list:'project',change:{...}} 编辑",
				);
			},
		};
	}

	private numbered(list: StepList) {
		return { items: list.items.map((item, index) => ({ ...item, id: `P${String(index + 1).padStart(2, "0")}` })) };
	}

	snapshot() {
		return {
			revision: this.revision,
			run: this.run?.status,
			mode: this.mode ? "on" : "off",
			project: this.project,
			steps: [], // Empty wire slot for phones still connected across the update.
		};
	}

	counts() {
		const counts = { done: 0, active: 0, pending: 0, blocked: 0 };
		for (const row of this.project) counts[row.status]++;
		return { total: this.project.length, ...counts };
	}

	// The model reads the board far more often than it edits it, so a plain read stays compact;
	// full rows are asked for by id when a detail (acceptance, checks, evidence) is actually needed.
	summary(full = false) {
		return {
			revision: this.revision,
			run: this.run?.status?.state ?? "idle",
			mode: this.mode ? "on" : "off",
			counts: this.counts(),
			rows: this.project.map((row) =>
				full
					? row
					: {
							id: row.id,
							status: row.status,
							text: row.text.length > 60 ? `${row.text.slice(0, 60)}…` : row.text,
							...(row.parent ? { parent: row.parent } : {}),
						},
			),
		};
	}

	detail(ids: string[]) {
		const missing = ids.filter((id) => !this.project.some((row) => row.id === id));
		if (missing.length) throw new Error(`未找到任务 ${missing.join("、")}`);
		return { revision: this.revision, counts: this.counts(), rows: this.project.filter((row) => ids.includes(row.id)) };
	}

	planDetail(ids: string[]) {
		const detail = this.detail(ids);
		const selected = new Set(ids);
		return { ...detail, history: this.history.filter(entry => selected.has(entry.id)) };
	}

	phoneSnapshot() {
		const book = this.books.at(-1);
		return {
			...this.snapshot(),
			...(this.reviewablePlan ? { plan: this.reviewablePlan } : {}),
			history: this.history,
			review: this.reviewRows,
			...(book ? { book: { ...book, progress: verdict(book, this.project) } } : {}),
		};
	}

	private prepareWrite(session: AgentSession) {
		if (this.conflict) throw new Error("检测到旧版修改，请先复核备份");
		if (this.legacyRevision) {
			backupTasks(session, this.legacyRevision, this.archive);
			this.legacyRevision = undefined;
		}
	}

	/** One task may carry an interactive page; the record keeps only its hash and size. */
	recordApp(session: AgentSession, taskId: string, app: { hash: string; at: string; size: number }) {
		if (!this.project.some(row => row.id === taskId)) throw new Error(`没有这个任务：${taskId}`);
		const next = this.project.map(row => (row.id === taskId ? { ...row, app } : row));
		this.saveProject(session, next, this.removed, "model");
	}

	/** Task mode is the only switch that lets the backend ask for another turn by itself. */
	setTaskMode(session: AgentSession, enabled: boolean) {
		if (this.conflict && enabled) throw new Error("检测到旧版修改，请先复核备份");
		session.appendCustomEntry(ModeKey, { enabled });
		this.mode = enabled;
		if (!enabled) this.run?.disabled();
		this.changed(session, "phone");
	}

	async edit(session: AgentSession, revision: unknown, edit: unknown) {
		if (revision !== this.revision) throw new Error("清单已变化，请核对最新内容后重试");
		if (Value.Check(Control, edit)) {
			this.requireConversation(session);
			this.run?.control(edit);
			return;
		}
		if (!Value.Check(TaskEdit, edit)) throw new Error("无效任务操作，请检查文字长度和拆分数量");
		if (edit.change.kind === "book-approve") return this.approveBook(session, edit.change);
		this.requireConversation(session);
		this.apply(session, edit, "phone");
	}

	private apply(session: AgentSession, edit: Static<typeof TaskEdit>, actor: "phone" | "model") {
		const next = editTasks(this.project, edit, actor);
		const removed = edit.change.kind === "delete" ? [...this.removed, edit.change.id]
			: edit.change.kind === "archive" ? [...this.removed, ...edit.change.ids] : this.removed;
		this.saveProject(session, next, removed, actor);
	}

	approveDraft(session: AgentSession, plan: NonNullable<Checklist["plan"]>, decision: "仅批准" | "批准并执行" | "压缩上下文并执行") {
		this.requireConversation(session);
		if (this.reviewablePlan?.id !== plan.id || this.run?.status?.state === "running") throw new Error("任务表已变化或已有任务运行，请重新核对");
		let rows = this.project.slice();
		// Create every new requirement first so a draft key can resolve to its real task ID before dependencies are written.
		const created = new Map<string, string>();
		const newIds: (string | undefined)[] = [];
		for (const goal of plan.requirements) {
			if (goal.id) {
				const old = rows.find(row => row.id === goal.id && !row.parent);
				if (!old || protectedGroup(old.group)) throw new Error("需求不存在或需要单独授权");
				newIds.push(undefined);
				continue;
			}
			const before = new Set(rows.map(row => row.id));
			rows = appendTasks(rows, [{ text: goal.goal, status: "pending" }]);
			const id = rows.find(row => !before.has(row.id))!.id;
			if (goal.key) {
				if (created.has(goal.key)) throw new Error(`草稿键重复：${goal.key}`);
				created.set(goal.key, id);
			}
			newIds.push(id);
		}
		const resolve = (dependency: string) => created.get(dependency) ?? dependency;
		plan.requirements.forEach((goal, index) => {
			const parent = goal.id ?? newIds[index]!;
			const position = rows.findIndex(row => row.id === parent);
			const old = rows[position];
			if (!old) throw new Error("需求不存在或需要单独授权");
			rows[position] = { ...old, text: goal.goal, outcome: goal.outcome, acceptance: goal.acceptance, status: old.status === "done" ? "active" : old.status,
				...(goal.depends !== undefined ? { depends: goal.depends.map(resolve) } : {}) };
			if (goal.id) {
				delete rows[position].checks;
				delete rows[position].proof;
			}
			rows = appendTasks(rows, goal.steps.map(text => ({ text, parent, status: "pending" as const })));
		});
		validateTree(rows);
		this.saveProject(session, rows, this.removed, "phone", undefined, plan.id);
	}

	private saveProject(session: AgentSession, items: Requirements, removed: string[], actor: "phone" | "model", approved?: { book: Book; created: string[]; change: Static<typeof TaskEdit>["change"] }, approvedDraft?: string) {
		// Remember explicit deletions on this branch so a later import does not recreate the task.
		if (!Value.Check(Project, items)) throw new Error("清单超出任务限制，未保存");
		this.prepareWrite(session);
		session.appendCustomEntry(ProjectKey, { treeVersion: 2, unified: true, items, removed, review: this.reviewRows, ...(approvedDraft ? { approvedDraft } : {}) });
		if (approvedDraft) this.plan = undefined;
		recordChanges(this.history, "project", session.sessionManager.getLeafEntry()!.timestamp, this.project, items);
		this.project = items;
		this.removed = removed;
		if (approved && approved.change.kind === "book-approve") {
			// Written after the tasks exist so the record always points at real task ids.
			this.saveBook(session, {
				...approved.book,
				status: "approved",
				tasks: approved.created,
				approval: {
					at: new Date().toISOString(),
					mode: approved.change.mode,
					...(approved.change.model ? { model: approved.change.model } : {}),
					...(approved.change.thinking ? { thinking: approved.change.thinking } : {}),
				},
			});
		}
		this.changed(session, actor);
	}

	private saveBook(session: AgentSession, book: Book) {
		this.books = this.books.some(row => row.id === book.id) ? this.books.map(row => (row.id === book.id ? book : row)) : [...this.books, book];
		session.appendCustomEntry(BookKey, book);
		this.changed(session, "phone");
	}

	// Approving is the user's act: it creates the child tasks once and never revives them later.
	private async approveBook(session: AgentSession, change: Static<typeof TaskEdit>["change"]) {
		if (change.kind !== "book-approve") return;
		const book = this.books.find(row => row.id === change.id);
		if (!book) throw new Error(`未找到任务书 ${change.id}`);
		if (book.status === "approved") throw new Error("任务书已批准，修改请提交新版本");
		if (change.mode === "execute") {
			if (!this.mode) throw new Error("请先打开任务模式，再批准并执行");
			const reason = this.blocked();
			if (reason) throw new Error(reason);
			// The model picked on the approval sheet is what the run uses, not whatever was in effect before.
			if (change.model) {
				const separator = change.model.indexOf("/");
				const model = session.modelRuntime.getModel(change.model.slice(0, separator), change.model.slice(separator + 1));
				if (!model) throw new Error(`执行模型不可用：${change.model}`);
				await session.setModel(model, { persist: false });
			}
			if (change.thinking) session.setThinkingLevel(change.thinking as ThinkingLevel, { persist: false });
		}
		// Approving new work on a finished requirement reopens it; pending children cannot hang off a done parent.
		const reopened = this.project.map(row =>
			row.id === book.draft.requirement && row.status === "done" ? { ...row, status: "active" as const } : row,
		);
		const rows = appendTasks(
			reopened,
			book.draft.breakdown.map(item => ({ text: item.text, status: "pending" as const, parent: book.draft.requirement })),
		);
		const before = new Set(reopened.map(row => row.id));
		const added = rows.filter(row => !before.has(row.id)).map(row => ({ id: row.id, text: row.text }));
		this.saveProject(session, rows, this.removed, "phone", { book, created: added, change });
		if (change.mode === "execute") this.run?.start();
	}

	private changed(session: AgentSession, actor: "phone" | "model") {
		this.revision = session.sessionManager.getLeafId()!;
		if (actor === "model") {
			this.modelRevision = this.revision;
			if (this.taskContext) {
				// The successful update reply already carried the affected rows and the new revision.
				this.knownDigest = taskContextDigest(this.taskState());
			}
		}
		this.onChange?.();
	}

	private requireConversation(session: AgentSession) {
		if (
			!session.sessionFile ||
			!session.sessionManager.isPersisted() ||
			!session.sessionManager
				.getEntries()
				.some((e) => e.type === "message" && (e.message.role === "user" || e.message.role === "assistant"))
		) {
			throw new Error("空会话尚未保存，请先发送第一条消息再管理任务");
		}
	}

	// New IDs are appended. Existing IDs keep their status even if the original markdown is stale.
	importProject(session: AgentSession, markdown: string) {
		this.requireConversation(session);
		const source = parseProject(markdown);
		const existing = new Map(this.project.map((item) => [item.id, item]));
		const removed = new Set(this.removed);
		const added = source.filter((item) => !existing.has(item.id) && !removed.has(item.id));
		const changed = source.filter((item) => {
			const old = existing.get(item.id);
			return old && (old.text !== item.text || old.group !== item.group || old.status !== item.status);
		});
		if (added.length) {
			const next = [...this.project, ...added];
			if (!Value.Check(Project, next)) throw new Error("合并后超出任务限制，未修改清单");
			this.saveProject(session, next, this.removed, "phone");
		}
		const kept = changed.length ? `；保留会话中的不同项：${changed.map((row) => row.id).join("、")}` : "";
		return `新增 ${added.length} 项，已完成 ${progress(this.project)}${kept}。发送 /tasks 查看。`;
	}

	async review(session: AgentSession, ui: MobileUIContext) {
		const items = this.project;
		if (!items.length) return ui.notify("未导入需求。发送 /tasks import 导入 Pi Mobile 项目清单。");
		const groups = [...new Set(items.map((item) => item.group))];
		const options = groups.map((group) => `${group} · ${progress(items.filter((item) => item.group === group))}`);
		const group = await ui.select(`项目任务 · 已完成 ${progress(items)}`, options);
		if (!group) return;
		const rows = items.filter((item) => item.group === groups[options.indexOf(group)]);
		const labels = rows.map((item) => `${item.id} [${markers[item.status]}] ${item.text}`);
		const selected = await ui.select(group, labels);
		if (!selected) return;
		const item = rows[labels.indexOf(selected)];
		if (!item) return;
		const answer = await ui.select(
			`${item.id} · 仅修改状态，不执行任务`,
			statuses.map((status) => markers[status]),
		);
		const status = statuses.find((key) => markers[key] === answer);
		if (!status) return;
		if (!session.isIdle || this.project !== items) throw new Error("会话或任务已变化，请重新打开 /tasks");
		this.apply(session, { list: "project", change: { kind: "status", id: item.id, status } }, "phone");
		ui.notify(`${item.id} 已标记为${markers[status]}，已完成 ${progress(this.project)}`);
	}

	/** `prompts` carries what the layers decided; a disabled setting contributes nothing this turn. */
	prompt(prompts: { texts?: Record<string, string>; disabled?: string[] } = {}) {
		const get = (id: string, fallback: string) =>
			prompts.disabled?.includes(id) ? "" : (prompts.texts?.[id] ?? fallback);
		const rules = [
			get("chat-guidance", chatGuidance),
			get("task-ask-goal", TASK_ASK_GOAL),
			get("task-verify", TASK_VERIFY),
			get("task-steps", TASK_STEPS),
			get("task-blockers", TASK_BLOCKERS),
		];
		if (this.taskContext) {
			// Mode, run state and board guidance travel in the tail context block, never in this prefix.
			return rules.filter(Boolean).join("\n");
		}
		this.modelRevision = this.revision;
		const run = this.run?.status;
		return [
			...rules,
			this.mode
				? get(run?.state === "running" ? "task-mode-on-running" : "task-mode-on-idle", run?.state === "running" ? TASK_MODE_ON_RUNNING : TASK_MODE_ON_IDLE)
				: get("task-mode-off", TASK_MODE_OFF),
			this.project.length ? `Project backlog:\n<task_board>\n${render(this.project)}\n</task_board>` : "",
		]
			.filter(Boolean)
			.join("\n");
	}

	private taskModeRule(prompts?: { texts?: Record<string, string>; disabled?: string[] }): string {
		const get = (id: string, fallback: string) =>
			prompts?.disabled?.includes(id) ? "" : (prompts?.texts?.[id] ?? fallback);
		return this.mode ? get("task-mode-on-running", TASK_MODE_ON_RUNNING) : get("task-mode-off", TASK_MODE_OFF);
	}

	/** All model-visible task state; the digest of it ignores internal run counters. */
	taskState(): TaskContextState {
		const run = this.run?.status;
		return {
			mode: this.mode,
			run: run?.state ?? "idle",
			...(run?.reason ? { runReason: run.reason } : {}),
			revision: this.revision,
			rows: this.project,
		};
	}

	/** Remember a baseline the model already received through a tool result (read or its own write). */
	private recordBaseline(session: AgentSession, digest: string, revision: string): void {
		if (this.baselineAfterCompaction(session, digest)) return;
		session.appendCustomEntry(TASK_CONTEXT_STATE, { digest, revision, rows: rowDigests(this.project) } satisfies TaskContextBaseline);
	}

	/** True when a baseline for this digest was recorded after the newest compaction boundary. */
	/** A recorded baseline with this digest exists and lies after the newest compaction boundary. */
	private baselineAfterCompaction(session: AgentSession, digest: string): boolean {
		const branch = session.sessionManager.getBranch();
		const compactionIndex = branch.findLastIndex(entry => entry.type === "compaction");
		const baselineIndex = branch.findLastIndex(entry => entry.type === "custom" && entry.customType === TASK_CONTEXT_STATE
			&& (entry.data as TaskContextBaseline | undefined)?.digest === digest);
		if (baselineIndex < 0) return false;
		return compactionIndex < 0 || baselineIndex > compactionIndex;
	}

	/** What the model saw is still valid: no compaction, or its baseline survives the newest compaction. */
	private observationValid(session: AgentSession, digest: string): boolean {
		const branch = session.sessionManager.getBranch();
		const compactionIndex = branch.findLastIndex(entry => entry.type === "compaction");
		if (compactionIndex < 0) return true;
		const baselineIndex = branch.findLastIndex(entry => entry.type === "custom" && entry.customType === TASK_CONTEXT_STATE
			&& (entry.data as TaskContextBaseline | undefined)?.digest === digest);
		return baselineIndex > compactionIndex;
	}

	/** What the model needs to see right now as a hidden history block, or undefined when nothing changed. */
	taskContextNotice(session: AgentSession, prompts?: { texts?: Record<string, string>; disabled?: string[] }): { customType: string; content: string; display: false } | undefined {
		if (!this.taskContext) return undefined;
		const state = this.taskState();
		const digest = taskContextDigest(state);
		const last = lastProjectedContext(session);
		if (last?.digest === digest) return undefined;
		// A tool result in this turn already told the model this exact version: no duplicate block,
		// unless a later compaction removed that record from the projected history.
		if (this.knownDigest === digest && this.observationValid(session, digest)) return undefined;
		const baseline = last ? lastBaseline(session, last.digest) : null;
		const projection = projectTaskContext(state, { digest: last?.digest ?? "", baseline }, this.taskModeRule(prompts));
		if (projection.kind === "none") return undefined;
		return { customType: TASK_CONTEXT_TYPE, content: projection.text, display: false };
	}

	/** Record an appended context block: remember the baseline, and treat that version as read by the model. */
	recordTaskContext(session: AgentSession, content: string): void {
		if (!this.taskContext) return;
		const parsed = parseTaskContextTag(content);
		if (!parsed) return;
		const current = taskContextDigest(this.taskState());
		// A block that no longer matches the board (changed in between) gives no usable baseline.
		if (parsed.digest !== current) return;
		if (!this.baselineAfterCompaction(session, parsed.digest)) {
			const baseline: TaskContextBaseline = { digest: parsed.digest, revision: parsed.revision, rows: rowDigests(this.project) };
			session.appendCustomEntry(TASK_CONTEXT_STATE, baseline);
		}
		this.knownDigest = current;
	}

	pause() {
		this.run?.pause("用户已停止，继续前请核对中断的操作");
	}
}
