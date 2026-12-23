// MobileUIContext — bridges pi's ExtensionUIContext to the phone over WebSocket.
// pi's interactive collaboration features (question.ask, plan.submit, shell.*,
// tool permissions) call ui.select/confirm/input/editor/notify/setStatus. This
// implementation sends those as WS messages and awaits the phone's answer via a
// pending promise. A disconnected phone is not a cancellation. TUI-only surface is
// no-oped: the phone renders its own HTML UI.
import { createHash, randomInt } from "node:crypto";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { QuestionAnswer, QuestionRequest } from "@earendil-works/pi-coding-agent/core/questions";
import type { BackgroundQuestionSummary, ModelSelection } from "@earendil-works/pi-coding-agent/modes/interactive/collaboration-controls";
import type {
	ExtensionUIContext,
	ExtensionUIDialogOptions,
	ExtensionWidgetOptions,
} from "@earendil-works/pi-coding-agent/core/extensions/types";
import type { Theme } from "@earendil-works/pi-coding-agent/modes/interactive/theme/theme";
import { theme as defaultTheme } from "@earendil-works/pi-coding-agent/modes/interactive/theme/theme";

const Answer = Type.Union([
	Type.Object({ status:Type.Literal("answered"), answer:Type.String(), option:Type.Optional(Type.Integer()), options:Type.Optional(Type.Array(Type.Integer())), customAnswer:Type.Optional(Type.String()) }),
	Type.Object({ status:Type.Literal("deferred"), draft:Type.Object({selectedOptions:Type.Array(Type.Integer()), customAnswer:Type.String(), text:Type.String()}) }),
	Type.Object({ status:Type.Union([Type.Literal("cancelled"),Type.Literal("skipped")]) }),
	// 更新时的释放：不算回答，问题保留到切换后继续等用户。
	Type.Object({ status:Type.Literal("released") }),
]);

/** A blocking dialog waiting for the phone's answer. */
interface PendingDialog {
	resolve: (value: unknown) => void;
	type: string;
	payload: Record<string, unknown>;
	timer?: ReturnType<typeof setTimeout>;
	signal?: AbortSignal;
	abortListener?: () => void;
}

export type UiSend = (type: string, payload: Record<string, unknown>) => void;

export class MobileUIContext implements ExtensionUIContext {
	private readonly send: () => UiSend;
	private readonly pending = new Map<string, PendingDialog>();
	private lastAcceptedBatchDialog?: string;
	private seq = randomInt(2 ** 46);
	backgroundQuestions: BackgroundQuestionSummary[] = [];

	setBackgroundQuestions(questions: BackgroundQuestionSummary[]): void {
		this.backgroundQuestions = questions;
		this.send()("questions-state", { questions });
	}

	/** @param getSend returns the current WS send function (no-op when disconnected). */
	constructor(getSend: () => UiSend) {
		this.send = getSend;
	}

	/** Resolve a pending dialog by id. Returns false if the id is unknown/expired. */
	answer(id: string, value: unknown, responseType?: string): boolean {
		// A retransmission acknowledges the same dialog without consuming the next dialog.
		if (responseType === "ui-batch-answer" && id === this.lastAcceptedBatchDialog) return true;
		if (this.pending.keys().next().value !== id) return false;
		const entry = this.pending.get(id);
		if (!entry || (responseType && responseType !== `${entry.type}-answer`)) return false;
		if (entry.type === "ui-confirm" && value !== undefined && typeof value !== "boolean") return false;
		if (entry.type === "ui-question" && (!Value.Check(Answer,value) || (value.status === "deferred" && !entry.payload.canDefer))) return false;
		if (entry.type === "ui-batch") {
			const questions = entry.payload.questions;
			if (!Array.isArray(questions) || !value || typeof value !== "object" || !("answers" in value)) return false;
			const answers = value.answers;
			if (!Array.isArray(answers) || answers.length !== questions.length || !answers.every((item: unknown) => Value.Check(Answer, item))) return false;
			const statuses = answers.map((item: { status: string }) => item.status);
			const deferred = statuses.every((status) => status === "deferred");
			const cancelled = statuses.every((status) => status === "cancelled");
			// 逐题作答与跳过可以混在同一批：全部跳过/跳过剩余未答的题都只回传各题自己的状态。
			const resolved = statuses.every((status) => status === "answered" || status === "skipped");
			if (deferred) {
				if (!entry.payload.canDefer) return false;
			} else if (!cancelled && !resolved) return false;
			this.lastAcceptedBatchDialog = id;
		}
		this.finish(id, value);
		return true;
	}

