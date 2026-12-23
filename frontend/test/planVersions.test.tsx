import {expect,test} from "vitest";
import {createRoot} from "react-dom/client";
import {act} from "react";
import {TaskPanel} from "../src/components/tasks/TaskPanel";
import {PendingDialog} from "../src/components/pending/PendingDialog";
import {PlanGoals} from "../src/components/tasks/PlanGoals";
import {dialogSchema} from "../src/domain/protocol";
import {useChatStore,useOverlayStore} from "../src/store/stores";
import {boardSchema} from "../src/domain/taskBoard";

test("expanded goal shows outcome, acceptance result and evidence",()=>{
  const board=boardSchema.parse({revision:"r",steps:[],project:[{id:"T01",group:"测试",text:"查询",status:"blocked",outcome:"返回结果",acceptance:["结果可见"],checks:[{passed:false,result:"未收到数据",proof:"uploads/failed.png"}]}]});
  const host=document.createElement("div");
  const root=createRoot(host);
  act(()=>root.render(<TaskPanel board={board} sessionFile="demo" close={()=>{}}/>));
  // 详情用 0fr/1fr 折叠，DOM 常驻；收起由 class 与 aria-hidden 表达，不靠文本消失。
  expect(host.querySelector(".collapse-wrap")?.classList.contains("open")).toBe(false);
  expect(host.querySelector(".collapse-wrap")?.getAttribute("aria-hidden")).toBe("true");
  act(()=>host.querySelector<HTMLButtonElement>(".expand-card-toggle")!.click());
  expect(host.textContent).toContain("返回结果");
  expect(host.textContent).toContain("结果可见");
  expect(host.textContent).toContain("未收到数据");
  expect(host.querySelector(".task-proof")?.getAttribute("href")).toContain("failed.png");
  act(()=>root.unmount());
});

test("execution dialog binds the reviewed version, diff and profile",()=>{
  const goal={goal:"搜索",outcome:"返回结果",steps:["读取"],acceptance:["结果可见"]};
  const board=boardSchema.parse({revision:"r",project:[],steps:[],plan:{id:"b",previous:"a",revision:"r",version:2,baseline:[{...goal,outcome:"旧效果"}],requirements:[goal]}});
  useChatStore.setState({board,models:[{id:"work",provider:"local",name:"Work"}]});
  useOverlayStore.setState({dialog:dialogSchema.parse({type:"ui-select",title:"执行计划",options:["关闭预览"],id:"review",execution:{draftId:"b",model:"local/work",thinkingLevel:"high"}})});
  const host=document.createElement("div");
  const root=createRoot(host);
  act(()=>root.render(<PendingDialog/>));
  expect(host.textContent).toContain("搜索");
  expect(host.textContent).toContain("旧效果 → 返回结果");
  expect(host.querySelector(".task-controls")).toBeNull();
  expect(Array.from(host.querySelectorAll(".plan-pick"),node=>node.textContent)).toEqual(["Work · local","高"]);
  // 执行模型与档位不再用原生下拉：手机 WebView 点不开。
  expect(host.querySelectorAll("select")).toHaveLength(0);
  act(()=>{useChatStore.setState({board:{...board,revision:"new"}});});
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("重新核对");
  expect(host.querySelector(".dialog-opt")).toBeNull();
  act(()=>root.unmount());
  useOverlayStore.setState({dialog:undefined});
  useChatStore.setState({board:undefined,models:[]});
});

test("a proposal shows as a review-marked row in the requirement list, no draft tab",()=>{
  const goal={id:"T01",goal:"查询",outcome:"展示",steps:["读取"],acceptance:["可见"]};
  const board=boardSchema.parse({revision:"r",project:[],steps:[],plan:{id:"b",previous:null,revision:"r",version:1,requirements:[goal]}});
  const host=document.createElement("div");
  const root=createRoot(host);
  act(()=>root.render(<TaskPanel board={board} sessionFile="demo" close={()=>{}}/>));
  expect(host.textContent).not.toContain("草稿");
  expect(host.querySelector('[data-state="review"]')).toBeTruthy();
  expect(host.textContent).toContain("查询");
  act(()=>root.unmount());
});

test("a proposal dependency key resolves to the other proposed requirement",()=>{
  const base={outcome:"展示",steps:["读取"],acceptance:["可见"]};
  const board=boardSchema.parse({revision:"r",project:[],steps:[],plan:{id:"b",previous:"a",revision:"r",version:2,
    baseline:[{key:"first",goal:"准备环境",...base},{key:"second",goal:"实现功能",...base}],
    requirements:[{key:"first",goal:"准备环境",...base},{key:"second",goal:"实现功能",...base,depends:["first"]}]}});
  const host=document.createElement("div");
  const root=createRoot(host);
  act(()=>root.render(<PlanGoals plan={board.plan!} rows={board.project} sessionFile="demo"/>));
  expect(host.querySelectorAll("article.expand-card").length).toBe(2);
  expect(host.querySelector("article.expand-card .expand-card-meta")?.textContent).toContain("first");
  expect(host.querySelector(".task-diff .section-changes-toggle")?.getAttribute("aria-expanded")).toBe("false");
  const rows=host.querySelectorAll<HTMLButtonElement>(".expand-card-toggle");
  act(()=>rows[1]!.click());
  expect(host.querySelectorAll(".expand-card .section-steps .section-step-chip").length).toBeGreaterThan(0);
  expect(host.querySelector(".section-acceptance")?.textContent).toContain("可见");
  expect(host.querySelector(".task-depends")?.textContent).toContain("准备环境");
  expect(host.querySelector(".task-depends")?.textContent).not.toContain("first");
  expect(host.querySelector(".task-diff")?.textContent).toContain("实现功能 · 依赖 1：无 → 准备环境");
  act(()=>root.unmount());
});
