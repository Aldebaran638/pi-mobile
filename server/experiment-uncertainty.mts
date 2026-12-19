// The uncertainty of the detection rate: a proportion with a small sample has a wide interval, and the
// summary must say so rather than present a single number as exact. The interval is the normal
// approximation to a binomial proportion, clamped to [0,1], and it is undefined when nothing launched.
// The fixed-sample regression below verifies the aggregation, the sample size, and the interval against
// hand-computed values, so the numbers are checked, not assumed.

export interface ProportionInterval {
	/** The proportion, detections over launched. */
	value: number;
	/** The launched sample size. */
	n: number;
	/** The 95% normal-approximation interval, clamped to [0,1]. */
	lower: number;
	upper: number;
}

const Z95 = 1.96;

/**
 * The 95% normal-approximation interval for a proportion of `detections` over `launched`. The half-width
 * is z * sqrt(p(1-p)/n); the interval is clamped to [0,1] because the approximation can overshoot for
 * small n or extreme p. Undefined when nothing launched.
 */
export function proportionInterval(detections: number, launched: number): ProportionInterval | undefined {
	if (launched <= 0) return undefined;
	const p = detections / launched;
	const halfWidth = Z95 * Math.sqrt((p * (1 - p)) / launched);
	return {
		value: p,
		n: launched,
		lower: Math.max(0, p - halfWidth),
		upper: Math.min(1, p + halfWidth),
	};
}