	/** Only the head is interactive. Re-send it on reconnect or when switching back to this session. */
	replay(send: UiSend = this.send()): void {
		const entry = this.pending.values().next().value;
		if (entry) send(entry.type, entry.payload);
	}

	private finish(id: string, value: unknown) {
		const entry = this.pending.get(id);
		if (!entry) return;
		const visible = this.pending.keys().next().value === id;
		clearTimeout(entry.timer);
		if (entry.signal && entry.abortListener) entry.signal.removeEventListener("abort", entry.abortListener);
		this.pending.delete(id);
		entry.resolve(value);
		if (visible) {
			const keepDraft = entry.type === "ui-batch" && (!value || (typeof value === "object" && "answers" in value && Array.isArray(value.answers) && value.answers[0]?.status === "deferred"));
			this.send()("ui-dismiss", keepDraft ? { id, keepDraft } : { id });
			this.replay();
		}
	}

	/** Number of dialogs currently waiting on the phone (for diagnostics). */
	get pendingCount(): number {
		return this.pending.size;
	}

	/**
	 * Release plan-review dialogs only. They carry no user text: discarding one means "no decision yet",
	 * and the next process offers the review again instead of holding every update hostage.
	 */
	releasePlanReviews(): number {
		let released = 0;
		for (const [id, entry] of [...this.pending]) {
			if (entry.type !== "ui-select" || !entry.payload.execution) continue;
			this.finish(id, undefined);
			released++;
		}
		return released;
	}

	/**
	 * Release question dialogs for a handoff. Nothing is answered: the transcript keeps the question
	 * open, so the next process shows it again instead of dropping the batch or its draft.
	 */
	releaseQuestions(): number {
		let released = 0;
		for (const [id, entry] of [...this.pending]) {
			if (entry.type === "ui-question") {
				this.finish(id, { status: "released" });
				released++;
			} else if (entry.type === "ui-batch") {
				const questions = Array.isArray(entry.payload.questions) ? entry.payload.questions.length : 0;
				// 逐题释放，不是“取消整批”：草稿在手机上，回答留到切换后继续。
				this.finish(id, { answers: Array.from({ length: questions }, () => ({ status: "released" })) });
				released++;
			}
		}
		return released;
	}

	/** A session close is explicit; losing a WebSocket is not. */
	discardAll(): void {
		for (const id of [...this.pending.keys()].reverse()) this.finish(id, undefined);
	}

	private waitDialog(type: string, payload: Record<string, unknown>, opts?: ExtensionUIDialogOptions): Promise<unknown> {
		const id = `dlg-${++this.seq}`;
		return new Promise<unknown>((resolve) => {
			const entry: PendingDialog = { resolve, type, payload: { ...payload, id, permission: opts?.blockedKind === "permission" }, signal: opts?.signal };
			if (entry.signal?.aborted) return resolve(undefined);
			const dismiss = () => this.finish(id, undefined);
			if (entry.signal) {
				entry.abortListener = dismiss;
				entry.signal.addEventListener("abort", dismiss, { once: true });
			}
			// Only an explicit deadline from an extension expires a dialog.
			if (opts?.timeout !== undefined) entry.timer = setTimeout(dismiss, opts.timeout);
			this.pending.set(id, entry);
			if (this.pending.size === 1) this.replay();
		});
	}

	async reviewPlan(options: string[], normal: ModelSelection) {
		const raw = await this.waitDialog("ui-select", {title:"执行计划", options, execution:normal});
		if (typeof raw === "string") return {choice:raw};
		if (!raw || typeof raw !== "object" || !("choice" in raw) || typeof raw.choice !== "string") return {};
		// 只有两个选项携带执行选择: 批准并执行(1) 与 压缩上下文并执行(2)。
		const choiceIndex = options.indexOf(raw.choice);
		if (choiceIndex !== 1 && !(choiceIndex === 2 && raw.choice === "压缩上下文并执行")) return {};
		if (!("model" in raw) || typeof raw.model !== "string" || !raw.model.includes("/")) return {};
		const levels = ["off","minimal","low","medium","high","xhigh","max"] as const;
		if (!("thinkingLevel" in raw)) return {};
		const thinkingLevel = levels.find(level => level === raw.thinkingLevel);
		if (!thinkingLevel) return {};
		return {choice:options[choiceIndex], execution:{model:raw.model, thinkingLevel}};
	}

	async select(title: string, options: string[], opts?: ExtensionUIDialogOptions): Promise<string | undefined> {
		return (await this.waitDialog("ui-select", { title, options }, opts)) as string | undefined;
	}

	async confirm(title: string, message: string, opts?: ExtensionUIDialogOptions): Promise<boolean> {
		return (await this.waitDialog("ui-confirm", { title, message }, opts)) === true;
	}

