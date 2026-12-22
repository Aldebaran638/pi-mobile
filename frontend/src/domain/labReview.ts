// 逐件盲评视图：公开投影只含匿名票据与题目内容，评价与进度分开记录。
import {z} from "zod";

export const labReviewEvaluationSchema=z.object({
  choice:z.enum(["usable","needs-work","later"]),note:z.string().optional(),selfMarked:z.boolean().optional(),updatedAt:z.string(),
});
export const labReviewItemSchema=z.object({
  ticket:z.string(),title:z.string(),prompt:z.string(),reviewPoints:z.string(),evaluation:labReviewEvaluationSchema.optional(),
});
export const labReviewSchema=z.object({
  state:z.enum(["sealed","revealed"]),sealedAt:z.string(),note:z.string(),revision:z.string(),total:z.number(),excludedCount:z.number(),
  items:z.array(labReviewItemSchema),
  progress:z.object({evaluated:z.number(),later:z.number(),pending:z.number(),remaining:z.number(),nextTicket:z.string().optional()}),
});
export const labReviewPreviewSchema=z.object({url:z.string(),expiresAt:z.string()});
export type LabReviewEvaluation=z.infer<typeof labReviewEvaluationSchema>;
export type LabReviewItem=z.infer<typeof labReviewItemSchema>;
export type LabReviewState=z.infer<typeof labReviewSchema>;
