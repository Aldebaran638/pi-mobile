// Durable outbox for the phone. A Pi queue_update is NOT a delivery receipt: it precedes message persistence.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { AgentSession, AgentSessionEvent } from "../agent/pi.mts";
import type { ImageContent } from "../agent/pi.mts";
import { storeQueueUploads } from "./queue-uploads.mts";

const FileInfo = Type.Object({
	name: Type.String(),
	mime: Type.String(),
	isImage: Type.Boolean(),
	path: Type.String(),
	size: Type.Integer(),
});
export type QueueFile = Static<typeof FileInfo>;
const Item = Type.Object({
	id: Type.String(),
	text: Type.String(),
	input: Type.String(),
	expanded: Type.String(),
	files: Type.Array(FileInfo),
	images: Type.Array(Type.Object({ type: Type.Literal("image"), data: Type.String(), mimeType: Type.String() })),
});
const Saved = Type.Object({
	version: Type.Literal(1),
	sessionId: Type.String(),
	steering: Type.Array(Item),
	followUp: Type.Array(Item),
});
type Outbox = Static<typeof Saved>;
type Pending = Static<typeof Item>;
type Lane = "steering" | "followUp";
type Zone = Lane;
const lanes = ["steering", "followUp"] as const;
const admission = new AsyncLocalStorage<{ id: string; claimed: boolean; text: string; input: string; files: QueueFile[]; images: ImageContent[] }>();
export type Delivery = "saved" | "pending" | "unknown" | "missing";

function receipt(message: unknown) {
	if (message && typeof message === "object" && "mobileQueueId" in message && typeof message.mobileQueueId === "string")
		return message.mobileQueueId;
}

function view({ id, text, files }: Pending) {
	return { id, text, files };
}

export class MessageQueue {
	private readonly session: AgentSession;
	private readonly file: string;
	/** True when this queue was loaded from disk, i.e. it survived a previous process. */
	private readonly restored: boolean;
	private readonly pending: Outbox;
	private readonly active: Record<Lane, Pending[]> = { steering: [], followUp: [] };
	private restoring?: Pending;
	private activation?: AbortController;
	private readonly notify: (message: string) => void;
	private readonly update: () => void;
	private readonly unsubscribe: () => void;
	held = false;
	asking = false;
	failed = false;
	// 交接时挂起：消息已从 Pi 的内存队列摘出，但仍在 pending 里，由手交接力带走。
	private detached = false;

	private readonly delivered = new Set<string>();
	private readonly sending = new Map<string, () => void>();
	private syncing = false;

	status(id: string): Delivery {
		if (this.delivered.has(id)) return "saved";
		if (lanes.some(lane => this.pending[lane].some(item => item.id === id))) return this.failed ? "unknown" : "saved";
		return this.sending.has(id) ? "pending" : "missing";
	}

	constructor(directory: string, session: AgentSession, notify: (message: string) => void, update: () => void) {
		this.session = session;
		this.notify = notify;
		this.update = update;
		const name = createHash("sha256").update(path.resolve(session.sessionFile!)).digest("hex");
		this.file = path.join(directory, `${name}.json`);
		this.pending = { version: 1, sessionId: session.sessionId, steering: [], followUp: [] };
		for (const entry of session.sessionManager.getEntries()) {
			if (entry.type !== "message" || entry.message.role !== "user") continue;
			const id = receipt(entry.message);
			if (id) this.delivered.add(id);
		}
		this.restored = fs.existsSync(this.file);
		if (fs.existsSync(this.file)) {
			const raw: unknown = JSON.parse(fs.readFileSync(this.file, "utf8"));
			if (!Value.Check(Saved, raw) || raw.sessionId !== session.sessionId)
				throw new Error("队列文件损坏或会话不匹配，已保留原文件");
			// A crash can occur after appendMessage and before removal from the outbox. Check all branches.
			this.updatedAt = fs.statSync(this.file).mtimeMs;
			for (const kind of lanes) this.pending[kind] = raw[kind].filter((item) => !this.delivered.has(item.id));
			this.held = this.count > 0;
			if (this.count !== raw.steering.length + raw.followUp.length) this.save();
		}
		// AgentSession subscribes first and synchronously persists message_end before our listener runs.
		this.unsubscribe = session.agent.subscribe((event) => {
			if (event.type === "message_start" && event.message.role === "user") {
				const source = admission.getStore();
				if (source && !source.claimed && !receipt(event.message)) {
					source.claimed = true;
					Object.assign(event.message, { mobileQueueId: source.id });
				}
			}
			if (event.type !== "message_end" || event.message.role !== "user") return;
			const id = receipt(event.message);
			if (!id) return;
			const leaf = session.sessionManager.getLeafEntry();
			if (leaf?.type !== "message" || leaf.message !== event.message) return;
			this.delivered.add(id);
			this.sending.get(id)?.();
			this.sending.delete(id);
			for (const kind of lanes) {
				const index = this.pending[kind].findIndex((item) => item.id === id);
				if (index < 0) continue;
				this.pending[kind].splice(index, 1);
				if (!this.count) this.held = false;
				this.save();
				this.update();
				break;
			}
		});
	}

