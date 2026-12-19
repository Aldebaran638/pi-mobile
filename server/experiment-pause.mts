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
	/** Settle a pending pause. "step" re-pauses the same boundary for the next action. */
	resolve(pauseId: string, decision: PauseDecision): void;
	/** Drop any pending pause without a decision (used when the experiment is torn down). */
	clear(): void;
}

export function createPauseController(): PauseController {
	let pending: { id: string; boundary: PauseBoundary; decision: Deferred<PauseDecision> } | undefined;
	let counter = 0;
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
			if (!pending || pending.id !== pauseId) return;
			const { boundary, decision: wait } = pending;
			pending = undefined;
			wait.resolve(decision);
			if (decision === "step") controller.setPause(boundary);
		},
		clear() {
			pending = undefined;
		},
	};
	return controller;
}
