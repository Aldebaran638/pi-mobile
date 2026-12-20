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
