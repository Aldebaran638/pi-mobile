// Tool selection: only registered tools, protected names refused, nothing registered or granted by it.
import assert from "node:assert/strict";
import { applyToolSelection } from "../server/agent/tool-selection.mts";

function stubSession(names: string[], active: string[]) {
	const state = { active: [...active] };
	const calls: string[][] = [];
	return {
		state,
		calls,
		getAllTools: () => names.map((name) => ({ name })),
		getActiveToolNames: () => [...state.active],
		setActiveToolsByName: (next: string[]) => {
			calls.push(next);
			state.active = next;
		},
	};
}

const session = stubSession(["read", "bash", "edit", "fetch", "designer"], ["read", "bash", "edit"]);

// --- turning a tool off takes it out of the next request ----------------------------------------------
const off = applyToolSelection(session, { disable: ["bash"] });
assert.equal(off.changed, true);
assert.deepEqual(off.active, ["edit", "read"]);
assert.deepEqual(session.calls, [["edit", "read"]], "the session is updated once, with the sorted result");

// --- turning a registered tool on adds it, including an extension tool --------------------------------
const on = applyToolSelection(session, { enable: ["fetch", "designer"] });
assert.deepEqual(on.active, ["designer", "edit", "fetch", "read"]);
assert.deepEqual(on.rejected, []);

// --- unregistered names are refused instead of invented -----------------------------------------------
const unknown = applyToolSelection(session, { enable: ["teleport"] });
assert.deepEqual(unknown.rejected, [{ name: "teleport", reason: "未在此会话注册" }]);
assert.equal(unknown.changed, false, "a refused name changes nothing");
assert.deepEqual(session.state.active, ["designer", "edit", "fetch", "read"]);

// --- host management stays a guard, not a switch ------------------------------------------------------
for (const name of ["mobile.restart", "mobile.validate"]) {
	const refused = applyToolSelection(session, { enable: [name], disable: [name] });
	assert.match(refused.rejected[0]?.reason ?? "", /程序保护/);
	assert.equal(refused.changed, false);
}
assert.ok(!session.state.active.includes("mobile.restart"), "a guard is never activated as a tool");

// --- asking for what is already true is not a change --------------------------------------------------
const again = applyToolSelection(session, { enable: ["read"] });
assert.equal(again.changed, false);
assert.equal(session.calls.length, 2, "no write when the selection already matches");

// --- two sessions do not share state ------------------------------------------------------------------
const other = stubSession(["read", "bash"], ["read", "bash"]);
applyToolSelection(other, { disable: ["bash"] });
assert.deepEqual(other.state.active, ["read"]);
assert.deepEqual(session.state.active, ["designer", "edit", "fetch", "read"], "another session keeps its own selection");

// --- the result is a tool list, never a permission decision -------------------------------------------
const result = applyToolSelection(stubSession(["read", "bash"], ["read", "bash"]), { disable: ["read", "bash"] });
assert.deepEqual(result.active, [], "an empty selection is allowed: the model simply gets no tools");
assert.ok(!("allowed" in result), "the selection carries no grant; permissions stay where they were");

console.log("PASS tool selection: registered only, protected refused, per-session, no permission change");