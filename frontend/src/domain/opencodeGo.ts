import {z} from "zod";

const micro=z.number().nonnegative();
export const opencodeGoMeterSchema=z.object({
  key:z.enum(["fiveHour","week","month"]),
  startsAt:z.string().nullable(),
  resetsAt:z.string().nullable(),
  limitMicroCents:micro,
  usedMicroCents:micro,
});
export const opencodeGoSchema=z.object({
  signedIn:z.boolean(),
  reason:z.string().optional(),
  error:z.string().optional(),
  product:z.string().nullable().optional(),
  termEndsAt:z.string().nullable().optional(),
  cancelAtPeriodEnd:z.boolean().optional(),
  resumability:z.string().nullable().optional(),
  meters:z.array(opencodeGoMeterSchema).default([]),
  activity:z.object({
    startsAt:z.string().nullable(),
    daily:z.array(z.object({date:z.string(),costMicroCents:micro,tokens:micro,requests:micro})),
  }).optional(),
  fetchedAt:z.string(),
});
export type OpenCodeGoSnapshot=z.infer<typeof opencodeGoSchema>;