	dispose() {
		this.activation?.abort();
		this.unsubscribe();
	}
	get count() {
		return this.pending.steering.length + this.pending.followUp.length;
	}
	get busy() {
		return !!this.activation || this.syncing;
	}
	get ids() {
		return lanes.flatMap((kind) => this.pending[kind].map((item) => `${kind}:${item.id}`));
	}
	get canTransfer() {
		// Never re-run extension input handlers or slash commands without a user decision.
		return (
			!this.failed &&
			!this.busy &&
			(!this.count ||
				(!this.session.extensionRunner.hasHandlers("input") &&
					lanes.every((kind) =>
						this.pending[kind].every((item) => !item.input.startsWith("/") && item.input === item.expanded),
					)))
		);
	}

	/** Last time this queue changed on disk or in memory; a later stop marker forbids auto-resume. */
	updatedAt = 0;

	/** Undelivered, plain-text input left by a previous process; unrelated to an in-process hold. */
	get autoResumable() {
		return this.restored && this.held && !this.failed && !this.busy && this.count > 0 && this.canTransfer;
	}

	snapshot() {
		return {
			steering: this.pending.steering.map((item) => item.expanded),
			followUp: this.pending.followUp.map((item) => item.expanded),
			steeringItems: this.pending.steering.map(view),
			followUpItems: this.pending.followUp.map(view),
		};
	}

	prompt(
		text: string,
		input: string,
		files: QueueFile[],
		images: ImageContent[],
		streamingBehavior?: "steer" | "followUp",
		id: string = randomUUID(),
		confirmed?: () => void,
	) {
		if (confirmed) this.sending.set(id, confirmed);
		return admission.run({ id, claimed: false, text, input, files, images }, async () => {
			try {
				await this.session.prompt(input, { streamingBehavior, images: images.length ? images : undefined });
			} finally {
				this.sending.delete(id);
			}
		});
	}

	// Pi emits a separate update per enqueue/dequeue. Track FIFO positions, not text equality: two
	// identical messages may carry different images, even in different queues.
	observe(event: Extract<AgentSessionEvent, { type: "queue_update" }>) {
		for (const kind of lanes) {
			const live = this.active[kind];
			const next = event[kind];
			if (next.length < live.length) {
				const message = this.session.agent.state.streamingMessage;
				if (message?.role === "user" && live.length === next.length + 1) {
					// Store the receipt IN the user entry, so a process exit cannot split the two writes.
					Object.assign(message, { mobileQueueId: live.shift()!.id });
				} else live.length = next.length;
			}
			while (live.length < next.length) {
				const expanded = next[live.length];
				const source = admission.getStore();
				const item = this.restoring ?? (source && !source.claimed ? {
					id: source.id, text: source.text, input: source.input, files: source.files, images: source.images, expanded,
				} : { id: randomUUID(), text: expanded, input: expanded, files: [], images: [], expanded });
				if (this.restoring) this.restoring.expanded = expanded;
				if (source && !this.restoring) source.claimed = true;
				live.push(item);
				if (this.restoring) continue;
				this.pending[kind].push(item);
				this.save();
				if (!this.failed) {
					this.sending.get(item.id)?.();
					this.sending.delete(item.id);
				}
			}
		}
	}

	private save() {
		const tmp = `${this.file}.${randomUUID()}.tmp`;
		try {
			if (this.count) {
				fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
				fs.writeFileSync(tmp, JSON.stringify(this.pending), { flag: "wx", mode: 0o600, flush: true });
				fs.renameSync(tmp, this.file);
			} else fs.rmSync(this.file, { force: true });
			this.updatedAt = Date.now();
			this.failed = false;
		} catch {
			this.failed = true;
			try {
				fs.rmSync(tmp, { force: true });
			} catch {}
			this.notify("队列保存失败，请检查磁盘空间与权限。暂不能安全重启。");
		}
	}

	get detachedForHandoff() {
		return this.detached;
	}

