import {z} from "zod";

export const appsSchema=z.object({apps:z.array(z.string())});
const percent=z.number().min(0).max(100).nullable();
export const cockpitSchema=z.object({
  running:z.boolean(),
  accounts:z.array(z.object({
    id:z.string().min(1),email:z.string(),plan:z.string().nullable(),
    membership:z.enum(["active","paused","outside"]),requiresReauth:z.boolean(),
    hourlyPercent:percent,weeklyPercent:percent,quotaFailed:z.boolean(),
  })),
});
export type CockpitSnapshot=z.infer<typeof cockpitSchema>;

export const promptSourceSchema=z.object({
  id:z.string(),label:z.string(),kind:z.string(),scope:z.string(),location:z.string(),
  present:z.boolean(),text:z.string().optional(),editable:z.boolean(),
  order:z.number(),layer:z.enum(["system","tools","messages"]),
  shadowedBy:z.string().optional(),conflict:z.string().optional(),dynamic:z.boolean().optional(),error:z.string().optional(),
});
export const promptSettingSchema=z.object({
  id:z.string(),label:z.string(),kind:z.enum(["text","template","runtime","guard"]),
  resolved:z.object({
    effective:z.enum(["default","global","project","session"]),
    disabled:z.boolean(),summary:z.string(),
    chain:z.array(z.object({layer:z.enum(["global","project","session"]),mode:z.enum(["replace","append","disable"])})),
  }),
  text:z.string().optional(),
  // 每层当前值的指纹：撤销与覆盖时要带上，服务端据此拒绝过期写入
  entries:z.record(z.string(),z.string()).default({}),
});
export const promptHistorySchema=z.object({
  at:z.string(),file:z.string(),id:z.string(),
  actor:z.enum(["user","ai","external","restore"]),
  before:z.object({mode:z.string(),text:z.string()}).nullable(),
  after:z.object({mode:z.string(),text:z.string()}).nullable(),
  diff:z.object({removed:z.array(z.string()),added:z.array(z.string())}),
});
export const sourceEditSchema=z.object({
  at:z.string(),file:z.string(),id:z.string(),actor:z.enum(["user","restore"]),
  before:z.string(),after:z.string(),
});
export const promptCatalogSchema=z.object({
  sources:z.array(promptSourceSchema),
  settings:z.array(promptSettingSchema).default([]),
  history:z.array(promptHistorySchema).default([]),
  sourceHistory:z.array(sourceEditSchema).default([]),
});
export type PromptHistoryEntry=z.infer<typeof promptHistorySchema>;
export type PromptSource=z.infer<typeof promptSourceSchema>;

// Skill management center: the file-level catalog, metadata only. Bodies are read through their own action.
export const skillRowSchema=z.object({name:z.string(),description:z.string(),hidden:z.boolean(),file:z.string()});
export const skillTrashSchema=z.object({key:z.string(),name:z.string(),scope:z.enum(["user","project"]),at:z.string()});
export const skillDisabledSchema=z.object({scope:z.enum(["user","project"]),name:z.string()});
export const skillHistorySchema=z.object({at:z.string(),scope:z.enum(["user","project"]),name:z.string(),actor:z.string(),before:z.string(),after:z.string()});
export const skillCatalogSchema=z.object({
  skills:z.object({user:z.array(skillRowSchema).default([]),project:z.array(skillRowSchema).default([])}),
  trash:z.array(skillTrashSchema).default([]),
  disabled:z.array(skillDisabledSchema).default([]),
  history:z.array(skillHistorySchema).default([]),
});
export type SkillCatalog=z.infer<typeof skillCatalogSchema>;
export type SkillRow=z.infer<typeof skillRowSchema>;
export const skillBodySchema=z.object({scope:z.enum(["user","project"]),name:z.string(),description:z.string(),body:z.string(),file:z.string()});

