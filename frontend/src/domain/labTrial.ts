// Minimal real-trial entry for the lab: one question, two serial attempts, intranet only.
import {z} from "zod";
export const labTrialPlanSchema=z.object({
  sample:z.string(),title:z.string(),prompt:z.string(),checkMode:z.enum(["sample","generic"]),
  repeats:z.number(),serial:z.literal(true),
  model:z.object({provider:z.literal("intranet"),id:z.string(),thinking:z.string()}),
  skill:z.string(),constraints:z.array(z.string()),image:z.string(),
  limits:z.object({requests:z.number(),minutes:z.number(),tokens:z.number()}),
  total:z.object({attempts:z.number(),requests:z.number(),minutes:z.number(),tokens:z.number()}),
});
export const labTrialLastRunSchema=z.object({
  batchId:z.string(),mode:z.enum(["real","mock"]),status:z.enum(["created","running","complete","stopped","paused"]),
  measured:z.object({started:z.number(),delivered:z.number(),failed:z.number(),cancelled:z.number(),pending:z.number()}),
  human:z.object({rated:z.number(),unrated:z.number(),reviewState:z.enum(["none","sealed","revealed"]),judged:z.number(),later:z.number(),pending:z.number()}),
});
export const labTrialSchema=z.object({
  ready:z.boolean(),problems:z.array(z.string()),plan:labTrialPlanSchema.nullable(),planError:z.string().optional(),lastRun:labTrialLastRunSchema.nullable(),
});
export const labTrialStartSchema=z.object({started:z.literal(true),batchId:z.string()});
export type LabTrialPlan=z.infer<typeof labTrialPlanSchema>;
export type LabTrialLastRun=z.infer<typeof labTrialLastRunSchema>;
export type LabTrialState=z.infer<typeof labTrialSchema>;