	/** 交接请求发出时把消息从 Pi 内存队列摘出：否则当前 run 结束后会顺手把 followUp 拉进来先处理。 */
	suspendForHandoff() {
		if (!this.count || this.busy) return false;
		this.detached = true;
		if (this.session.pendingMessageCount) this.session.clearQueue();
		return true;
	}

	// Abort and failed runs can leave Pi's in-memory queue armed for the next unrelated prompt.
	// Detach the remaining input; only an explicit decision may start it again.
	hold() {
		this.activation?.abort();
		if (!this.count || this.busy) return;
		this.held = true;
		if (this.session.pendingMessageCount) this.session.clearQueue();
	}

	private assertQueueMutable() {
		if (this.busy) throw new Error("队列正在处理，稍后再试");
		if (this.failed) throw new Error("排队消息保存失败，请检查磁盘空间与权限");
	}

	private assertIdleForQueueAction() {
		if (this.busy) throw new Error("队列正在处理，稍后再试");
		if (this.failed) throw new Error("排队消息保存失败，请检查磁盘空间与权限");
		if (!this.session.isIdle || this.session.isStreaming || this.session.isCompacting || this.session.pendingMessageCount)
			throw new Error("AI 正在运行，等这一轮结束再发队列消息");
	}

	private find(id: string): { kind: Zone; item: Pending } | undefined {
		for (const kind of lanes) {
			const item = this.pending[kind].find((item) => item.id === id);
			if (item) return { kind, item };
		}
		return undefined;
	}

	/**
	 * While a turn is running, Pi keeps a second copy of the queue in memory. Rebuild it from the
	 * durable pending list after an edit/delete so the next turn uses the changed text, not the
	 * stale copy. The outer caller has already updated and saved `pending`.
	 */
	private async syncLiveQueues(): Promise<void> {
		this.syncing = true;
		try {
			this.session.clearQueue();
			for (const kind of lanes) {
				for (const item of [...this.pending[kind]]) {
					this.restoring = item;
					try {
						const result =
							kind === "steering"
								? await this.session.steer(item.input, item.images.length ? item.images : undefined)
								: await this.session.followUp(item.input, item.images.length ? item.images : undefined);
						if (result !== "queued") throw new Error("扩展接管了队列消息，请稍后再试");
					} finally {
						this.restoring = undefined;
					}
				}
			}
		} finally {
			this.syncing = false;
		}
	}

	/** Rebuild Pi's in-memory queue after a failed edit so the previous text stays deliverable. */
	private async restoreLiveAfterFailure(live: boolean, rollback: () => void): Promise<void> {
		rollback();
		if (!live) return;
		try {
			await this.syncLiveQueues();
		} catch {
			// The durable pending list still has the rollback state; leave recovery to activation.
			this.held = true;
			if (this.session.pendingMessageCount) this.session.clearQueue();
		}
	}

	private attachmentKey(file: QueueFile): string {
		return file.path || file.name;
	}

	private buildQueueInput(text: string, files: QueueFile[], images: ImageContent[]): string {
		const notes = files.filter(file => !file.isImage).map(file => `\n📎 用户上传了文件 ${this.attachmentKey(file)},请读取处理。`).join("");
		return text ? text + notes : (notes.trim() || (images.length > 0 ? "（用户上传了图片，请查看）" : ""));
	}

	private keptAttachments(item: Pending, keep: unknown): QueueFile[] {
		if (keep === undefined) return [...item.files];
		if (!Array.isArray(keep) || !keep.every(key => typeof key === "string")) throw new Error("附件列表无效，请重新打开排队消息");
		const wanted = new Set(keep as string[]);
		if (wanted.size !== keep.length) throw new Error("附件列表无效，请重新打开排队消息");
		for (const key of keep as string[]) {
			if (!item.files.some(file => this.attachmentKey(file) === key)) throw new Error("排队消息附件已变更，请重新打开");
		}
		return item.files.filter(file => wanted.has(this.attachmentKey(file)));
	}