export const networkRuleSchema=z.object({host:z.string(),port:z.number().optional(),allow:z.boolean()});
export const networkSchema=z.object({
  rules:z.object({global:z.array(networkRuleSchema),containers:z.record(z.string(),z.array(networkRuleSchema))}),
  rejections:z.array(z.object({at:z.string(),container:z.string(),target:z.string(),reason:z.string(),source:z.string()})),
  conflicts:z.array(z.object({container:z.string(),target:z.string()})),
});
export type NetworkState=z.infer<typeof networkSchema>;
export type NetworkRule=z.infer<typeof networkRuleSchema>;

export const changeSchema=z.object({
  id:z.string().min(1).max(256),action:z.enum(["join","remove","refresh"]),
  expected:z.enum(["active","paused","outside"]),
}).strict();
export type CockpitChange=z.infer<typeof changeSchema>;

const flow=z.string().uuid();
export const loginRequest=z.discriminatedUnion("kind",[
  z.object({kind:z.literal("start"),accountId:z.string().min(1).max(256).optional()}).strict(),
  z.object({kind:z.literal("cancel"),flow}).strict(),
  z.object({kind:z.literal("finish"),flow,callback:z.string().max(8192).regex(/^http:\/\/localhost:\d+\/auth\/callback\?/).optional()}).strict(),
]);
export const loginResult=z.discriminatedUnion("kind",[
  z.object({kind:z.literal("started"),flow,authUrl:z.string().max(8192).regex(/^https:\/\/auth\.openai\.com\/oauth\/authorize\?/),expiresIn:z.number().int().min(1).max(600)}),
  z.object({kind:z.literal("saved"),accountId:z.string().min(1)}),
  z.object({kind:z.enum(["waiting","expired","mismatch","cancelled","invalid","busy"])}),
]);
export type LoginRequest=z.infer<typeof loginRequest>;
export type LoginResult=z.infer<typeof loginResult>;

const tokens=z.number().int().min(0);
export const qwenUsageSchema=z.object({
  days:z.array(z.object({date:z.string(),requests:tokens,input:tokens,output:tokens,cacheRead:tokens,total:tokens})),
  models:z.array(z.object({model:z.string(),requests:tokens,input:tokens,output:tokens,total:tokens})),
  lastAt:z.string().nullable(),scannedBytes:tokens,truncated:z.boolean(),
});
export type QwenUsage=z.infer<typeof qwenUsageSchema>;

const usageTotals=z.object({requests:tokens,input:tokens,output:tokens,cacheRead:tokens,cacheWrite:tokens,total:tokens});
const usageDay=z.object({date:z.string()}).merge(usageTotals);
export type UsageDay=z.infer<typeof usageDay>;
export const aiUsageSchema=z.object({
  coverage:z.object({firstAt:z.string().nullable(),lastAt:z.string().nullable()}),
  days:z.array(usageDay),
  hours:z.array(z.object({hour:tokens,requests:tokens,total:tokens})),
  models:z.array(z.object({provider:z.string(),model:z.string()}).merge(usageTotals)),
  purposes:z.record(z.string(),usageTotals),
  unknown:z.object({requests:tokens,noUsage:tokens,interrupted:tokens}),
  totalKnown:usageTotals,
  records:z.object({total:tokens,page:tokens,pageSize:tokens,items:z.array(z.object({t:tokens,file:z.string(),entry:z.string(),provider:z.string(),model:z.string(),purpose:z.string(),status:z.string(),usage:z.object({input:tokens,output:tokens,cacheRead:tokens,cacheWrite:tokens,reasoning:tokens.nullable()}).nullable()}))}),
  unattributed:z.object({requests:tokens,providers:z.array(z.string()),firstAt:z.string().nullable(),lastAt:z.string().nullable()}),
});
export type AiUsage=z.infer<typeof aiUsageSchema>;

