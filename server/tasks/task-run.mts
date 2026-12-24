// A task run can ask for another turn, never replay a command or manufacture a user prompt.
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { AgentSession } from "../agent/pi.mts";
import { STALL_PAUSE } from "../prompts/prompt-defaults.mts";
import { promptTexts, renderFrom } from "../prompts/prompt-runtime.mts";
import { available, type Requirements, Text } from "./task-edit.mts";
import { progressTokens, stallStep } from "./task-stall.mts";

export const RunKey = "mobile-task-run";
const List = Type.Union([Type.Literal("steps"), Type.Literal("project")]);
const State = Type.Object({
	list: List,
	state: Type.Union([
		Type.Literal("running"),
		Type.Literal("paused"),
		Type.Literal("cancelled"),
		Type.Literal("finished"),
	]),
	unified: Type.Optional(Type.Boolean()),
	// Legacy records may still carry a scope; started runs always advance the whole tree.
	scope: Type.Optional(Type.Array(Type.String())),
	reason: Text,
});
export const Control = Type.Object(
	{
		list: Type.Literal("project"),
		change: Type.Object(
			{ kind: Type.Union([Type.Literal("start"), Type.Literal("pause"), Type.Literal("cancel")]) },
			{ additionalProperties: false },
		),
	},
	{ additionalProperties: false },
);
type Run = Static<typeof State>;
type Board = { project: Requirements };

function runnable(row: Requirements[number], _index: number, rows: Requirements) {
	return available(row, rows);
}

export class TaskRun {
	private current?: Run;
	private interrupted?: Run;
	private canStartSteps = false;
	private stalled = 0;
	private replanned = false;
	// 进度用记号而不是计数：完成项、已解除的阻塞、新证据各算一次，重复做同一件事买不到新一轮。
	private counted = new Set<string>();
	private seenBlocked = new Set<string>();

	private session: AgentSession;
	private board: () => Board;
	private publish: () => void;
	private blocked: () => string | undefined;
	private enabled: () => boolean;
	private readonly stallLimit: number;

	constructor(
		session: AgentSession,
		saved: unknown,
		board: () => Board,
		publish: () => void,
		blocked: () => string | undefined,
		enabled: () => boolean,
		stallLimit = 3,
	) {
		this.session = session;
		this.board = board;
		this.publish = publish;
		this.blocked = blocked;
		this.enabled = enabled;
		this.stallLimit = Math.max(3, stallLimit);
		if (saved === undefined) return;
		if (!Value.Check(State, saved)) throw new Error("任务运行记录损坏");
		this.current = saved;
		if (saved.state === "running") {
			this.interrupted = saved;
			this.current = { ...saved, state: "paused", reason: "上次运行中断，请核对工具结果后继续" };
		}
	}

	// A handoff must never expand an existing run to unrelated work from the other old list.
	restoreScope(legacy: string[], conflict: boolean) {
		const { scope: _current, ...current } = this.current ?? {};
		if (this.current) this.current = { ...current, list: "project", unified: true };
		if (this.interrupted) {
			const { scope: _interrupted, ...interrupted } = this.interrupted;
			this.interrupted = conflict ? undefined : { ...interrupted, list: "project", unified: true };
		}
	}

	private rows() {
		return this.board().project;
	}

	get status() {
		return this.current;
	}

	private save(run: Run) {
		this.session.appendCustomEntry(RunKey, { ...run, unified: true });
		this.current = { ...run, unified: true };
		this.interrupted = undefined;
		this.publish();
	}

	userInput() {
		this.pause("收到新消息，旧目标已暂停");
		// Without task mode a checklist update is a record, never a standing instruction to continue.
		if (this.enabled()) this.canStartSteps = true;
	}

	/** Turning the mode off stops the loop now; a running turn keeps its own result. */
	disabled() {
		this.canStartSteps = false;
		if (this.current?.state === "running") this.save({ ...this.current, state: "paused", reason: "任务模式已关闭" });
	}

	handoff() {
		// Only an explicit safe handoff from the supervisor can re-arm a restored run.
		if (this.interrupted && this.enabled()) this.begin();
	}

	/** Approved work starts the loop over the whole unfinished tree. */
	start() {
		if (this.current?.state === "running") return;
		this.begin();
		this.wake();
	}

	stepsUpdated() {
		if (this.enabled() && this.canStartSteps && this.current?.state !== "running" && this.rows().some(runnable))
			this.begin();
	}

	pause(reason: string) {
		this.canStartSteps = false;
		const run = this.interrupted ?? this.current;
		if (run?.state === "running") this.save({ ...run, state: "paused", reason });
	}

