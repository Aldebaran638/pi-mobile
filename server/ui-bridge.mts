// MobileUIContext — bridges pi's ExtensionUIContext to the phone over WebSocket.
// pi's interactive collaboration features (question.ask, plan.submit, shell.*,
// tool permissions) call ui.select/confirm/input/editor/notify/setStatus. This
// implementation sends those as WS messages and awaits the phone's answer via a
// pending promise (with abort + timeout so the agent never hangs on an unanswered
// dialog). All TUI-only surface (widgets, footer, themes, custom components) is
// no-oped: the phone renders its own HTML UI.
import type {
	ExtensionUIContext,
	ExtensionUIDialogOptions,
	ExtensionWidgetOptions,
} from "@earendil-works/pi-coding-agent/core/extensions/types";
import type { Theme } from "@earendil-works/pi-coding-agent/modes/interactive/theme/theme";
import { theme as defaultTheme } from "@earendil-works/pi-coding-agent/modes/interactive/theme/theme";

/** A blocking dialog waiting for the phone's answer. */
interface PendingDialog {
	resolve: (value: unknown) => void;
	timer: ReturnType<typeof setTimeout>;
	signal?: AbortSignal;
	abortListener?: () => void;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export type UiSend = (type: string, payload: Record<string, unknown>) => void;

export class MobileUIContext implements ExtensionUIContext {
	private readonly send: () => UiSend;
	private readonly pending = new Map<string, PendingDialog>();
	private seq = 0;

	/** @param getSend returns the current WS send function (no-op when disconnected). */
	constructor(getSend: () => UiSend) {
		this.send = getSend;
	}

	/** Resolve a pending dialog by id. Returns false if the id is unknown/expired. */
	answer(id: string, value: unknown): boolean {
		const entry = this.pending.get(id);
		if (!entry) return false;
		clearTimeout(entry.timer);
		if (entry.signal && entry.abortListener) entry.signal.removeEventListener("abort", entry.abortListener);
		this.pending.delete(id);
		entry.resolve(value);
		return true;
	}

	/** Number of dialogs currently waiting on the phone (for diagnostics). */
	get pendingCount(): number {
		return this.pending.size;
	}

	/** Abort every pending dialog (e.g. when the session is closed or the WS drops). */
	discardAll(): void {
		for (const id of [...this.pending.keys()]) {
			const entry = this.pending.get(id)!;
			clearTimeout(entry.timer);
			if (entry.signal && entry.abortListener) entry.signal.removeEventListener("abort", entry.abortListener);
			this.pending.delete(id);
			entry.resolve(undefined);
		}
	}

	private waitDialog(type: string, payload: Record<string, unknown>, opts?: ExtensionUIDialogOptions): Promise<unknown> {
		const id = `dlg-${++this.seq}`;
		return new Promise<unknown>((resolve) => {
			const entry: PendingDialog = { resolve, timer: setTimeout(() => undefined, 0), signal: opts?.signal };
			const dismiss = (value: unknown) => {
				clearTimeout(entry.timer);
				if (entry.signal && entry.abortListener) entry.signal.removeEventListener("abort", entry.abortListener);
				this.pending.delete(id);
				resolve(value);
			};
			if (entry.signal?.aborted) {
				entry.timer = setTimeout(() => dismiss(undefined), 0);
				return;
			}
			if (entry.signal) {
				entry.abortListener = () => dismiss(undefined);
				entry.signal.addEventListener("abort", entry.abortListener, { once: true });
			}
			entry.timer = setTimeout(() => dismiss(undefined), opts?.timeout ?? DEFAULT_TIMEOUT_MS);
			this.pending.set(id, entry);
			this.send()(type, { id, ...payload });
		});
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

	/** Display a question (TUI-agnostic) and resolve its answer. */
	async question(request: {
		id: string;
		question: string;
		options?: { label: string; description?: string }[];
		multiSelect: boolean;
		canDefer: boolean;
		draft?: { selectedOptions: number[]; customAnswer: string; text: string };
	}, opts?: ExtensionUIDialogOptions): Promise<{
		status: "answered" | "deferred" | "cancelled" | "skipped";
		answer?: string;
		option?: number;
		options?: number[];
		customAnswer?: string;
		draft?: { selectedOptions: number[]; customAnswer: string; text: string };
	}> {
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
		}, opts)) as
			| {
				status: "answered" | "deferred" | "cancelled" | "skipped";
				answer?: string;
				option?: number;
				options?: number[];
				customAnswer?: string;
				draft?: { selectedOptions: number[]; customAnswer: string; text: string };
			}
			| undefined;
		// 超时/中止/会话关闭时 waitDialog 会 resolve undefined; pi 侧直接读
		// answer.status 会崩溃(Cannot read properties of undefined)。映射为 cancelled 兜底,
		// 与 TUI 的中止语义一致。
		return result ?? { status: "cancelled" };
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
	getEditorComponent(): unknown {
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
