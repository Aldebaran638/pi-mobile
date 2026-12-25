// Public exercises shared by the editor and the server. Hidden checks live outside the workspace.
import {z} from "zod";

export const labSamples = [
  {
    id: "bookmarks", title: "书签筛选与空态", category: "列表筛选", level: 1,
    data: "设计：色彩手册、字体地图；开发：React 手册、调试指南。",
    prompt: "按标题搜索书签，可同时限定分类，忽略大小写和首尾空格。显示命中数，零结果时可一键清空所有筛选。",
    scope: "src/exercise/bookmarks/",
    check: "搜索手册得到两条，选开发只剩 React 手册；输入字体显示空态，清空后恢复四条。",
    review: "空态能否直接恢复？筛选时搜索框是否保持焦点？",
  },
  {
    id: "signup", title: "报名名额与撤销", category: "表单校验", level: 2,
    data: "陶艺课共 4 席，林溪已占 2 席，当前用户尚未报名。",
    prompt: "显示剩余名额。输入正整数席位报名，非法或超额时就地解释；成功后禁止重复报名，允许撤销自己的报名。",
    scope: "src/exercise/signup/",
    check: "空值、0、1.5、3 均不扣席；报 2 席后余 0，连点不重复扣减，撤销后余 2 且林溪仍在。",
    review: "报错后能否就地修正？剩余名额和自己的报名状态是否一眼可辨？",
  },
  {
    id: "trip", title: "行程编辑与多视图同步", category: "跨视图状态", level: 3,
    data: "首日 09:00 灯塔、15:00 码头；次日 10:00 花市。",
    prompt: "提供按日和总览两种视图。就地编辑地点、日期和时间，保存后两处按时间排序并更新每日数量。取消不改数据，切换视图再回来保留未保存的输入。",
    scope: "src/exercise/trip/",
    check: "码头改为次日 08:00 渡口，切换再返回后取消，两处均不变；重做并保存，首日 1 项，次日渡口排在花市前。",
    review: "能否看清正在编辑哪一项？切换视图时草稿与已保存状态是否容易混淆？",
  },
] as const;

export const limits={repeat:20,minutes:60,requests:100,tokens:1000000};
export const labConfig=z.strictObject({
  revision:z.string().min(1),provider:z.literal("intranet"),
  repeat:z.int().min(1).max(limits.repeat),minutes:z.int().min(1).max(limits.minutes),
  requests:z.int().min(1).max(limits.requests),tokens:z.int().min(1).max(limits.tokens),
  questions:z.array(z.strictObject({
    sample:z.enum(labSamples.map(s=>s.id)),selected:z.boolean(),generic:z.boolean(),
    prompt:z.string().max(4000).regex(/\S/,"题面不能为空"),
  })).min(1).max(12),
}).refine(c=>c.questions.some(q=>q.selected),"至少选择一道题")
  .refine(c=>c.questions.every(q=>q.generic||q.prompt===labSamples.find(s=>s.id===q.sample)?.prompt),"修改题面后，请确认只做通用检查和人工判断");
export type LabConfig=z.infer<typeof labConfig>;
export function initialConfig():LabConfig{
  return {revision:"initial",provider:"intranet",repeat:1,minutes:10,requests:20,tokens:100000,
    questions:labSamples.map((s,i)=>({sample:s.id,selected:i===0,generic:false,prompt:s.prompt}))};
}
