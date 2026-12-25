// Mobile question.ask schema: one question or 1–8 grouped questions, with group-level delivery.
// Older clients may put delivery on each item; uniform per-item delivery is normalized, conflicts rejected.
import { type Static, Type } from "typebox";
import type { ToolUseAction } from "./pi.mts";

const Delivery = Type.Union([Type.Literal("foreground"), Type.Literal("background")]);
const Option = Type.Object({
	label: Type.String({ minLength: 1, maxLength: 100 }),
	description: Type.Optional(Type.String({ maxLength: 500 })),
}, { additionalProperties: false });
const Fields = {
	question: Type.String({ minLength: 1, maxLength: 4096 }),
	options: Type.Optional(Type.Array(Option, { minItems: 2, maxItems: 8 })),
	multiSelect: Type.Optional(Type.Boolean({ description: "Allow multiple options to be selected. Default false." })),
};
const Item = Type.Object({ ...Fields, delivery: Type.Optional(Delivery) }, { additionalProperties: false });
const Single = Type.Object({ ...Fields, delivery: Type.Optional(Delivery) }, { additionalProperties: false });
const Batch = Type.Object({
	delivery: Type.Optional(Delivery),
	questions: Type.Array(Item, { minItems: 1, maxItems: 8 }),
}, { additionalProperties: false });

export const QUESTION_PARAMETERS = Type.Union([Single, Batch]);
type QuestionInput = Static<typeof QUESTION_PARAMETERS>;

/** Wrap the SDK question.ask action with the unified mobile schema and delivery normalization. */
export function mobileQuestionAction(base: ToolUseAction): ToolUseAction {
	return {
		description: [
			"Ask one question {question, options?, multiSelect?, delivery?} or group related decisions in questions: [{question, options?, multiSelect?}] (1–8 questions; set delivery once on the whole group, or give every item the same delivery).",
			"Supply options for single choice, multiSelect for multiple choices, or omit options for free text.",
			"Foreground waits; background returns an ID for later delivery.",
			"Every question states what it blocks (impact), the recommended answer, the alternatives, and which independent work continues meanwhile.",
		].join(" "),
		parameters: QUESTION_PARAMETERS,
		execute: async (input, signal) => {
			const params = input as QuestionInput;
			// Wire input is a schema-checked union; the questions key is the batch discriminator.
			if ("questions" in params) {
				const deliveries = new Set(params.questions.flatMap(item => item.delivery ? [item.delivery] : []));
				if (params.delivery && [...deliveries].some(value => value !== params.delivery))
					throw new Error("delivery 必须整组一致：把 delivery 放到顶层，或让每题相同");
				if (!params.delivery && deliveries.size > 1)
					throw new Error("delivery 必须整组一致：把 delivery 放到顶层，或让每题相同");
				const delivery = params.delivery ?? params.questions[0]?.delivery;
				const items = params.questions.map(({ delivery: _delivery, ...item }) => item);
				if (items.length === 1)
					return base.execute({ ...items[0]!, ...(delivery ? { delivery } : {}) }, signal);
				return base.execute({ questions: items, ...(delivery ? { delivery } : {}) }, signal);
			}
			return base.execute(params, signal);
		},
	};
}
