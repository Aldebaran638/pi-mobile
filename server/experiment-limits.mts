// The experiment limit governor: the caps and the manual stop that apply to an experiment run and to
// nothing else. It counts the model requests a run makes, the time it has been running, and the tokens
// it has used (when the provider reported them), and reports which cap a run has reached. A cap is
// experiment-only: a normal chat run has no governor and is never stopped by these limits. The
// governor makes two things explicit instead of guessing: a request that did not report its usage
// leaves the token total unknown (it is not counted as zero), and an in-flight action that would push
// a count past its cap is flagged before it is allowed to proceed. The governor never auto-approves a
// waiting response: a pending permission or question stays pending until the user decides, no timeout
// resolves it.

export interface LimitCaps {
	maxRequests?: number;
	maxDurationMs?: number;
	maxTokens?: number;
}

export interface LimitUsage {
	requestCount: number;
	durationMs: number;
	/** The total tokens, or undefined when some request did not report its usage. */
	tokens: number | undefined;
	/** True when at least one request in the run did not report its token usage. */
	anyUnknownUsage: boolean;
}

export type LimitBreach = "none" | "requests" | "duration" | "tokens" | "in-flight-requests";

export interface LimitStatus {
	usage: LimitUsage;
	caps: LimitCaps;
	/** The first cap that has been reached, if any. */
	breach: LimitBreach;
	stopped: boolean;
	stopReason?: string;
}

/**
 * A per-run limit governor. It is created for an experiment run and never attached to a normal chat run,
 * so the caps are experiment-only. It counts requests, time and (reported) tokens, and reports the first
 * cap reached. It never auto-approves a waiting response.
 */
export class LimitGovernor {
	private readonly caps: LimitCaps;
	private requestCount = 0;
	private durationMs = 0;
	private tokens: number | undefined;
	private anyUnknownUsage = false;
	private stopped = false;
	private stopReason: string | undefined;

	constructor(caps: LimitCaps) {
		this.caps = caps;
	}

	/** Record a model request. When the request did not report its token usage, the token total becomes unknown. */
	recordRequest(usage?: { input: number; output: number }): void {
		this.requestCount += 1;
		if (usage) {
			const added = usage.input + usage.output;
			this.tokens = this.tokens === undefined ? added : this.tokens + added;
		} else {
			this.anyUnknownUsage = true;
			this.tokens = undefined; // a missing usage makes the total unknown, not zero
		}
	}

	/** Record elapsed time for the run. */
	recordDuration(ms: number): void {
		this.durationMs += ms;
	}

	/** A manual stop; the run is stopped with the reason and no further cap is reported. */
	stop(reason: string): void {
		this.stopped = true;
		this.stopReason = reason;
	}

	get usage(): LimitUsage {
		return {
			requestCount: this.requestCount,
			durationMs: this.durationMs,
			tokens: this.tokens,
			anyUnknownUsage: this.anyUnknownUsage,
		};
	}

	/**
	 * The first cap the run has reached, or "none". An in-flight request that would push the count past
	 * maxRequests is reported as "in-flight-requests" before it is allowed to proceed. A token cap is
	 * only reported when the total is known; an unknown total is not treated as a breach.
	 */
	breach(): LimitBreach {
		if (this.stopped) return "none";
		if (this.caps.maxRequests !== undefined && this.requestCount > this.caps.maxRequests) return "requests";
		if (this.caps.maxDurationMs !== undefined && this.durationMs > this.caps.maxDurationMs) return "duration";
		if (this.caps.maxTokens !== undefined && this.tokens !== undefined && this.tokens > this.caps.maxTokens) return "tokens";
		return "none";
	}

	/** Whether an in-flight request would push the request count past its cap. */
	wouldExceedRequests(): boolean {
		return this.caps.maxRequests !== undefined && this.requestCount + 1 > this.caps.maxRequests;
	}

	status(): LimitStatus {
		return {
			usage: this.usage,
			caps: this.caps,
			breach: this.breach(),
			stopped: this.stopped,
			stopReason: this.stopReason,
		};
	}
}
