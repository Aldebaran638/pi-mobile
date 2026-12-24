// The session tool view: registered tools with their real origin, and only the events an extension registered.
import assert from "node:assert/strict";
import { listSessionTools } from "../server/sessions/session-tools.mts";

const info = (path: string, source = "builtin", scope = "user", origin = "top-level") => ({ path, source, scope, origin });

const session = {
	getAllTools: () => [
		{ name: "read", description: "Read a file", sourceInfo: info("builtin:read") },
		{ name: "bash", description: "Run a command", sourceInfo: info("builtin:bash") },
		{ name: "fetch", description: "Fetch a page", sourceInfo: info("builtin:fetch") },
		{
			name: "designer",
			description: "Consult a designer",
			sourceInfo: info("/home/u/.pi/agent/extensions/lab/designer.ts", "lab", "user", "package"),
		},
		{
			name: "observe",
			description: "Watch a turn",
			sourceInfo: info("/home/u/project/.pi/extensions/observe.ts", "project-ext", "project", "top-level"),
		},
	],
	getActiveToolNames: () => ["read", "bash", "designer"],
	resourceLoader: {
		getExtensions: () => ({
			extensions: [
				{
					path: "/home/u/.pi/agent/extensions/lab/designer.ts",
					sourceInfo: info("/home/u/.pi/agent/extensions/lab/designer.ts", "lab", "user", "package"),
					handlers: new Map<string, unknown[]>([["before_turn", []], ["tool_result", []]]),
					tools: new Map<string, unknown>([["designer", {}]]),
					commands: new Map<string, unknown>(),
				},
				{
					// Registered no handler at all: it must not be shown as listening to anything.
					path: "/home/u/project/.pi/extensions/observe.ts",
					sourceInfo: info("/home/u/project/.pi/extensions/observe.ts", "project-ext", "project", "top-level"),
					handlers: new Map<string, unknown[]>(),
					tools: new Map<string, unknown>([["observe", {}]]),
					commands: new Map<string, unknown>([["/observe", {}]]),
				},
			],
			errors: [{ path: "/home/u/project/.pi/extensions/broken.ts", error: "SyntaxError" }],
			warnings: [{ path: "/home/u/.pi/agent/extensions/lab/designer.ts", warning: "deprecated field" }],
		}),
	},
};

const view = listSessionTools(session);

// Built-ins first, then extensions, each group by name.
assert.deepEqual(view.tools.map((tool) => tool.name), ["bash", "fetch", "read", "designer", "observe"]);
assert.ok(view.tools.slice(0, 3).every((tool) => tool.builtin), "the built-ins are marked as such");
assert.ok(!view.tools.find((tool) => tool.name === "designer")?.builtin);

// Active follows the session, not the registry.
assert.equal(view.tools.find((tool) => tool.name === "read")?.active, true);
assert.equal(view.tools.find((tool) => tool.name === "fetch")?.active, false, "a registered but unused tool is inactive");
assert.equal(view.tools.find((tool) => tool.name === "observe")?.active, false);

// Each tool keeps the real source it came from.
const designer = view.tools.find((tool) => tool.name === "designer");
assert.equal(designer?.source, "lab");
assert.equal(designer?.origin, "package");
assert.equal(view.tools.find((tool) => tool.name === "observe")?.scope, "project");

// Extensions report only what they registered; the empty one claims no events.
assert.deepEqual(view.extensions.map((extension) => extension.path), [
	"/home/u/.pi/agent/extensions/lab/designer.ts",
	"/home/u/project/.pi/extensions/observe.ts",
]);
const lab = view.extensions[0];
assert.deepEqual(lab?.events, ["before_turn", "tool_result"]);
assert.deepEqual(lab?.tools, ["designer"]);
assert.deepEqual(lab?.commands, []);
const observer = view.extensions[1];
assert.deepEqual(observer?.events, [], "supported event names are not reported as registered handlers");
assert.deepEqual(observer?.commands, ["/observe"]);

// Load errors and warnings travel with the snapshot instead of disappearing.
assert.deepEqual(view.errors, [{ path: "/home/u/project/.pi/extensions/broken.ts", error: "SyntaxError" }]);
assert.equal(view.warnings.length, 1);

// An empty session is a valid snapshot, not an error.
const empty = listSessionTools({ getAllTools: () => [], getActiveToolNames: () => [], resourceLoader: { getExtensions: () => ({ extensions: [] }) } });
assert.deepEqual(empty.tools, []);
assert.deepEqual(empty.extensions, []);
assert.equal(empty.errors.length, 0);

// Mobile's own handling is listed apart from extensions, with when it runs and where it lives.
assert.deepEqual(view.handlers.map((handler) => handler.id), ["approval", "nudge", "backlog", "resume", "compaction"]);
for (const handler of view.handlers) {
	assert.ok(handler.label && handler.timing && handler.source, `${handler.id} names its timing and source`);
	assert.match(handler.timing, /前|后|时/, `${handler.id} says when it runs`);
}

console.log("PASS session tools: real origin per tool, activation from the session, only registered events");