	private begin() {
		this.canStartSteps = false;
		this.stalled = 0;
		this.replanned = false;
		this.counted = new Set();
		this.seenBlocked = new Set();
		progressTokens(this.rows(), this.seenBlocked, this.counted);
		this.save({ list: "project", state: "running", reason: "自动推进中" });
	}

	control({ list, change }: Static<typeof Control>) {
		if (change.kind === "start") {
			if (!this.enabled()) throw new Error("请先打开任务模式");
			if (this.current?.state === "running") throw new Error("已有任务在运行");
			const reason = this.blocked();
			if (reason || !this.session.isIdle || this.session.pendingMessageCount || !this.session.model)
				throw new Error(reason ?? "请先选择模型并等会话空闲");
			// "开始/继续" always advances every unfinished requirement in the tree; a previous run's
			// scope never narrows or blocks it.
			const tree = this.board()[list];
			if (!this.rows().some(row => available(row, tree))) throw new Error("没有可执行的任务");
			this.begin();
			this.wake();
			return;
		}
		if (this.current?.list !== list || (this.current.state !== "running" && this.current.state !== "paused"))
			throw new Error("没有对应的运行任务");
		const wasRunning = this.current.state === "running";
		this.canStartSteps = false;
		this.save(
			change.kind === "pause"
				? { ...this.current, list, state: "paused", reason: "用户已暂停，继续前请核对中断的操作" }
				: { list, state: "cancelled", reason: "已取消执行，保留清单和记录" },
		);
		if (wasRunning && this.session.isStreaming)
			void this.session.abort().catch((error) => console.error("Task stop failed", error));
	}

	private lastStop?: string;

	/** 本轮观察到的停止原因; 没有 = 用户主动停止。 */
	get lastStopReason(): string | undefined {
		return this.lastStop;
	}

	observeStop(reason: string | undefined) {
		this.lastStop = reason;
	}

	settled() {
		// The core can replace the context after a length stop (e.g. compaction); use the actual emitted stop reason.
		const reason = this.lastStop;
		this.lastStop = undefined;
		const run = this.current;
		const last = this.session.messages.at(-1);
		if (run?.state !== "running") return;
		if (reason !== "stop" && reason !== "length") {
			this.pause("本轮未正常结束，请检查错误和工具结果");
			return;
		}
		// Manual stop, queued input, plan review and maintenance have priority over a new turn.
		setImmediate(() => {
			if (this.current !== run || this.session.messages.at(-1) !== last) return;
			if (!this.enabled()) return this.pause("任务模式已关闭");
			if (!this.session.isIdle || this.session.pendingMessageCount) return;
			const reason = this.blocked();
			if (reason) return this.pause(reason);
			const rows = this.rows();
			const tree = this.board().project;
			if (!rows.some(row => available(row, tree))) {
				if (rows.some((row) => row.status !== "done")) return this.pause("其余任务阻塞或需要用户授权");
				return this.save({ ...run, state: "finished", reason: "任务已全部完成" });
			}
			// Bounded by board size. Toggling status, rewriting text, or merely calling the tool cannot buy more turns.
			const before = this.counted.size;
			progressTokens(rows, this.seenBlocked, this.counted);
			if (this.counted.size > before) {
				this.stalled = 0;
				this.replanned = false;
			} else {
				const step = stallStep(++this.stalled, this.stallLimit, this.replanned);
				if (step === "pause") {
					const rounds = this.stallLimit === 3 ? "三" : String(this.stallLimit);
					return this.pause(STALL_PAUSE(rounds));
				}
				if (step === "replan") {
					this.replanned = true;
					return this.wake(true);
				}
			}
			this.wake();
		});
	}

	private wake(replan = false) {
		const run = this.current;
		if (!run || run.state !== "running" || !this.enabled()) return;
		const rows = this.rows();
		const tree = this.board().project;
		const target = rows.find(row => row.status === "active" && available(row, tree)) ?? rows.find(row => available(row, tree));
		if (!target) return;
		// 催促文案按提示词层现取：改完对下一轮生效，停用时回退默认，免得任务循环被一段文案卡住。
		const prompts = promptTexts(this.session.cwd ?? process.env.PI_MOBILE_WORKSPACE ?? process.cwd());
		const content = renderFrom(replan ? "nudge-replan" : "nudge-continue", { target: target.id }, prompts);
		void this.session
			.sendCustomMessage({ customType: "mobile-reminder", content, display: true }, { triggerTurn: true })
			.catch(() => {
				if (this.current === run) this.pause("无法启动下一轮，请检查模型与会话状态");
			});
	}
}
