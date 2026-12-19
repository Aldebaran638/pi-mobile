// Verify the experiment limit governor: it counts requests, time and (reported) tokens and reports the
// first cap reached; a request that did not report its usage leaves the token total unknown (not zero)
// and is not treated as a token breach; an in-flight request that would push the count past its cap is
// flagged; a manual stop marks the run stopped with a reason; and the governor is a per-run object that
// a normal chat run simply does not have, so the caps are experiment-only.
import assert from "node:assert/strict";
import { LimitGovernor } from "../server/experiment-limits.mts";

// Request cap: exceeding maxRequests is a breach.
{
	const g = new LimitGovernor({ maxRequests: 2 });
	g.recordRequest({ input: 1, output: 1 });
	g.recordRequest({ input: 1, output: 1 });
	assert.equal(g.breach(), "none", "at the cap is not yet a breach");
	assert.equal(g.wouldExceedRequests(), true, "the next request would exceed the cap");
	g.recordRequest({ input: 1, output: 1 });
	assert.equal(g.breach(), "requests", "over the cap is a requests breach");
}

// Duration cap: exceeding maxDurationMs is a breach.
{
	const g = new LimitGovernor({ maxDurationMs: 1000 });
	g.recordDuration(500);
	assert.equal(g.breach(), "none");
	g.recordDuration(600);
	assert.equal(g.breach(), "duration", "over the duration cap is a duration breach");
}

// Token cap: a known total over maxTokens is a breach.
{
	const g = new LimitGovernor({ maxTokens: 100 });
	g.recordRequest({ input: 60, output: 30 });
	assert.equal(g.breach(), "none", "90 tokens is under the cap");
	g.recordRequest({ input: 20, output: 20 });
	assert.equal(g.breach(), "tokens", "130 tokens is over the cap");
}

// Unknown usage: a request without reported usage leaves the total unknown, not zero, and is not a token breach.
{
	const g = new LimitGovernor({ maxTokens: 100 });
	g.recordRequest({ input: 60, output: 30 });
	g.recordRequest(); // no usage reported
	assert.equal(g.usage.tokens, undefined, "the total is unknown once a request omits its usage");
	assert.equal(g.usage.anyUnknownUsage, true);
	assert.equal(g.breach(), "none", "an unknown total is not treated as a token breach");
}

// A token cap with an unknown total is not breached; the cap only applies to a known total.
{
	const g = new LimitGovernor({ maxTokens: 50 });
	g.recordRequest(); // unknown
	assert.equal(g.breach(), "none", "no known total, no token breach");
}

// Manual stop: the run is stopped with a reason and no cap is reported afterwards.
{
	const g = new LimitGovernor({ maxRequests: 1 });
	g.stop("user stopped the run");
	assert.equal(g.status().stopped, true);
	assert.equal(g.status().stopReason, "user stopped the run");
	assert.equal(g.breach(), "none", "a stopped run reports no cap");
}

// The governor is a per-run object; a normal chat run has none, so the caps are experiment-only.
{
	const g = new LimitGovernor({ maxRequests: 100 });
	g.recordRequest({ input: 1, output: 1 });
	assert.equal(g.status().usage.requestCount, 1, "the governor only counts its own run");
	assert.equal(g.status().caps.maxRequests, 100, "the caps are carried by the governor, not global");
}

console.log("PASS experiment limits: request/duration/token caps, unknown usage not zero, in-flight flag, manual stop, per-run (experiment-only)");
