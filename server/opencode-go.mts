// Read-only snapshot of the OpenCode Go subscription and its live allowance meters.
// Credentials stay on the server; the phone only receives plan, meters and daily usage.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type OpenCodeGoMeterKey = "fiveHour" | "week" | "month";

export interface OpenCodeGoMeter {
	key: OpenCodeGoMeterKey;
	startsAt: string | null;
	resetsAt: string | null;
	limitMicroCents: number;
	usedMicroCents: number;
}

export interface OpenCodeGoSnapshot {
	signedIn: boolean;
	reason?: string;
	error?: string;
	product?: string | null;
	termEndsAt?: string | null;
	cancelAtPeriodEnd?: boolean;
	resumability?: string | null;
	meters: OpenCodeGoMeter[];
	activity?: {
		startsAt: string | null;
		daily: { date: string; costMicroCents: number; tokens: number; requests: number }[];
	};
	fetchedAt: string;
}

export class OpenCodeGoError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

interface Credential {
	server: string;
	access: string;
	expires?: number;
	orgID?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | null {
	return typeof value === "string" && value.trim() ? value : null;
}

function nonNegative(value: unknown): number | undefined {
	const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
	return Number.isFinite(number) && number >= 0 ? number : undefined;
}

function credentialPath(): string {
	const dataHome = process.env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
	return join(dataHome, "opencode-console", "credential.json");
}

function readCredential(): { credential?: Credential; reason?: string } {
	const file = credentialPath();
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT" ? { reason: "missing" } : { reason: "invalid" };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { reason: "invalid" };
	}
	if (!isRecord(parsed)) return { reason: "invalid" };
	const server = text(parsed.server);
	const access = text(parsed.access);
	if (!server || !access) return { reason: "invalid" };
	let url: URL;
	try {
		url = new URL(server);
	} catch {
		return { reason: "invalid" };
	}
	const local = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
	if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return { reason: "invalid" };
	if (typeof parsed.expires === "number" && parsed.expires <= Date.now()) return { reason: "expired" };
	return {
		credential: {
			server: url.toString().replace(/\/+$/, ""),
			access,
			...(typeof parsed.expires === "number" ? { expires: parsed.expires } : {}),
			...(text(parsed.orgID) ? { orgID: text(parsed.orgID)! } : {}),
		},
	};
}

type FetchOutcome = { unauthorized: true } | { unauthorized: false; data: unknown };

async function getJson(url: string, credential: Credential): Promise<FetchOutcome> {
	let response: Response;
	try {
		response = await fetch(url, {
			headers: {
				authorization: `Bearer ${credential.access}`,
				accept: "application/json",
				...(credential.orgID ? { "x-org-id": credential.orgID } : {}),
			},
			signal: AbortSignal.timeout(10_000),
		});
	} catch {
		throw new OpenCodeGoError(502, "无法连接 OpenCode Console");
	}
	if (response.status === 401) return { unauthorized: true };
	if (response.status === 403) throw new OpenCodeGoError(403, "OpenCode Console 拒绝访问（403）");
	if (response.status === 429) throw new OpenCodeGoError(429, "OpenCode Console 触发限流（429）");
	if (!response.ok) throw new OpenCodeGoError(502, `OpenCode Console 返回 ${response.status}`);
	try {
		return { unauthorized: false, data: await response.json() };
	} catch {
		throw new OpenCodeGoError(502, "OpenCode Console 响应格式不对");
	}
}

function parseMeters(status: unknown): { meters: OpenCodeGoMeter[]; product: string | null; termEndsAt: string | null; cancelAtPeriodEnd: boolean; resumability: string | null } {
	if (!isRecord(status)) throw new OpenCodeGoError(502, "OpenCode Console 响应格式不对");
	const access = isRecord(status.access) ? status.access : undefined;
	const rawMeters = access && isRecord(access.meters) ? access.meters : {};
	const meters: OpenCodeGoMeter[] = [];
	for (const key of ["fiveHour", "week", "month"] as const) {
		const raw = rawMeters[key];
		if (!isRecord(raw)) continue;
		const limit = nonNegative(raw.limitMicroCents);
		const used = nonNegative(raw.usedMicroCents);
		if (limit === undefined || used === undefined) continue;
		meters.push({
			key,
			startsAt: text(raw.startsAt),
			resetsAt: text(raw.resetsAt),
			limitMicroCents: limit,
			usedMicroCents: used,
		});
	}
	return {
		meters,
		product: text(status.product),
		termEndsAt: text(status.termEndsAt),
		cancelAtPeriodEnd: status.cancelAtPeriodEnd === true,
		resumability: text(status.resumability),
	};
}

function parseActivity(activity: unknown): NonNullable<OpenCodeGoSnapshot["activity"]> | undefined {
	if (!isRecord(activity) || !Array.isArray(activity.daily)) return undefined;
	const daily = activity.daily.flatMap((entry) => {
		if (!isRecord(entry)) return [];
		const date = text(entry.date);
		const cost = nonNegative(entry.totalCostMicroCents) ?? 0;
		const tokens = nonNegative(entry.totalTokens) ?? 0;
		const requests = nonNegative(entry.totalRequests) ?? 0;
		return date ? [{ date, costMicroCents: cost, tokens, requests }] : [];
	});
	return { startsAt: text(activity.startsAt), daily };
}

export async function opencodeGoSnapshot(): Promise<OpenCodeGoSnapshot> {
	const fetchedAt = new Date().toISOString();
	const { credential, reason } = readCredential();
	if (!credential) {
		const messages: Record<string, string> = {
			missing: "还没登录 OpenCode Console。",
			expired: "OpenCode Console 登录已过期，请重新登录。",
			invalid: "OpenCode Console 登录文件无法读取，请重新登录。",
		};
		return { signedIn: false, reason: reason ?? "invalid", error: messages[reason ?? "invalid"], meters: [], fetchedAt };
	}
	const [statusResult, activityResult] = await Promise.allSettled([
		getJson(`${credential.server}/api/go/status`, credential),
		getJson(`${credential.server}/api/activity/go`, credential),
	]);
	if (statusResult.status === "rejected") throw statusResult.reason;
	if (activityResult.status === "rejected" && activityResult.reason instanceof OpenCodeGoError &&
		(activityResult.reason.status === 403 || activityResult.reason.status === 429)) throw activityResult.reason;
	if (statusResult.value.unauthorized) {
		return { signedIn: false, reason: "unauthorized", error: "OpenCode Console 登录已失效，请重新登录。", meters: [], fetchedAt };
	}
	const parsed = parseMeters(statusResult.value.data);
	const activity = activityResult.status === "fulfilled" && !activityResult.value.unauthorized
		? parseActivity(activityResult.value.data)
		: undefined;
	return { signedIn: true, ...parsed, ...(activity ? { activity } : {}), fetchedAt };
}
