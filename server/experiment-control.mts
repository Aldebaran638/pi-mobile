// Wire the experiment pause into a live session's two pre-action boundaries: the model send (the
// onPayload hook, which runs before the payload reaches the provider) and the tool execution (the
// beforeToolCall hook, which runs before a tool actually runs). The pause wrapper is outermost, so a
// paused action is not recorded as sent or executed until it proceeds. A "stop" decision rejects the
// pending action; "continue" and "step" let it through, with "step" re-pausing the same boundary.
import type { PauseController } from "./experiment-pause.mts";

export interface ControlSession {
	agent: {
		onPayload?: ((payload: unknown, model: unknown) => Promise<unknown> | unknown) | undefined;
		beforeToolCall?: ((context: unknown, signal?: unknown) => Promise<unknown> | unknown) | undefined;
	};
}

/**
 * Wrap the session's onPayload and beforeToolCall so a pending pause blocks the next send or tool
 * execution of its kind. Existing hooks (request inspection, tool_call handlers) are preserved and run
 * only once the pause has been resolved. In-flight actions are unaffected: a pause set after a hook has
 * started does not block it.
 */
export function wireExperimentControl(session: ControlSession, pause: PauseController): void {
	const previousOnPayload = session.agent.onPayload;
	session.agent.onPayload = async (payload, model) => {
		if (pause.pendingId("send")) {
			const decision = await pause.awaitResolution("send");
			if (decision === "stop") throw new Error("实验暂停：已停止向模型发送");
		}
		return previousOnPayload ? previousOnPayload(payload, model) : payload;
	};
	const previousBeforeTool = session.agent.beforeToolCall;
	session.agent.beforeToolCall = async (context, signal) => {
		if (pause.pendingId("tool")) {
			const decision = await pause.awaitResolution("tool");
			if (decision === "stop") return { block: true, reason: "实验暂停：已停止工具执行" };
		}
		return previousBeforeTool ? previousBeforeTool(context, signal) : undefined;
	};
}
