// Task books kept from the earlier plan flow: read-only records whose acceptance rows map to tasks.
import { type Static, Type } from "typebox";
import { Id, Text, type Requirements } from "./task-edit.mts";

const Line = Type.String({ minLength: 1, maxLength: 300, pattern: "\\S" });
const Paragraph = Type.String({ minLength: 1, maxLength: 2000, pattern: "\\S" });
export const Acceptance = Type.Object(
	{
		id: Type.String({ pattern: "^A[0-9]{1,2}$" }),
		text: Line,
		check: Paragraph,
		// The automated half of the check: a command, an assertion or a file that proves it.
		auto: Type.Optional(Paragraph),
	},
	{ additionalProperties: false },
);
export const Item = Type.Object(
	{
		text: Line,
		acceptance: Type.Array(Type.String({ pattern: "^A[0-9]{1,2}$" }), { maxItems: 8 }),
		depends: Type.Optional(Type.Array(Type.Integer({ minimum: 0, maximum: 19 }), { maxItems: 8, uniqueItems: true })),
	},
	{ additionalProperties: false },
);
// What the model submits in plan mode. No ids yet: the backend owns identity.
export const Draft = Type.Object(
	{
		requirement: Id,
		title: Line,
		purpose: Paragraph,
		outcome: Paragraph,
		current: Paragraph,
		scope: Type.Array(Line, { minItems: 1, maxItems: 12 }),
		outOfScope: Type.Array(Line, { maxItems: 12 }),
		risks: Type.Array(Line, { maxItems: 12 }),
		permissions: Type.Array(Line, { maxItems: 12 }),
		acceptance: Type.Array(Acceptance, { minItems: 1, maxItems: 20 }),
		breakdown: Type.Array(Item, { minItems: 1, maxItems: 20 }),
	},
	{ additionalProperties: false },
);
export type Draft = Static<typeof Draft>;
const Approval = Type.Object(
	{
		at: Type.String(),
		mode: Type.Union([Type.Literal("plan"), Type.Literal("execute")]),
		model: Type.Optional(Text),
		thinking: Type.Optional(Text),
	},
	{ additionalProperties: false },
);
const Change = Type.Object(
	{
		field: Type.String(),
		kind: Type.Union([Type.Literal("added"), Type.Literal("removed"), Type.Literal("changed")]),
		was: Type.Optional(Type.String()),
		now: Type.Optional(Type.String()),
	},
	{ additionalProperties: false },
);
export const Book = Type.Object(
	{
		id: Type.String({ pattern: "^B[A-Z0-9]{5}$" }),
		version: Type.Integer({ minimum: 1 }),
		status: Type.Union([Type.Literal("draft"), Type.Literal("approved")]),
		draft: Draft,
		tasks: Type.Array(Type.String({ pattern: "^[A-Z][0-9]{2,}$" })),
		approval: Type.Optional(Approval),
		/** What changed against the previous version of the same requirement. */
		changes: Type.Optional(Type.Array(Change)),
		baseVersion: Type.Optional(Type.Integer({ minimum: 1 })),
	},
	{ additionalProperties: false },
);
export type Book = Static<typeof Book>;
export type VerdictState = "todo" | "running" | "met" | "blocked";
export type Verdict = { state: VerdictState; tasks: Requirements };

export function verdict(book: Book, rows: Requirements): Record<string, Verdict> {
	const byId = new Map(rows.map(row => [row.id, row]));
	return Object.fromEntries(
		book.draft.acceptance.map(row => {
			const tasks = book.draft.breakdown.flatMap((item, index) => {
				const id = book.tasks[index];
				const task = id ? byId.get(id) : undefined;
				return task && item.acceptance.includes(row.id) ? [task] : [];
			});
			const state: VerdictState = !tasks.length || tasks.some(task => task.status === "blocked")
				? "blocked"
				: tasks.every(task => task.status === "done")
					? "met"
					: tasks.some(task => task.status === "active")
						? "running"
						: "todo";
			return [row.id, { state, tasks }];
		}),
	);
}
