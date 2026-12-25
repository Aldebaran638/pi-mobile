// A branch-local proposal, never an edit to the running checklist.
import type { AgentSession } from "./pi.mts";
import type { ToolUseAction } from "./pi.mts";
import type { CollaborationControls } from "./pi.mts";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import type { Checklist } from "../tasks/checklist.mts";
import { CHAT_GUIDANCE, PLAN_MODE_RULE } from "../prompts/prompt-defaults.mts";
import { Id, type Requirements, validateTree } from "../tasks/task-edit.mts";

export const chatGuidance = CHAT_GUIDANCE;
export const planPrompt = `${chatGuidance}\n${PLAN_MODE_RULE}`;

/** The same text, but taking whatever the layers decided for this project right now. */
export function planPromptWith(prompts: { texts?: Record<string, string>; disabled?: string[] } = {}): string {
	const get = (id: string, fallback: string) =>
		prompts.disabled?.includes(id) ? "" : (prompts.texts?.[id] ?? fallback);
	return [
		get("chat-guidance", CHAT_GUIDANCE),
		get("plan-mode-rule", PLAN_MODE_RULE),
	].filter(Boolean).join("\n");
}
const key = "mobile-plan-draft";
const text = Type.String({ minLength: 1, maxLength: 2048, pattern: "\\S" });
const read = Type.Object({ read: Type.Literal(true) }, { additionalProperties: false });
const detail = Type.Object({
	read: Type.Object({ ids: Type.Array(Id, { minItems: 1, maxItems: 200 }) }, { additionalProperties: false }),
}, { additionalProperties: false });
const draftKey = Type.String({ minLength: 1, maxLength: 32, pattern: "^[a-z][a-z0-9_-]*$" });
const requirement = Type.Object({
	id: Type.Optional(text), key: Type.Optional(draftKey), goal: text, outcome: text,
	depends: Type.Optional(Type.Array(Type.String({minLength:1,maxLength:64}), {maxItems:32, uniqueItems:true, description:"Existing prerequisite task IDs or keys of other new requirements in this draft"})),
	steps: Type.Array(text, { minItems: 1, maxItems: 40 }),
	acceptance: Type.Array(text, { minItems: 1, maxItems: 20 }),
}, { additionalProperties: false });
// A dependency may point at an existing task by ID or at another new requirement by its draft key.
function checkDependencies(rows: Requirements, goals: Static<typeof save>["requirements"]) {
	const existing = new Set(rows.map(row => row.id));
	const keys = new Set<string>();
	for (const goal of goals) {
		if (!goal.key) continue;
		if (goal.id) throw new Error("已有需求使用编号，不给草稿键");
		if (keys.has(goal.key)) throw new Error(`草稿键重复：${goal.key}`);
		keys.add(goal.key);
	}
	for (const goal of goals) {
		for (const dep of goal.depends ?? []) {
			if (dep === goal.id || (goal.key && dep === goal.key)) throw new Error("需求不能依赖自己");
			if (!existing.has(dep) && !keys.has(dep)) throw new Error(`依赖的编号或草稿键不存在：${dep}`);
		}
	}
	const synthetic = goals.map((goal, index) => goal.id ? undefined : `#draft-${index}`);
	const resolve = (dep: string) => {
		const index = goals.findIndex(goal => !goal.id && goal.key === dep);
		return index >= 0 ? synthetic[index]! : dep;
	};
	const next = rows.map(row => ({ ...row }));
	const byId = new Map(next.map((row, index) => [row.id, index]));
	goals.forEach((goal, index) => {
		if (!goal.id) {
			next.push({
				id: synthetic[index]!,
				group: "自定义",
				text: goal.goal,
				status: "pending",
				...(goal.depends ? { depends: goal.depends.map(resolve) } : {}),
			});
			return;
		}
		const position = byId.get(goal.id);
		if (position === undefined) return;
		const old = next[position];
		const updated = {
			...old,
			text: goal.goal,
			outcome: goal.outcome,
			acceptance: goal.acceptance,
			status: old.status === "done" ? "active" as const : old.status,
			...(goal.depends !== undefined ? { depends: goal.depends.map(resolve) } : {}),
		};
		delete updated.checks;
		delete updated.proof;
		next[position] = updated;
	});
	// Use the same tree validation as a real edit so a draft cannot contain an unknown target or cycle.
	validateTree(next);
}
const save = Type.Object({
	revision: text, previous: Type.Union([text, Type.Null()]),
	requirements: Type.Array(requirement, { minItems: 1, maxItems: 40 }),
}, { additionalProperties: false });

