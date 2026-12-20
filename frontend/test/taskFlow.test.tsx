// 流程图节点：状态画在节点上（与任务面板同一个点），不是靠文字说明。
import {cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {dependencyGraph} from "../src/domain/taskGraph";
import {TaskFlow} from "../src/components/overlays/TaskFlow";
import type {Task} from "../src/domain/taskBoard";

const task=(id:string,status:Task["status"],extra:Partial<Task>={}):Task=>({id,group:"测试",text:`任务${id}`,status,...extra} as Task);
afterEach(cleanup);

test("四种状态都在节点上带同一个状态点，颜色由 data-state 决定",()=>{
  const rows=[task("A","pending"),task("B","active"),task("C","done"),task("D","blocked")];
  const {container}=render(<TaskFlow graph={dependencyGraph(rows)} rows={rows}/>);
  const nodes=[...container.querySelectorAll(".task-flow-node")];
  expect(nodes.map(node=>node.getAttribute("data-state"))).toEqual(["pending","active","done","blocked"]);
  const dots=[...container.querySelectorAll(".task-flow-node .task-dot")];
  expect(dots.map(dot=>dot.getAttribute("data-state"))).toEqual(["pending","active","done","blocked"]);
});

test("节点文字只写任务名，不写状态词",()=>{
  const rows=[task("A","blocked")];
  const {container}=render(<TaskFlow graph={dependencyGraph(rows)} rows={rows}/>);
  const text=container.querySelector(".task-flow-text")?.textContent ?? "";
  expect(text).toBe("任务A");
  expect(text).not.toContain("阻塞");
});

test("按依赖分层竖排，点节点回调",()=>{
  const rows=[task("A","done"),task("B","pending",{depends:["A"]}),task("C","pending",{depends:["B"]})];
  const opened:string[]=[];
  const {container}=render(<TaskFlow graph={dependencyGraph(rows)} rows={rows} onOpen={id=>opened.push(id)}/>);
  const tiers=[...container.querySelectorAll(".task-flow-tier")];
  expect(tiers.map(tier=>[...tier.querySelectorAll(".task-flow-node")].map(node=>node.getAttribute("title")?.split(" · ")[1]))).toEqual([["A"],["B"],["C"]]);
  const node=tiers[1]!.querySelector("button")!;
  fireEvent.click(node);
  expect(opened).toEqual(["B"]);
});

// 视图切换与点击：切到流程图再点节点会回到列表并展开那一行，两边 DOM 都在（不重建）。
test("任务面板里切换视图并点节点回到详情",async()=>{
  const {TaskPanel}=await import("../src/components/overlays/TaskPanel");
  const board={revision:"r",steps:[],history:[],review:[],removed:[],project:[
    {id:"A",group:"测试",text:"任务A",status:"done"},
    {id:"B",group:"测试",text:"任务B",status:"pending",depends:["A"]},
  ]};
  const {container}=render(<TaskPanel board={board as never} sessionFile="/s.jsonl" close={()=>{}}/>);
  const toggle=container.querySelector<HTMLButtonElement>(".task-view-toggle")!;
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  const view=container.querySelector(".task-view")!;
  // 两种视图同时存在：切换只改 class。
  expect(container.querySelector(".task-view-list")).toBeTruthy();
  expect(container.querySelector(".task-view-flow")).toBeTruthy();
  fireEvent.click(toggle);
  expect(view.classList.contains("show-flow")).toBe(true);
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  // 点流程图里的节点：回到列表并展开该任务。
  fireEvent.click(container.querySelectorAll(".task-flow-node")[1]!);
  expect(view.classList.contains("show-flow")).toBe(false);
  expect(container.querySelector('.task-detail[aria-expanded=true]')).toBeTruthy();
});