	async input(title: string, placeholder?: string, opts?: ExtensionUIDialogOptions): Promise<string | undefined> {
		return (await this.waitDialog("ui-input", { title, placeholder }, opts)) as string | undefined;
	}

	async editor(title: string, prefill?: string, opts?: ExtensionUIDialogOptions): Promise<string | undefined> {
		return (await this.waitDialog("ui-editor", { title, prefill }, opts)) as string | undefined;
	}

	/**
	 * Ask a whole batch at once so the phone can move between questions and submit once.
	 * Missing/partial batches fall back to the sequential path when this returns undefined.
	 */
	async askQuestions(requests: readonly QuestionRequest[], opts?: ExtensionUIDialogOptions): Promise<QuestionAnswer[] | undefined> {
		const payload = requests.map((request) => ({
			questionId: request.id,
			question: request.question,
			options: request.options,
			draft: request.draft,
			multiSelect: request.multiSelect,
		}));
		// The batch id is derived from the question ids, so it survives a reopen of the same batch.
		const batchId = `qa-${createHash("sha256").update(requests.map(request => request.id).join(",")).digest("hex").slice(0, 16)}`;
		const result = (await this.waitDialog("ui-batch", { batchId, questions: payload, canDefer: requests.every(request => request.canDefer) }, opts)) as unknown;
		if (!result || typeof result !== "object" || !("answers" in result) || !Array.isArray(result.answers))
			return undefined;
		const answers: QuestionAnswer[] = [];
		for (const raw of result.answers) {
			if (!Value.Check(Answer, raw)) answers.push({ status: "cancelled" });
			else answers.push(raw as QuestionAnswer);
		}
		return answers.length === requests.length ? answers : undefined;
	}

	/** Display a question (TUI-agnostic) and resolve its answer. */
	async question(request: QuestionRequest, opts?: ExtensionUIDialogOptions): Promise<QuestionAnswer> {
		// 注意: payload 里不能用 `id` 字段名——waitDialog 发送的是 { id, ...payload },
		// pi 的问题 id 会经 spread 覆盖对话框 id(dlg-N), 导致手机回传的 id 在 pending
		// 表里查不到, 回答永远失败("对话框不存在或已超时")。pi 的问题 id 用 questionId 传。
		const result = (await this.waitDialog("ui-question", {
			questionId: request.id,
			question: request.question,
			options: request.options,
			multiSelect: request.multiSelect,
			canDefer: request.canDefer,
			draft: request.draft,
		}, opts));
		// WS answers are untrusted; a dismissal, abort or invalid payload is not an answer.
		if (!Value.Check(Answer,result) || (result.status === "deferred" && !request.canDefer)) return {status:"cancelled"};
		return result;
	}

	notify(message: string, type?: "info" | "warning" | "error"): void {
		// tone 而非 type: 避免与消息的 type 字段在 getSend 的 spread 里冲突。
		this.send()("ui-notify", { message, tone: type ?? "info" });
	}

	setStatus(key: string, text: string | undefined): void {
		this.send()("ui-status", { key, text });
	}

	// ---- TUI-only surface: no-oped for the phone ----
	onTerminalInput(_handler: (data: string) => unknown): () => void {
		return () => {};
	}
	setWorkingMessage(_message?: string): void {}
	setWorkingVisible(_visible: boolean): void {}
	setWorkingIndicator(_options?: unknown): void {}
	setHiddenThinkingLabel(_label?: string): void {}
	setWidget(_key: string, _content: unknown, _options?: ExtensionWidgetOptions): void {}
	setFooter(_factory?: unknown): void {}
	setHeader(_factory?: unknown): void {}
	setTitle(_title: string): void {}
	async custom<T>(_factory: unknown, _options?: unknown): Promise<T> {
		return undefined as T;
	}
	pasteToEditor(_text: string): void {}
	setEditorText(_text: string): void {}
	getEditorText(): string {
		return "";
	}
	addAutocompleteProvider(_factory: unknown): void {}
	setEditorComponent(_factory?: unknown): void {}
	getEditorComponent(): undefined {
		return undefined;
	}
	get theme(): Theme {
		return defaultTheme;
	}
	getAllThemes(): { name: string; path: string | undefined }[] {
		return [];
	}
	getTheme(_name: string): Theme | undefined {
		return undefined;
	}
	setTheme(_theme: string | Theme): { success: boolean; error?: string } {
		return { success: false, error: "Theme switching is not available on the phone" };
	}
	getToolsExpanded(): boolean {
		return false;
	}
	setToolsExpanded(_expanded: boolean): void {}
}
