// Mobile question-ask extension for the dev container's Pi. Registers a question_ask tool so
// the model can ask the user a question. The question is relayed to the phone via the Pi's
// extension_ui_request (input or select), and the phone's answer is returned to the model.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface QuestionOption {
	label: string;
	description?: string;
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "question_ask",
		description:
			"Ask the user a question and wait for their answer. Use this when you need a decision, " +
			"clarification, or confirmation from the user before continuing. If you provide options, " +
			"the user picks one; otherwise they type a free-form answer.",
		parameters: {
			type: "object",
			properties: {
				question: { type: "string", description: "The question to ask the user." },
				options: {
					type: "array",
					description: "Optional list of choices. Omit for a free-form answer.",
					items: {
						type: "object",
						properties: {
							label: { type: "string" },
							description: { type: "string" },
						},
						required: ["label"],
					},
				},
			},
			required: ["question"],
		},
		execute: async (_id, params: { question: string; options?: QuestionOption[] }, _signal, _onUpdate, ctx: { ui: { select: (t: string, o: string[]) => Promise<string | undefined>; input: (t: string, p: string) => Promise<string | undefined> } }) => {
			const options = Array.isArray(params.options) ? params.options : undefined;
			let answer: string | undefined;
			if (options && options.length > 0) {
				// With options: the user picks one via a select dialog.
				const labels = options.map((o) => o.label);
				answer = await ctx.ui.select(params.question, labels);
			} else {
				// Without options: the user types a free-form answer via an input dialog.
				answer = await ctx.ui.input(params.question, "");
			}
			if (answer === undefined) {
				return { content: [{ type: "text", text: "用户取消了回答，没有给出答复。" }] };
			}
			return { content: [{ type: "text", text: `用户回答：${answer}` }] };
		},
	});
}