	/** Edit one queued message, including adding/removing attachments; safe while the AI is generating. */
	async editPending(id: string, text: string, change: { keep?: unknown; files?: unknown } = {}): Promise<void> {
		this.assertQueueMutable();
		const found = this.find(id);
		if (!found) throw new Error("排队消息已不存在");
		if (change.files !== undefined && !Array.isArray(change.files)) throw new Error("附件无效，消息未发送");
		const kept = this.keptAttachments(found.item, change.keep);
		const next = text.trim();
		const uploads = change.files && (change.files as unknown[]).length > 0
			? storeQueueUploads(this.session.sessionManager.getCwd(), change.files as unknown[])
			: { files: [], images: [], notes: "" };
		// Existing image blocks follow the original image files in order; keep those still attached.
		const oldImages = new Map<string, ImageContent>();
		let imageIndex = 0;
		for (const file of found.item.files) {
			if (!file.isImage) continue;
			const image = found.item.images[imageIndex++];
			if (image) oldImages.set(this.attachmentKey(file), image);
		}
		const files: QueueFile[] = [...kept, ...uploads.files];
		const images: ImageContent[] = [
			...kept.filter(file => file.isImage).map(file => oldImages.get(this.attachmentKey(file))).filter((image): image is ImageContent => !!image),
			...uploads.images,
		];
		if (!next && files.length === 0) throw new Error("排队消息不能为空");
		const input = this.buildQueueInput(next, files, images);
		const live = this.session.pendingMessageCount > 0;
		const previous = {
			text: found.item.text, input: found.item.input, expanded: found.item.expanded,
			files: found.item.files, images: found.item.images,
		};
		found.item.text = next;
		found.item.input = input;
		found.item.expanded = input;
		found.item.files = files;
		found.item.images = images;
		try {
			if (live) await this.syncLiveQueues();
		} catch (error) {
			await this.restoreLiveAfterFailure(live, () => Object.assign(found.item, previous));
			throw error;
		} finally {
			this.save();
			this.update();
		}
	}

	/** Remove one queued message without sending it; also works while the AI is generating. */
	async deletePending(id: string): Promise<void> {
		this.assertQueueMutable();
		const found = this.find(id);
		if (!found) throw new Error("排队消息已不存在");
		const live = this.session.pendingMessageCount > 0;
		const index = this.pending[found.kind].indexOf(found.item);
		if (index >= 0) this.pending[found.kind].splice(index, 1);
		if (!this.count) this.held = false;
		try {
			if (live) await this.syncLiveQueues();
		} catch (error) {
			await this.restoreLiveAfterFailure(live, () => {
				if ((found.kind === "steering" || found.kind === "followUp") && index >= 0)
					this.pending[found.kind].splice(index, 0, found.item);
			});
			throw error;
		} finally {
			this.save();
			this.update();
		}
	}

	/** Send the head of the queue as a normal user turn; only while the AI is not running. */
	async sendHead(): Promise<boolean> {
		this.assertIdleForQueueAction();
		const kind: Lane | undefined = this.pending.steering.length ? "steering" : this.pending.followUp.length ? "followUp" : undefined;
		if (!kind) return false;
		const item = this.pending[kind][0]!;
		await this.prompt(item.input, item.input, item.files, item.images, undefined, item.id);
		return true;
	}

	clearHeld() {
		if (!this.held || this.busy || this.session.pendingMessageCount) return;
		fs.rmSync(this.file, { force: true });
		for (const kind of lanes) this.pending[kind] = [];
		this.held = false;
		this.failed = false;
		this.update();
	}

	/** Restore into Pi without starting a model request. The caller owns the wake-up decision. */
	async activate(reason: "handoff" | "confirmed") {
		if (!this.held || this.busy || !this.session.isIdle || this.session.pendingMessageCount)
			throw new Error("队列状态已变化");
		if (reason === "handoff" && !this.canTransfer) throw new Error("队列包含需用户确认的输入");
		if (!this.session.model) throw new Error("请先选择模型再发送排队消息");
		for (const kind of lanes)
			for (const item of this.pending[kind])
				for (const file of item.files) {
					if (file.isImage) continue; // The original image bytes are part of the outbox.
					const saved = path.resolve(this.session.sessionManager.getCwd(), file.path);
					const stat = fs.statSync(saved, { throwIfNoEntry: false });
					if (!stat?.isFile() || stat.size !== file.size) throw new Error(`附件缺失或已变化：${file.name}`);
				}
		const controller = new AbortController();
		this.activation = controller;
		try {
			for (const kind of lanes) {
				for (const item of this.pending[kind]) {
					this.restoring = item;
					// On a cold start, send the first follow-up with the wake-up prompt instead of making a speculative model call.
					const first =
						reason === "confirmed" &&
						kind === "followUp" &&
						!this.pending.steering.length &&
						item === this.pending.followUp[0];
					const deliver = kind === "steering" || first ? "steer" : "followUp";
					const result = await this.session[deliver](item.input, item.images.length ? item.images : undefined);
					controller.signal.throwIfAborted();
					if (result !== "queued") throw new Error("扩展接管了队列消息，已暂停恢复");
				}
			}
			this.held = false;
			this.detached = false;
		} catch (error) {
			this.session.clearQueue();
			throw error;
		} finally {
			this.restoring = undefined;
			this.activation = undefined;
		}
	}
}
