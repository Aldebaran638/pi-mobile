import {z} from "zod";

const status=z.enum(["pending","active","done","blocked"]);
const row=z.object({outcome:z.string().optional(),acceptance:z.array(z.string()).optional(),checks:z.array(z.object({passed:z.boolean(),result:z.string(),proof:z.string()})).optional(),parent:z.string().optional(),depends:z.array(z.string()).optional(),id:z.string(),group:z.string(),text:z.string(),status,result:z.string().optional(),next:z.string().optional(),proof:z.string().optional(),app:z.object({hash:z.string(),at:z.string(),size:z.number()}).optional(),archived:z.boolean().optional(),archiveResult:z.enum(["done","partial"]).optional()});
const run=z.object({list:z.enum(["steps","project"]),state:z.enum(["running","paused","cancelled","finished"]),reason:z.string(),scope:z.array(z.string()).optional()});
// mode 旧服务端没有：缺省按关闭处理，不让清单自动催促模型。
const review=z.object({id:z.string(),reason:z.string(),original:z.string().optional(),status:z.string().optional()});
const history=z.object({id:z.string(),list:z.string(),at:z.string(),summary:z.string()});
const book=z.object({
  id:z.string(),version:z.number(),status:z.enum(["draft","approved"]),
  draft:z.object({requirement:z.string(),title:z.string(),purpose:z.string(),outcome:z.string(),current:z.string(),
    scope:z.array(z.string()),outOfScope:z.array(z.string()),risks:z.array(z.string()),permissions:z.array(z.string()),
    acceptance:z.array(z.object({id:z.string(),text:z.string(),check:z.string(),auto:z.string().optional()})),
    breakdown:z.array(z.object({text:z.string(),acceptance:z.array(z.string()),depends:z.array(z.number()).optional()}))}),
  tasks:z.array(z.string()),approval:z.object({at:z.string(),mode:z.enum(["plan","execute"]),model:z.string().optional(),thinking:z.string().optional()}).optional(),
  changes:z.array(z.object({field:z.string(),kind:z.enum(["added","removed","changed"]),was:z.string().optional(),now:z.string().optional()})).optional(),
  baseVersion:z.number().optional(),
  progress:z.record(z.string(),z.object({state:z.enum(["met","blocked","todo","running"]),tasks:z.array(row)})).optional(),
});
export type TaskBook=z.infer<typeof book>;
const goals=z.array(z.object({
  id:z.string().optional(),key:z.string().optional(),goal:z.string(),outcome:z.string(),steps:z.array(z.string()),acceptance:z.array(z.string()),depends:z.array(z.string()).optional(),
}));
const plan=z.object({id:z.string(),revision:z.string(),previous:z.string().nullable(),requirements:goals,version:z.number().int().positive(),baseline:goals.optional()});
export const boardSchema=z.object({plan:plan.optional(),book:book.optional(),review:z.array(review).optional(),history:z.array(history).optional(),revision:z.string(),project:z.array(row),steps:z.array(row),run:run.optional(),mode:z.enum(["off","on"]).optional()});
export type TaskBoard=z.infer<typeof boardSchema>;
export type Task=z.infer<typeof row>;
export type TaskList="steps"|"project";
export type TaskChange=
  | {kind:"start"|"pause"|"cancel"}
  | {kind:"status";id:string;status:Task["status"]}
  | {kind:"add";text:string;group?:string;parent?:string}
  | {kind:"dependencies";id:string;depends:string[]}
  | {kind:"rename";id:string;text:string}
  | {kind:"move";id:string;direction:"up"|"down"}
  | {kind:"split";id:string;parts:string[]}
  | {kind:"delete";id:string}
  // 归档是标记，只有用户能触发（手机走 task-edit 帧）。
  | {kind:"archive";ids:string[]}
  | {kind:"unarchive";ids:string[]}
  | {kind:"book-approve";id:string;mode:"plan"|"execute";model?:string;thinking?:string};
export const labels={pending:"待办",active:"进行中",done:"完成",blocked:"阻塞"};
export const modeLabel=(board:TaskBoard)=>board.mode==="on"?"开启":"关闭";
export function completed(rows:Task[]){return rows.filter(row=>row.status==="done").length;}
