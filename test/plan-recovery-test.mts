// A submitted plan that was never approved stays pending, and says so after a restart.
import assert from "node:assert/strict";
import { awaitingPlan, planRestoreNotice } from "../server/agent/collaboration.mts";

const state = (data: unknown) => ({ type: "custom", customType: "collaboration-plan-state", data });
const approved = (planId: string) => ({ type: "custom_message", customType: "approved-plan", details: { planId } });
const plan = { id: "p1", markdown: "# Plan\n\nDo the thing." };

assert.equal(awaitingPlan([]), undefined, "no plan state means nothing pending");
assert.equal(
  awaitingPlan([state({ active: false, plan })]),
  undefined,
  "a plan outside plan mode is not awaiting approval",
);
assert.equal(
  awaitingPlan([state({ active: true, plan: { id: "p1", markdown: "   " } })]),
  undefined,
  "an empty plan is not reviewable",
);
assert.equal(awaitingPlan([state({ active: true, plan })]), plan.markdown, "a submitted plan stays pending");
assert.equal(
  awaitingPlan([state({ active: true, plan }), approved("p1")]),
  undefined,
  "an approved plan is not offered again",
);
assert.equal(
  awaitingPlan([state({ active: true, plan }), approved("older")]),
  plan.markdown,
  "approval of a different plan does not cover this one",
);
assert.equal(
  awaitingPlan([
    state({ active: true, plan }),
    { type: "custom_message", customType: "collaboration-question" },
    approved("p1"),
    state({ active: false }),
  ]),
  undefined,
  "leaving plan mode clears the pending review",
);
assert.equal(planRestoreNotice(false, true), undefined, "no plan means no notice");
assert.match(planRestoreNotice(true, true) ?? "", /不会自动执行/);
assert.match(planRestoreNotice(true, false) ?? "", /原模型不可用/);
assert.match(planRestoreNotice(true, false) ?? "", /不会自动换模型/);
console.log("PASS plan text, mode and approval are read from history without auto-executing");
