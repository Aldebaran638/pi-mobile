// 多渠道用量与额度观测：本地 Token 记录、OpenCode Go 快照、Cockpit 配额缓存与燃速/ETA 风险。
import {z} from "zod";

const micro = z.number().nonnegative();
const nullableNumber = z.number().nullable();

export const quotaMeterSchema = z.object({
	key: z.enum(["fiveHour", "week", "month"]),
	label: z.string(),
	limitMicroCents: micro,
	usedMicroCents: micro,
	projectedExtraMicroCents: micro,
	remainingMicroCents: micro.nullable(),
	remainingPercent: z.number().min(0).max(100).nullable(),
	startsAt: z.string().nullable(),
	resetsAt: z.string().nullable(),
	elapsedHours: nullableNumber,
	burnMicroCentsPerHour: micro.nullable(),
	etaHours: nullableNumber,
	hoursToReset: nullableNumber,
	risk: z.enum(["ok", "warn", "exhausted", "unknown"]),
	riskLabel: z.string(),
	costPerMillionWeightedUsd: nullableNumber,
	projected: z.boolean(),
	curve: z.array(z.object({at: z.number(), usedPercent: z.number().min(0).max(100)})).optional(),
});
export type QuotaMeter = z.infer<typeof quotaMeterSchema>;

export const quotaAutoSchema = z.object({
	enabled: z.boolean().optional(),
	stopped: z.boolean().optional(),
	intervalMs: z.number().positive().optional(),
	reason: z.string().optional(),
	message: z.string().optional(),
	stoppedAt: z.string().nullable().optional(),
	lastAttemptAt: z.string().nullable().optional(),
	lastSuccessAt: z.string().nullable().optional(),
	consecutiveFailures: z.number().int().nonnegative().optional(),
	lastError: z.string().nullable().optional(),
	credentialStamp: z.number().optional(),
});
export type QuotaAuto = z.infer<typeof quotaAutoSchema>;

export const quotaOpenCodeSchema = z.object({
	channel: z.literal("opencode-go"),
	status: z.enum(["never", "ok", "signed-out", "error"]),
	message: z.string().optional(),
	observedAt: z.string().nullable(),
	fetchedAt: z.string().nullable(),
	product: z.string().nullable().optional(),
	resumability: z.string().nullable().optional(),
	termEndsAt: z.string().nullable().optional(),
	cancelAtPeriodEnd: z.boolean().optional(),
	meters: z.array(quotaMeterSchema),
	dirty: z.boolean(),
	nextAllowedAt: z.string().nullable(),
	breakerUntil: z.string().nullable(),
	sampleCount: z.number().int().nonnegative(),
	auto: quotaAutoSchema.optional(),
});

export const quotaCockpitAccountSchema = z.object({
	id: z.string(),
	plan: z.string().nullable(),
	membership: z.enum(["active", "paused", "outside"]),
	requiresReauth: z.boolean(),
	quotaFailed: z.boolean(),
	hourlyPercent: nullableNumber,
	weeklyPercent: nullableNumber,
	hourlyBurnPerHour: nullableNumber,
	weeklyBurnPerHour: nullableNumber,
	hourlyEtaHours: nullableNumber,
	weeklyEtaHours: nullableNumber,
	nextAllowedAt: z.string().nullable(),
	breakerUntil: z.string().nullable(),
});

export const quotaCockpitSchema = z.object({
	channel: z.literal("cockpit"),
	status: z.enum(["never", "ok", "unavailable"]),
	message: z.string().optional(),
	observedAt: z.string().nullable(),
	accounts: z.array(quotaCockpitAccountSchema),
});

export const quotaLocalSchema = z.object({
	totalTokensKnown: z.number().nonnegative(),
	weightedTokens: z.number().nonnegative(),
	requests: z.number().int().nonnegative(),
	todayTokens: z.number().nonnegative(),
	todayWeightedTokens: z.number().nonnegative(),
	lastAt: z.string().nullable(),
	weights: z.object({input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number()}),
});

export const quotaChannelSchema = z.object({
	key: z.string(),
	label: z.string(),
	kind: z.enum(["metered", "unlimited", "reserved"]),
	status: z.string(),
	detail: z.string().optional(),
});

export const quotaSchema = z.object({
	codex: z.object({
		at: micro, plan: z.string(), error: z.boolean().optional(),
		meters: z.array(z.object({
			duration: micro, reset: micro, used: micro.max(100), rate: micro, eta: nullableNumber,
			curve: z.array(z.object({at: z.number(), usedPercent: z.number().min(0).max(100)})).optional(),
			models: z.array(z.object({
				model: z.string(), total: micro, samples: micro, perPoint: nullableNumber,
				tokens: z.object({input: micro, cacheRead: micro, cacheWrite: micro, output: micro, reasoning: micro}),
				weights: z.object({input: z.literal(1), cacheRead: nullableNumber, cacheWrite: nullableNumber, output: nullableNumber}).nullable(),
			})),
		})),
	}).optional(),
	generatedAt: z.string(),
	local: quotaLocalSchema,
	opencode: quotaOpenCodeSchema,
	cockpit: quotaCockpitSchema,
	channels: z.array(quotaChannelSchema),
});
export type QuotaView = z.infer<typeof quotaSchema>;

export const quotaRefreshResultSchema = z.object({
	status: z.enum(["refreshed", "skipped", "failed"]),
	reason: z.string().optional(),
	message: z.string(),
});
export const quotaRefreshResponseSchema = z.object({
	quota: quotaSchema,
	result: quotaRefreshResultSchema,
});
export type QuotaRefreshResponse = z.infer<typeof quotaRefreshResponseSchema>;
