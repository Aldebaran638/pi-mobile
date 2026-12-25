// question.ask accepts one question or a 1–8 question array; delivery normalizes at group level.
import assert from "node:assert/strict";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { mobileQuestionAction } from "../server/agent/question-action.mts";

const calls: Record<string, unknown>[] = [];
const action = mobileQuestionAction({
	description: "",
	parameters: Type.Any(),
	execute: (input) => {
		calls.push(input);
		return { ok: true };
	},
});
const option = { label: "A" };

assert.equal(Value.Check(action.parameters, { question: "Single?", options: [option, { label: "B" }] }), true);
assert.equal(Value.Check(action.parameters, { questions: [{ question: "Only?", options: [option, { label: "B" }], delivery: "background" }] }), true);
assert.equal(Value.Check(action.parameters, { questions: [{ question: "A?" }, { question: "B?" }], delivery: "background" }), true);
assert.equal(Value.Check(action.parameters, { questions: [] }), false);
assert.equal(Value.Check(action.parameters, { questions: [{ question: "A?" }], bogus: true }), false);

await action.execute({ questions: [{ question: "Only?", options: [option, { label: "B" }], delivery: "background" }] } as never);
assert.deepEqual(calls.at(-1), { question: "Only?", options: [option, { label: "B" }], delivery: "background" }, "single-item batch goes through the single-question path");

await action.execute({ questions: [{ question: "A?" }, { question: "B?", delivery: "background" }], delivery: "background" } as never);
assert.deepEqual(calls.at(-1), { questions: [{ question: "A?" }, { question: "B?" }], delivery: "background" });

await assert.rejects(
	() => action.execute({ questions: [{ question: "A?", delivery: "background" }, { question: "B?", delivery: "foreground" }] } as never),
	/delivery 必须整组一致/,
);
await assert.rejects(
	() => action.execute({ questions: [{ question: "A?", delivery: "background" }], delivery: "foreground" } as never),
	/delivery 必须整组一致/,
);
assert.match(action.description, /questions: \[\{question, options\?, multiSelect\?\}\] \(1–8 questions/);
assert.match(action.description, /set delivery once on the whole group/);
console.log("PASS question.ask unified schema: single, 1–8 batch, delivery normalization and conflict errors");
