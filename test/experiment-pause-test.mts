// Verify the pause controller: a pause takes effect at the next boundary of its kind, an in-flight
// action (no pending pause when the hook asks) proceeds immediately, "step" re-pauses the same
// boundary, and one boundary's pause never blocks the other.
import assert from "node:assert/strict";
import { createPauseController } from "../server/experiment-pause.mts";

// No pending pause: the hook proceeds immediately (an in-flight action is never blocked).
{
	const pause = createPauseController();
	assert.equal(await pause.awaitResolution("send"), "continue");
	assert.equal(pause.pendingId("send"), undefined);
}

// A pause on "send" blocks until resolved; the decision is delivered.
{
	const pause = createPauseController();
	const id = pause.setPause("send");
	assert.equal(pause.pendingId("send"), id);
	const decisionPromise = pause.awaitResolution("send");
	// The promise is not yet settled.
	let settled = false;
	void decisionPromise.then(() => { settled = true; });
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(settled, false, "the wait blocks until resolved");
	pause.resolve(id, "continue");
	assert.equal(await decisionPromise, "continue");
	assert.equal(pause.pendingId("send"), undefined, "the pause is consumed");
}

// "step" re-pauses the same boundary for the next action.
{
	const pause = createPauseController();
	const first = pause.setPause("tool");
	const firstDecision = pause.awaitResolution("tool");
	pause.resolve(first, "step");
	assert.equal(await firstDecision, "step");
	assert.ok(pause.pendingId("tool"), "step leaves a new pause pending on the same boundary");
	const second = pause.awaitResolution("tool");
	pause.resolve(pause.pendingId("tool")!, "continue");
	assert.equal(await second, "continue");
	assert.equal(pause.pendingId("tool"), undefined);
}

// "stop" delivers the stop decision (the caller rejects the pending action).
{
	const pause = createPauseController();
	const id = pause.setPause("send");
	const decision = pause.awaitResolution("send");
	pause.resolve(id, "stop");
	assert.equal(await decision, "stop");
}

// A pause on one boundary never blocks the other.
{
	const pause = createPauseController();
	pause.setPause("send");
	assert.equal(await pause.awaitResolution("tool"), "continue", "a send pause does not block tool execution");
	assert.ok(pause.pendingId("send"), "the send pause is still pending");
}

// clear drops a pending pause without a decision.
{
	const pause = createPauseController();
	pause.setPause("send");
	pause.clear();
	assert.equal(await pause.awaitResolution("send"), "continue", "after clear the hook proceeds");
}

// The scene is captured while a pause holds the action and survives the stop, so a reconnect can inspect it.
{
	const pause = createPauseController();
	const id = pause.setPause("send");
	pause.captureScene("send", { prompt: "the held input" });
	const decision = pause.awaitResolution("send");
	pause.resolve(id, "stop");
	assert.equal(await decision, "stop");
	assert.deepEqual(pause.scene("send"), { prompt: "the held input" }, "the held scene is preserved after a stop");
}

// A side effect that started but whose result is unknown is never auto-retried; a known result clears it.
{
	const pause = createPauseController();
	pause.markSideEffectStarted("tool-1");
	pause.markSideEffectStarted("tool-2");
	pause.markSideEffectDone("tool-1");
	assert.deepEqual(pause.unknownSideEffects(), ["tool-2"], "only the still-unknown effect remains");
	pause.markSideEffectDone("tool-2");
	assert.deepEqual(pause.unknownSideEffects(), [], "a known result clears the unknown state");
}

// A repeated or stale resolve is a no-op: the decision is delivered exactly once.
{
	const pause = createPauseController();
	const id = pause.setPause("send");
	const decision = pause.awaitResolution("send");
	pause.resolve(id, "continue");
	pause.resolve(id, "stop"); // stale: the pause is already gone
	assert.equal(await decision, "continue", "the first decision wins, the repeat is dropped");
	assert.equal(pause.pendingId("send"), undefined);
}

console.log("PASS experiment pause: next-boundary effect, in-flight proceeds, step re-pauses, stop, cross-boundary isolation, clear, scene preservation, unknown side effects, command dedup");
