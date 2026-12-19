// The independent evaluation model's score of an artifact, kept apart from the program judgment and
// the human choice. Each dimension is scored 0-5 with the basis that justifies the number, and the
// model version that made the call is recorded, so a score is traceable to which model judged it.
// Disagreement is the spread across the scores that were actually produced. An evaluation that fails
// is marked failed with no score, never filled with a zero, so a broken evaluator cannot look like a
// failing artifact.
import { createHash } from "node:crypto";

/** One scoring dimension the evaluation model is asked to judge. */
export interface EvaluationDimension {
	name: string;
	/** The highest score on this dimension's 0..max scale. */
	max: number;
}

/** The model's score of one dimension, with the basis that justifies it. */
export interface DimensionScore {
	dimension: string;
	score: number;
	basis: string;
}

/** One complete evaluation: every dimension scored, or the whole run failed. */
export interface EvaluationResult {
	/** "done" when every dimension has a score; "failed" when the evaluator threw. */
	status: "done" | "failed";
	scores: DimensionScore[];
	/** The evaluator's own error when status is "failed". */
	error?: string;
	/** The model version that made the scores, so a result is traceable to a judge. */
	modelVersion: string;
	/** When the evaluation ran. */
	at: string;
}

/** The spread of scores that were actually produced, as a measure of disagreement. */
export interface Disagreement {
	/** The number of distinct scores across all dimensions and evaluations. */
	distinct: number;
	/** The gap between the highest and lowest score produced; 0 when there is at most one score. */
	spread: number;
}

/** Score every dimension, or throw when the evaluator itself fails. */
export type Evaluator = (artifact: string) => Promise<Record<string, { score: number; basis: string }>>;

export interface EvaluateOptions {
	dimensions: EvaluationDimension[];
	modelVersion: string;
	now?: () => string;
}

/** Run the evaluator and record the result; a failure is marked, never faked as a low score. */
export async function evaluateArtifact(artifact: string, evaluate: Evaluator, options: EvaluateOptions): Promise<EvaluationResult> {
	const at = (options.now ?? (() => new Date().toISOString()))();
	const modelVersion = options.modelVersion;
	let raw: Record<string, { score: number; basis: string }>;
	try {
		raw = await evaluate(artifact);
	} catch (err) {
		// A broken evaluator must not look like a failing artifact: no scores, status failed.
		return { status: "failed", scores: [], error: err instanceof Error ? err.message : String(err), modelVersion, at };
	}
	const scores: DimensionScore[] = [];
	for (const dimension of options.dimensions) {
		const entry = raw[dimension.name];
		if (!entry || typeof entry.score !== "number") {
			// The model skipped a required dimension: the run is incomplete, not a zero.
			return { status: "failed", scores: [], error: `the model did not score the dimension "${dimension.name}"`, modelVersion, at };
		}
		scores.push({ dimension: dimension.name, score: entry.score, basis: entry.basis ?? "" });
	}
	return { status: "done", scores, modelVersion, at };
}

/** The disagreement across every score that was actually produced across the given evaluations. */
export function disagreement(evaluations: EvaluationResult[]): Disagreement {
	const produced = evaluations
		.filter((e) => e.status === "done")
		.flatMap((e) => e.scores.map((s) => s.score));
	if (produced.length === 0) return { distinct: 0, spread: 0 };
	const distinct = new Set(produced).size;
	const spread = Math.max(...produced) - Math.min(...produced);
	return { distinct, spread };
}

/** A stable identity for an evaluation result, for deduplicating repeated scoring of the same artifact. */
export function evaluationFingerprint(result: EvaluationResult): string {
	const body = JSON.stringify({ status: result.status, model: result.modelVersion, scores: result.scores });
	return createHash("sha256").update(body).digest("hex");
}