// A one-line slogan is not an expected result: it must describe observable behaviour in a few sentences.
function checkOutcome(outcome: string) {
	const trimmed = outcome.trim();
	if (trimmed.length < 30) throw new Error("预期结果太短：写清用户会看到什么、能做什么、怎么算对（一段话 3–6 句）");
	const sentences = trimmed.split(/[。；;.!?！？\n]/).filter(part => part.trim().length > 0);
	if (sentences.length < 2) throw new Error("预期结果要写成可核对的行为，至少两句");
}

export function savedPlan(branch: ReturnType<AgentSession["sessionManager"]["getBranch"]>) {
	const drafts = branch.filter(e => e.type === "custom" && e.customType === key);
	const last = drafts.at(-1);
	if (last?.type !== "custom" || !Value.Check(save, last.data)) return undefined;
	const draft = last.data;
	const base = drafts.find(e => e.id === draft.previous);
	const baseline = base?.type === "custom" && Value.Check(save, base.data) ? base.data.requirements : undefined;
	return { ...draft, id: last.id, version: drafts.length, baseline };
}

export function taskDraftAction(session: AgentSession, checklist: Checklist, controls: Pick<CollaborationControls, "active">): ToolUseAction {
	let readMode: string | undefined;
	let readRevision: string | undefined;
	let readDraft: string | null = null;
	return {
		description: "Plan mode only. {read:true} returns a compact board (id, state, short text) plus top-level `revision` and `previous` and your current draft. Use tasks.draft {read:{ids:[...]}} for selected full rows, including outcomes, acceptance, checks, evidence and recorded history. Save proposals with the TOP-LEVEL `revision` and `previous` returned by {read:true}; never use `draft.revision` or `draft.previous` (those belong to the saved draft entry, not the current board). Use id only for existing goals. Give a new prerequisite a lowercase key and reference that key in another requirement's depends; existing prerequisites use task IDs. Never executes tasks.",
		parameters: Type.Union([read, detail, save]),
		execute(input) {
			if (!controls.active) throw new Error("请先进入计划模式");
			const board = checklist.snapshot();
			const branch = session.sessionManager.getBranch();
			const mode = branch.findLast(e => e.type === "custom" && e.customType === "collaboration-plan-state");
			if (!mode) throw new Error("请重新进入计划模式");
			// Looking up a few rows must not refresh the whole-board revision required to save.
			if (Value.Check(detail, input)) return checklist.planDetail(input.read.ids);
			const last = branch.findLast(e => e.type === "custom" && e.customType === key);
			const previous = last?.id ?? null;
			if (Value.Check(read, input)) {
				readMode = mode.id;
				readRevision = board.revision;
				readDraft = previous;
				// Same compact board as tasks.update: the whole tree is never echoed back.
				return { ...checklist.summary(), previous, draft: last?.type === "custom" ? last.data : null };
			}
			if (mode.id !== readMode || readRevision !== board.revision || readDraft !== previous)
				throw new Error("请用 tasks.draft {read:true} 重新读取当前任务表和草稿（保存用顶层 revision 与 previous）");
			if (!Value.Check(save, input)) throw new Error("草稿格式错误");
			for (const item of input.requirements) checkOutcome(item.outcome);
			const staleRevision = board.revision !== input.revision;
			const stalePrevious = previous !== input.previous;
			if (staleRevision || stalePrevious) {
				const fields = [staleRevision ? "revision" : "", stalePrevious ? "previous" : ""].filter(Boolean).join("、");
				throw new Error(`${fields} 已变更，请重新读取：保存必须用 tasks.draft {read:true} 返回的顶层 revision 与 previous（不要用 draft.revision / draft.previous）`);
			}
			const ids = new Set<string>();
			for (const goal of input.requirements) {
				if (!goal.id) continue;
				if (ids.has(goal.id) || !board.project.some(row => row.id === goal.id && !row.parent)) throw new Error("需求编号重复或不存在");
				ids.add(goal.id);
			}
			checkDependencies(board.project, input.requirements);
			readDraft = session.sessionManager.appendCustomEntry(key, input);
			checklist.plan = savedPlan(session.sessionManager.getBranch());
			checklist.onChange?.();
			return { status: "draft", previous: readDraft, revision: board.revision };
		},
	};
}
