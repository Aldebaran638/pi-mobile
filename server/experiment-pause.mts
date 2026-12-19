// The experiment's pause point: stop before the next model send or before a tool actually executes,
// let the user inspect the input, then choose to continue (proceed), step (proceed once and pause
// again at the next boundary of the same kind), or stop (reject the pending action). A pause takes
// effect at the next boundary of its kind and never on an action already in flight; agent_settled and
// permission approval are not pause boundaries.

export type PauseBoundary = "send" | "tool";
export type PauseDecision = "continue" | "step" | "stop";

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((settled) => { resolve = settled; });
	return { promise, resolve };
}

export interface PauseController {
	/** Register a pause on the next boundary of this kind; returns the pause id. Replaces any pending pause. */
	setPause(boundary: PauseBoundary): string;
	/** The id of a pending pause on this boundary, or undefined when none is pending. */
	pendingId(boundary: PauseBoundary): string | undefined;
	/**
	 * Wait for the user's decision on a pause that is pending when this is called. If no pause is
	 * pending for this boundary, it resolves immediately with "continue", so an in-flight action is
	 * never blocked by a pause set afterwards.
	 */
	awaitResolution(boundary: PauseBoundary): Promise<PauseDecision>;
	/** Settle a pending pause. A second call for the same pause is a no-op (control commands dedup). "step" re-pauses the same boundary. */
	resolve(pauseId: string, decision: PauseDecision): void;
	/**
	 * Capture the input of the action a pause is holding, so the scene survives the stop and a
	 * reconnected client can inspect exactly what was held. Called by the hook when it sees a pending pause.
	 */
	captureScene(boundary: PauseBoundary, input: unknown): void;
	/** The captured input for a boundary: the pending action's input, or the last stopped action's input. */
	scene(boundary: PauseBoundary): unknown | undefined;
	/** Replace the held input with a modified version; the next release sends the modified input. */
	editScene(boundary: PauseBoundary, input: unknown): void;
	/** Record that a tool side effect has started; it is not auto-retried unless marked done. */
	markSideEffectStarted(toolCallId: string): void;
	/** Record that a started side effect finished with a known result, clearing its unknown state. */
	markSideEffectDone(toolCallId: string): void;
	/** Side effects that started but whose result is still unknown; these are never auto-retried. */
	unknownSideEffects(): string[];
	/** Drop any pending pause without a decision (used when the experiment is torn down). */
	clear(): void;
}

export function createPauseController(): PauseController {
	let pending: { id: string; boundary: PauseBoundary; decision: Deferred<PauseDecision> } | undefined;
	let counter = 0;
	// The captured input per boundary; a stop keeps it so the scene survives and a reconnect can inspect it.
	const scenes = new Map<PauseBoundary, unknown>();
	// Side effects that started but whose result is still unknown; never auto-retried.
	const unknownEffects = new Set<string>();
	const controller: PauseController = {
		setPause(boundary) {
			counter += 1;
			pending = { id: `pause-${counter}`, boundary, decision: deferred() };
			return pending.id;
		},
		pendingId(boundary) {
			return pending && pending.boundary === boundary ? pending.id : undefined;
		},
		awaitResolution(boundary) {
			return pending && pending.boundary === boundary ? pending.decision.promise : Promise.resolve("continue");
		},
		resolve(pauseId, decision) {
			if (!pending || pending.id !== pauseId) return; // a repeat or stale command is a no-op
			const { boundary, decision: wait } = pending;
			pending = undefined;
			wait.resolve(decision);
			// A stop keeps the captured scene (nothing clears it); step re-pauses the same boundary.
			if (decision === "step") controller.setPause(boundary);
		},
		captureScene(boundary, input) {
			scenes.set(boundary, input);
		},
		scene(boundary) {
			return scenes.get(boundary);
		},
		editScene(boundary, input) {
			scenes.set(boundary, input);
		},
		markSideEffectStarted(toolCallId) {
			unknownEffects.add(toolCallId);
		},
		markSideEffectDone(toolCallId) {
			unknownEffects.delete(toolCallId);
		},
		unknownSideEffects() {
			return [...unknownEffects];
		},
		clear() {
			pending = undefined;
		},
	};
	return controller;
}
