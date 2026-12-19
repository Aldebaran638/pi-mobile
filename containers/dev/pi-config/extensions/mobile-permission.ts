// Mobile permission extension for the dev container's Pi. Intercepts tool calls and asks the
// user (via the phone) for permission before tools that modify the system run. Tools on the
// allow list (read-only) run without asking; everything else needs a confirm dialog on the phone.
import type { ExtensionAPI, ExtensionContext, ToolCallEvent } from "@earendil-works/pi-coding-agent";

// Tools that never need permission (read-only or safe).
const ALLOWED_TOOLS = new Set([
	"read", "grep", "find", "ls", "glob", "question_ask", "task_board", "plan",
	"terminal.list", "terminal.read", "permission.explain",
]);

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event: ToolCallEvent, ctx: ExtensionContext) => {
		const toolName = event.toolName ?? "";
		// Read-only tools run without asking.
		if (ALLOWED_TOOLS.has(toolName)) return;
		// For tools that modify the system, ask the user for permission.
		const description = `工具 ${toolName} 要执行：${JSON.stringify(event.input ?? {}).slice(0, 200)}`;
		const approved = await ctx.ui.confirm(`需要权限`, description, { timeout: undefined });
		if (!approved) {
			return { block: true, reason: `用户拒绝了 ${toolName} 的权限` };
		}
		// Approved: allow the tool to run.
		return;
	});
}