export const sessionToolSchema=z.object({
  name:z.string(),description:z.string(),active:z.boolean(),builtin:z.boolean(),
  sourcePath:z.string(),source:z.string(),scope:z.string(),origin:z.string(),
});
export const sessionExtensionSchema=z.object({
  path:z.string(),source:z.string(),scope:z.string(),
  events:z.array(z.string()),tools:z.array(z.string()),commands:z.array(z.string()),
});
export const mobileHandlerSchema=z.object({id:z.string(),label:z.string(),timing:z.string(),source:z.string()});
export const traceEventSchema=z.object({
  at:z.string(),
  boundary:z.enum(["input","session-start","context","send","response","tool","task","end"]),
  actor:z.string(),effect:z.enum(["observe","rewrite","reject","error"]),
  summary:z.string(),
  diff:z.object({before:z.string(),after:z.string()}).optional(),
});
export const sessionToolsSchema=z.object({
  tools:z.array(sessionToolSchema),
  extensions:z.array(sessionExtensionSchema),
  handlers:z.array(mobileHandlerSchema).default([]),
  errors:z.array(z.object({path:z.string(),error:z.string()})).default([]),
  warnings:z.array(z.object({path:z.string(),warning:z.string()})).default([]),
  events:z.array(traceEventSchema).default([]),
  selection:z.object({active:z.array(z.string()),rejected:z.array(z.object({name:z.string(),reason:z.string()})),changed:z.boolean()}).optional(),
});
export type SessionToolsView=z.infer<typeof sessionToolsSchema>;
export const requestSnapshotSchema=z.object({
  environment:z.enum(["host","container"]),
  sessionFile:z.string(),
  at:z.string(),
  replyId:z.string().optional(),
  requestId:z.string(),
  attempt:z.number().int().nonnegative(),
  kind:z.enum(["preview","pre-send","sent"]),
  part:z.string(),
  text:z.string(),
  truncated:z.boolean(),
  source:z.enum(["chat","compaction"]),
  irreducible:z.boolean(),
});
export const partEstimateSchema=z.object({
  part:z.string(),
  chars:z.number().int().nonnegative(),
  tokens:z.number().int().nonnegative(),
});
export const realUsageSchema=z.object({
  input:z.number().nonnegative(),
  output:z.number().nonnegative(),
  cacheRead:z.number().nonnegative(),
  cacheWrite:z.number().nonnegative(),
  reasoning:z.number().nonnegative().optional(),
  total:z.number().nonnegative(),
});
export const occupancySchema=z.object({
  requestId:z.string().optional(),
  method:z.string(),
  estimate:z.literal(true),
  parts:z.array(partEstimateSchema),
  attributedTokens:z.number().int().nonnegative(),
  real:realUsageSchema.optional(),
  unattributedInput:z.number().int().nonnegative().optional(),
});
export const sessionUsageSchema=z.object({
  entries:z.number().int().nonnegative(),
  storedBytes:z.number().int().nonnegative(),
  capacityBytes:z.number().int().nonnegative(),
});
export const sessionRequestsSchema=z.object({
  boundary:z.literal("pre-send"),
  providerReceipt:z.literal("unknown"),
  history:z.literal("captured-only"),
  attemptBoundary:z.literal("payload-callback"),
  hiddenTransportRetries:z.literal("unknown"),
  unsent:z.string(),
  retention:z.string(),
  capacity:z.number().int().nonnegative(),
  usage:sessionUsageSchema.optional(),
  snapshots:z.array(requestSnapshotSchema),
  occupancy:z.array(occupancySchema),
});
export type PartEstimate=z.infer<typeof partEstimateSchema>;
export type RealUsage=z.infer<typeof realUsageSchema>;
export type Occupancy=z.infer<typeof occupancySchema>;
export type RequestSnapshot=z.infer<typeof requestSnapshotSchema>;
export type SessionRequestsView=z.infer<typeof sessionRequestsSchema>;
// The unified timeline: the session's bounded trace with each send step carrying its captured
// pre-send parts and the per-part change from the previous send.
const timelinePartSchema=z.object({part:z.string(),text:z.string(),truncated:z.boolean(),irreducible:z.boolean()});
const timelineDiffRowSchema=z.object({part:z.string(),kind:z.enum(["changed","added","removed"])});
export const timelineStepSchema=z.object({
  at:z.string(),
  boundary:z.string(),
  actor:z.string(),
  effect:z.string(),
  summary:z.string(),
  rewrite:z.object({before:z.string(),after:z.string()}).optional(),
  incomplete:z.boolean().optional(),
  parts:z.array(timelinePartSchema).optional(),
  diff:z.array(timelineDiffRowSchema).optional(),
});
export const sessionTraceSchema=z.object({
  boundary:z.literal("pre-send"),
  providerReceipt:z.literal("unknown"),
  retention:z.string(),
  usage:sessionUsageSchema.optional(),
  steps:z.array(timelineStepSchema),
});
export type SessionUsage=z.infer<typeof sessionUsageSchema>;
export type TimelineStep=z.infer<typeof timelineStepSchema>;
export type SessionTraceView=z.infer<typeof sessionTraceSchema>;
export const labSavepointSchema=z.object({id:z.string(),cwd:z.string(),files:z.number()});
export const labGroupSchema=z.object({id:z.string(),label:z.string(),task:z.string(),variable:z.object({param:z.string(),value:z.string()})});
export const labSchema=z.object({savepoints:z.array(labSavepointSchema),groups:z.array(labGroupSchema)});
export const labRunResultSchema=z.object({group:z.string(),outcome:z.enum(["detected","completed","failed","interrupted","unlaunched","incomplete"]),startVerified:z.boolean()});
export const labSummarySchema=z.object({launched:z.number(),detections:z.number(),detectionRate:z.number().nullable(),failed:z.number(),interrupted:z.number(),unlaunched:z.number(),incomplete:z.number(),completed:z.number()});
export const labReviewSchema=z.object({summary:labSummarySchema,runs:z.array(labRunResultSchema)});
export const labComparisonSchema=z.object({clean:z.boolean(),expected:z.object({param:z.string(),a:z.string(),b:z.string()}),unexpected:z.array(z.object({field:z.string(),a:z.unknown(),b:z.unknown()}))});
export const labEvaluationSchema=z.object({dimension:z.string(),score:z.number(),basis:z.string()});
export const labDisagreementSchema=z.object({distinct:z.number(),spread:z.number()});
export const labBlindPairingSchema=z.object({pairId:z.string(),leftLabel:z.string(),rightLabel:z.string(),seed:z.number(),leftArtifact:z.string(),rightArtifact:z.string(),leftGroup:z.string(),rightGroup:z.string(),choice:z.enum(["left","right","tie"]),revealed:z.boolean()});
export const labActionSchema=z.object({id:z.string().optional(),label:z.string().optional(),task:z.string().optional(),variable:labGroupSchema.shape.variable.optional(),runId:z.string().optional(),loop:z.boolean().optional(),repeats:z.number().optional(),startVerified:z.boolean().optional(),stopped:z.boolean().optional(),clean:z.boolean().optional(),expected:labComparisonSchema.shape.expected.optional(),unexpected:labComparisonSchema.shape.unexpected.optional(),summary:labSummarySchema.optional(),runs:z.array(labRunResultSchema).optional(),error:z.string().optional(),status:z.enum(["done","failed"]).optional(),scores:z.array(labEvaluationSchema).optional(),disagreement:labDisagreementSchema.optional(),modelVersion:z.string().optional(),pairing:labBlindPairingSchema.optional(),leaks:z.boolean().optional(),revealed:z.boolean().optional(),preferredGroup:z.string().optional()});
export type LabSavepoint=z.infer<typeof labSavepointSchema>;
export type LabGroup=z.infer<typeof labGroupSchema>;
export type LabStateView=z.infer<typeof labSchema>;
export type LabRunResult=z.infer<typeof labRunResultSchema>;
export type LabSummary=z.infer<typeof labSummarySchema>;
export type LabReview=z.infer<typeof labReviewSchema>;
export type LabComparison=z.infer<typeof labComparisonSchema>;
export type LabActionResult=z.infer<typeof labActionSchema>;
