// Estimate per-part token occupancy from captured request text and juxtapose the provider's real report.
// The per-part figures use a coarse character heuristic; they are a breakdown, never the provider's billing number.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface PartEstimate {
	readonly part: string;
	readonly chars: number;
	readonly tokens: number;
}

/** The provider's own reported usage for one call; this is the billing source, separate from any estimate. */
export interface RealUsage {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly reasoning?: number;
	readonly total: number;
}

export interface Occupancy {
	readonly requestId?: string;
	readonly method: string;
	/** Always true: per-part tokens are an estimate, not a measurement from the provider. */
	readonly estimate: true;
	readonly parts: PartEstimate[];
	readonly attributedTokens: number;
	readonly real?: RealUsage;
	/** Provider-reported input beyond what the parts attribute: structural framing plus estimate error, never negative. */
	readonly unattributedInput?: number;
}

// Coarse: roughly 4 characters per token for mixed CJK/ASCII. Documented so an estimate is never mistaken for a count.
const TOKENS_PER_CHAR = 0.25;

export function estimateOccupancy(parts: { part: string; text: string }[]): Occupancy {
	const estimated: PartEstimate[] = parts.map(({ part, text }) => ({
		part,
		chars: text.length,
		tokens: Math.ceil(text.length * TOKENS_PER_CHAR),
	}));
	const attributedTokens = estimated.reduce((sum, entry) => sum + entry.tokens, 0);
	return { method: "chars/4 (coarse estimate, mixed CJK/ASCII)", estimate: true, parts: estimated, attributedTokens };
}

export function attachRealUsage(occupancy: Occupancy, real: RealUsage | undefined): Occupancy {
	if (!real) return occupancy;
	const unattributedInput = Math.max(0, real.input - occupancy.attributedTokens);
	return { ...occupancy, real, unattributedInput };
}

/** Read the provider's real usage for one persisted reply, from the same records the usage center summarizes. */
export function realUsageFor(sessionFile: string, entryId: string): RealUsage | undefined {
	const file = process.env.PI_MOBILE_USAGE_FILE ?? join(homedir(), ".pi-mobile", "usage", "records.jsonl");
	if (!existsSync(file)) return undefined;
	let found: RealUsage | undefined;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		if (!line) continue;
		let record: { file?: unknown; entry?: unknown; usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; reasoning?: number } };
		try { record = JSON.parse(line); } catch { continue; }
		if (record.file !== sessionFile || record.entry !== entryId || !record.usage) continue;
		// The last matching record is the most recent report for this reply.
		found = {
			input: record.usage.input ?? 0,
			output: record.usage.output ?? 0,
			cacheRead: record.usage.cacheRead ?? 0,
			cacheWrite: record.usage.cacheWrite ?? 0,
			...(record.usage.reasoning !== undefined ? { reasoning: record.usage.reasoning } : {}),
			total: (record.usage.input ?? 0) + (record.usage.output ?? 0) + (record.usage.cacheRead ?? 0) + (record.usage.cacheWrite ?? 0),
		};
	}
	return found;
}
