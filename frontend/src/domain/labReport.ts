// Report projection: metrics, per-question repeats, outcomes, reasons, rules and call-level cost detail.
import {z} from "zod";

export const labProgramStatsSchema=z.object({
  passed:z.number(),failed:z.number(),unknown:z.number(),missing:z.number(),judged:z.number(),passRate:z.number().nullable(),
  coverage:z.object({judged:z.number(),unknown:z.number(),missing:z.number(),totalStarted:z.number()}),
});
export const labHumanStatsSchema=z.object({
  satisfied:z.number(),dissatisfied:z.number(),later:z.number(),pending:z.number(),judged:z.number(),satisfactionRate:z.number().nullable(),
  coverage:z.object({judged:z.number(),later:z.number(),pending:z.number(),totalStarted:z.number(),revealed:z.boolean()}),
});
export const labReasonSchema=z.object({code:z.string(),label:z.string(),count:z.number()});
export const labOutcomeSchema=z.object({
  attemptId:z.string(),sample:z.string(),repeatIndex:z.number(),stage:z.enum(["not-started","prepare-failed","started"]),
  delivered:z.boolean(),qualified:z.boolean(),reason:z.string().optional(),reasonLabel:z.string().optional(),
});
export const labCallSchema=z.object({
  trialId:z.string(),requestId:z.string(),attempt:z.number(),model:z.string(),provider:z.string(),
  status:z.number().nullable(),confirmed:z.boolean(),failed:z.boolean(),usageKnown:z.boolean(),
  inputTokens:z.number().nullable(),outputTokens:z.number().nullable(),cacheReadTokens:z.number().nullable(),
  cacheWriteTokens:z.number().nullable(),reasoningTokens:z.number().nullable(),totalTokens:z.number().nullable(),
  durationMs:z.number().nullable(),retry:z.boolean(),retriedFrom:z.string().optional(),
});
export const labQuestionReportSchema=z.object({
  sample:z.string(),title:z.string(),planned:z.number(),notStarted:z.number(),prepareFailed:z.number(),started:z.number(),
  independentQualified:z.number(),rate:z.number().nullable(),program:labProgramStatsSchema,human:labHumanStatsSchema,
  reasons:z.array(labReasonSchema),
});
export const labReportSchema=z.object({
  format:z.literal(1),batchId:z.string(),generatedAt:z.string(),planned:z.number(),notStarted:z.number(),prepareFailed:z.number(),
  started:z.number(),independentQualified:z.number(),
  rates:z.object({independentQualified:z.number().nullable(),denominator:z.number(),qualifiedQuestionRate:z.number().nullable()}),
  program:labProgramStatsSchema,human:labHumanStatsSchema,
  cost:z.object({
    actualCalls:z.number(),knownCalls:z.number(),missingCalls:z.number(),breakdownMissingCalls:z.number(),missingTraceTrials:z.number(),
    failedCalls:z.number(),retryCalls:z.number(),blockedRequests:z.number(),compactionEvents:z.number(),
    totalTokensKnown:z.number(),inputTokensKnown:z.number(),outputTokensKnown:z.number(),cacheReadTokensKnown:z.number(),
    cacheWriteTokensKnown:z.number(),reasoningTokensKnown:z.number(),failedTokensKnown:z.number(),durationMsKnown:z.number(),durationKnownCalls:z.number(),
    incomplete:z.boolean(),incompleteReasons:z.array(z.string()),
    tokensPerQualified:z.object({value:z.number().nullable(),qualified:z.number(),incomplete:z.boolean(),note:z.string()}),
    note:z.string(),calls:z.array(labCallSchema),
  }),
  byQuestion:z.array(labQuestionReportSchema),
  crossQuestion:z.object({questionCount:z.number(),startedQuestions:z.number(),qualifiedQuestions:z.number(),qualifiedQuestionRate:z.number().nullable(),maxRepeats:z.number(),note:z.string()}),
  reasons:z.array(labReasonSchema),outcomes:z.array(labOutcomeSchema),
  rules:z.object({version:z.string(),checkScope:z.string(),independentQualified:z.string(),programPass:z.string(),humanSatisfaction:z.string(),cost:z.string()}),
  definition:z.string(),note:z.string(),
});
export type LabOutcome=z.infer<typeof labOutcomeSchema>;
export type LabCall=z.infer<typeof labCallSchema>;
export type LabQuestionReport=z.infer<typeof labQuestionReportSchema>;
export type LabReportState=z.infer<typeof labReportSchema>;
