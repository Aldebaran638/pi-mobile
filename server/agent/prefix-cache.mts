// Read-only prompt-prefix diagnostics: fingerprint each serialized request item so two requests can be
// compared field by field without storing text, sorting, or claiming bytes are tokens.
import { createHash } from "node:crypto";

function digest(text: string): string {
	return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export type PrefixTrigger = "user" | "reminder" | "tool-continuation" | "retry" | "compaction" | "unknown";
export type PrefixKind = "system" | "message" | "reasoning" | "tool-call" | "tool-result" | "developer" | "other";

export interface PrefixItem {
	readonly kind: PrefixKind;
	readonly role?: string;
	readonly bytes: number;
	readonly digest: string;
	/** Field name to digest, for locating the first differing field without keeping content. */
	readonly fields: Record<string, string>;
}

export interface PrefixDiff {
	/** Human-readable location of the first difference: system.<source>, input[3].content, tools[2], params.temperature. */
	readonly firstDiff: string;
	readonly inputIndex: number | null;
	readonly inputRole?: string;
	readonly commonInputItems: number;
	/** True when the previous request's serialized content (system + input) is a prefix of the new one. */
	readonly previousIsPrefix: boolean;
	readonly toolsChanged: boolean;
	readonly changedParams: string[];
}

export interface PrefixObservation {
	readonly at: string;
	readonly requestId: string;
	readonly attempt: number;
	readonly trigger: PrefixTrigger;
	readonly run: number;
	readonly provider: string;
	readonly model: string;
	readonly api: string | null;
	readonly effort: string | null;
	readonly serviceTier: string | null;
	/** The transport (SSE vs WebSocket delta) is below this observer; never guessed. */
	readonly transport: "unknown";
	readonly cacheKey: "unknown" | "absent" | "present";
	readonly cacheKeyChanged: boolean | null;
	readonly bytes: { readonly system: number; readonly input: number; readonly tools: number; readonly total: number };
	readonly system: PrefixItem[];
	readonly input: PrefixItem[];
	readonly tools: PrefixItem[];
	readonly params: Record<string, string>;
	readonly diff: PrefixDiff | null;
}

export interface PrefixCounters {
	/** Payload callbacks observed (one per send attempt). */
	observed: number;
	/** Requests whose response reported usage. */
	withUsage: number;
	/** Attempts beyond the first for the same logical request (transport retries). */
	retries: number;
}

export interface PrefixScope {
	environment: "host" | "container";
	sessionFile: string;
}

export interface PrefixDiagnostics {
	readonly enabled: boolean;
	observe(input: {
		scope: PrefixScope;
		requestId: string;
		attempt: number;
		trigger: PrefixTrigger;
		run: number;
		payload: unknown;
		model: { provider?: string; id?: string; api?: string; compat?: unknown };
	}): PrefixObservation;
	noteUsage(scope: PrefixScope, requestId: string): void;
	list(scope: PrefixScope): PrefixObservation[];
	counters(scope: PrefixScope): PrefixCounters;
	/** Drop the stored fingerprints for one session; called when the session closes. */
	release(scope: PrefixScope): void;
}

const NAMELESS = "other";

function bytesOf(text: string): number {
	return Buffer.byteLength(text, "utf8");
}

function fingerprint(value: unknown): { bytes: number; digest: string } {
	const text = JSON.stringify(value) ?? "null";
	return { bytes: bytesOf(text), digest: digest(text) };
}

function fieldDigests(value: Record<string, unknown>): Record<string, string> {
	const fields: Record<string, string> = {};
	for (const [key, field] of Object.entries(value)) {
		if (field === undefined) continue;
		fields[key] = digest(JSON.stringify(field) ?? "null");
	}
	return fields;
}

/** Describe one serialized item by shape, without interpreting its text. */
function describeItem(value: unknown): PrefixItem {
	const base = fingerprint(value);
	if (!value || typeof value !== "object") return { kind: NAMELESS, ...base, fields: {} };
	const record = value as Record<string, unknown>;
	const type = typeof record.type === "string" ? record.type : undefined;
	const role = typeof record.role === "string" ? record.role : undefined;
	let kind: PrefixKind = "other";
	if (type === "function_call") kind = "tool-call";
	else if (type === "function_call_output") kind = "tool-result";
	else if (type === "reasoning") kind = "reasoning";
	else if (role === "tool" || role === "function") kind = "tool-result";
	else if (role === "developer") kind = "developer";
	else if (role) kind = "message";
	else if (typeof record.type === "string" && record.type.includes("tool")) kind = "other";
	return { kind, ...(role ? { role } : {}), ...base, fields: fieldDigests(record) };
}

interface SplitRequest {
	system: PrefixItem[];
	input: PrefixItem[];
	tools: PrefixItem[];
	params: Record<string, string>;
	cacheKeyPresent: boolean;
}

/** Split a serialized payload into the parts a cache prefix is made of, in wire order. */
function splitRequest(payload: unknown): SplitRequest {
	const empty: SplitRequest = { system: [], input: [], tools: [], params: {}, cacheKeyPresent: false };
	if (!payload || typeof payload !== "object") return empty;
	const p = payload as Record<string, unknown>;
	const system: PrefixItem[] = [];
	const input: PrefixItem[] = [];
	if (typeof p.instructions === "string" && p.instructions.length > 0) {
		system.push({ kind: "system", bytes: bytesOf(p.instructions), digest: digest(p.instructions),
			fields: { instructions: digest(p.instructions) } });
	}
	if (Array.isArray(p.messages)) {
		for (const message of p.messages) {
			const item = describeItem(message);
			if (item.kind === "message" && item.role === "system") system.push({ ...item, kind: "system" });
			else input.push(item);
		}
	}
	if (Array.isArray(p.input)) for (const entry of p.input) input.push(describeItem(entry));
	if (typeof p.system === "string") {
		system.push({ kind: "system", bytes: bytesOf(p.system), digest: digest(p.system), fields: { system: digest(p.system) } });
	}
	const tools = Array.isArray(p.tools) ? p.tools.map(describeItem) : [];
	const params: Record<string, string> = {};
	for (const [key, value] of Object.entries(p)) {
		if (["messages", "input", "tools", "instructions", "system"].includes(key)) continue;
		if (value === undefined) continue;
		params[key] = digest(JSON.stringify(value) ?? "null");
	}
	return { system, input, tools, params, cacheKeyPresent: p.prompt_cache_key !== undefined || p.cache_control !== undefined };
}

function firstDifferingField(previous: PrefixItem, current: PrefixItem): string | undefined {
	for (const [key, value] of Object.entries(current.fields)) {
		if (previous.fields[key] !== value) return key;
	}
	for (const key of Object.keys(previous.fields)) if (current.fields[key] === undefined) return key;
	return undefined;
}

/** Compare the previous serialized request with the current one. */
function diffRequests(previous: { system: PrefixItem[]; input: PrefixItem[]; tools: PrefixItem[]; params: Record<string, string> }, current: SplitRequest): PrefixDiff {
	let firstDiff: string | undefined;
	let inputIndex: number | null = null;
	let inputRole: string | undefined;
	for (let index = 0; index < Math.max(previous.system.length, current.system.length); index++) {
		const before = previous.system[index];
		const after = current.system[index];
		if (!before || !after) { firstDiff = `system[${index}]`; break; }
		if (before.digest !== after.digest) {
			firstDiff = `system[${index}].${firstDifferingField(before, after) ?? "content"}`;
			break;
		}
	}
	let commonInputItems = 0;
	while (commonInputItems < previous.input.length && commonInputItems < current.input.length
		&& previous.input[commonInputItems].digest === current.input[commonInputItems].digest) commonInputItems++;
	if (firstDiff === undefined) {
		if (commonInputItems < current.input.length || commonInputItems < previous.input.length) {
			inputIndex = commonInputItems;
			const before = previous.input[commonInputItems];
			const after = current.input[commonInputItems];
			inputRole = after?.role ?? before?.role;
			if (!before) firstDiff = `input[${commonInputItems}] (added)`;
			else if (!after) firstDiff = `input[${commonInputItems}] (removed)`;
			else firstDiff = `input[${commonInputItems}].${firstDifferingField(before, after) ?? after.kind}`;
		}
	}
	const toolsChanged = previous.tools.length !== current.tools.length
		|| previous.tools.some((tool, index) => tool.digest !== current.tools[index]?.digest);
	if (firstDiff === undefined && toolsChanged) {
		const changed = previous.tools.findIndex((tool, index) => tool.digest !== current.tools[index]?.digest);
		firstDiff = `tools[${changed < 0 ? current.tools.length : changed}]`;
	}
	const changedParams = [...new Set([...Object.keys(previous.params), ...Object.keys(current.params)])]
		.filter((key) => previous.params[key] !== current.params[key]).sort();
	if (firstDiff === undefined && changedParams.length > 0) firstDiff = `params.${changedParams[0]}`;
	const systemUnchanged = previous.system.length === current.system.length
		&& previous.system.every((item, index) => item.digest === current.system[index]?.digest);
	const previousIsPrefix = systemUnchanged && previous.input.length <= current.input.length
		&& previous.input.every((item, index) => item.digest === current.input[index].digest);
	return {
		firstDiff: firstDiff ?? "identical",
		inputIndex,
		...(inputRole ? { inputRole } : {}),
		commonInputItems,
		previousIsPrefix,
		toolsChanged,
		changedParams,
	};
}

interface SessionState {
	previous: { system: PrefixItem[]; input: PrefixItem[]; tools: PrefixItem[]; params: Record<string, string> } | null;
	observations: PrefixObservation[];
	counters: PrefixCounters;
	usageSeen: Set<string>;
	cacheKey: "unknown" | "absent" | "present";
}

const OBSERVATION_LIMIT = 40;

/**
 * Create one diagnostics instance. Disabled by default: `enabled` must be turned on explicitly, and only
 * fingerprints (digests and byte counts) are retained, never request text or cache keys.
 */
export function createPrefixDiagnostics(options: { enabled?: boolean } = {}): PrefixDiagnostics {
	const enabled = options.enabled === true;
	const states = new Map<string, SessionState>();
	const key = (scope: PrefixScope) => `${scope.environment}:${scope.sessionFile}`;
	const state = (scope: PrefixScope): SessionState => {
		const existing = states.get(key(scope));
		if (existing) return existing;
		const created: SessionState = { previous: null, observations: [], counters: { observed: 0, withUsage: 0, retries: 0 }, usageSeen: new Set(), cacheKey: "unknown" };
		states.set(key(scope), created);
		return created;
	};
	return {
		enabled,
		observe(input) {
			const current = state(input.scope);
			const split = splitRequest(input.payload);
			const cacheKey: "unknown" | "absent" | "present" = split.cacheKeyPresent ? "present" : "absent";
			const cacheKeyChanged = current.observations.length === 0 ? null : (current.cacheKey !== cacheKey || (current.cacheKey === "present" && cacheKey === "present" && JSON.stringify(current.previous?.params ?? {}) !== JSON.stringify(split.params)));
			const diff = current.previous ? diffRequests(current.previous, split) : null;
			const bytes = {
				system: split.system.reduce((sum, item) => sum + item.bytes, 0),
				input: split.input.reduce((sum, item) => sum + item.bytes, 0),
				tools: split.tools.reduce((sum, item) => sum + item.bytes, 0),
				total: [...split.system, ...split.input, ...split.tools].reduce((sum, item) => sum + item.bytes, 0),
			};
			const compat = input.model.compat as { supportsMidConvoSystemMessages?: boolean } | undefined;
			const params = input.payload && typeof input.payload === "object" ? input.payload as Record<string, unknown> : {};
			const reasoning = params.reasoning && typeof params.reasoning === "object" ? params.reasoning as { effort?: unknown } : undefined;
			const observation: PrefixObservation = {
				at: new Date().toISOString(),
				requestId: input.requestId,
				attempt: input.attempt,
				trigger: input.attempt > 1 ? "retry" : input.trigger,
				run: input.run,
				provider: input.model.provider ?? "unknown",
				model: input.model.id ?? "unknown",
				api: input.model.api ?? null,
				effort: typeof params.reasoning_effort === "string" ? params.reasoning_effort
					: typeof reasoning?.effort === "string" ? reasoning.effort : null,
				serviceTier: typeof params.service_tier === "string" ? params.service_tier : null,
				transport: "unknown",
				cacheKey,
				cacheKeyChanged,
				bytes,
				system: split.system,
				input: split.input,
				tools: split.tools,
				params: split.params,
				diff,
			};
			void compat;
			current.counters.observed++;
			if (input.attempt > 1) current.counters.retries++;
			current.previous = { system: split.system, input: split.input, tools: split.tools, params: split.params };
			current.cacheKey = cacheKey;
			current.observations.push(observation);
			if (current.observations.length > OBSERVATION_LIMIT) current.observations.shift();
			return observation;
		},
		noteUsage(scope, requestId) {
			const current = states.get(key(scope));
			if (!current || current.usageSeen.has(requestId)) return;
			current.usageSeen.add(requestId);
			current.counters.withUsage++;
		},
		list(scope) {
			return states.get(key(scope))?.observations.map(observation => ({ ...observation })) ?? [];
		},
		counters(scope) {
			const current = states.get(key(scope));
			return current ? { ...current.counters } : { observed: 0, withUsage: 0, retries: 0 };
		},
		release(scope) {
			states.delete(key(scope));
		},
	};
}
