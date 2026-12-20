// 流程图只画前置依赖：父子关系不产生连线，分层按最深的前置项算。
import {expect,test} from "vitest";
import {dependencyGraph,layoutDown} from "../src/domain/taskGraph";
import type {Task} from "../src/domain/taskBoard";

const task=(id:string,extra:Partial<Task>={}):Task=>({id,group:"测试",text:id,status:"pending",...extra} as Task);

test("父子关系不画线，只有 depends 才算",()=>{
  const rows=[task("A"),task("B",{parent:"A"}),task("C",{depends:["A"]})];
  const graph=dependencyGraph(rows);
  expect(graph.edges).toEqual([{from:"A",to:"C"}]);
  expect(graph.nodes.find(node=>node.id==="B")?.layer).toBe(0);
});

test("分层按最深的前置项：链与分支都对",()=>{
  const rows=[task("A"),task("B",{depends:["A"]}),task("C",{depends:["B"]}),
    task("D",{depends:["A","C"]}),task("E")];
  const graph=dependencyGraph(rows);
  const layer=(id:string)=>graph.nodes.find(node=>node.id===id)?.layer;
  expect([layer("A"),layer("B"),layer("C"),layer("D"),layer("E")]).toEqual([0,1,2,3,0]);
  expect(graph.layerCount).toBe(4);
});

test("竖排把每层分成一行，顺序与看板一致",()=>{
  const rows=[task("A"),task("B"),task("C",{depends:["A"]}),task("D",{depends:["A"]})];
  const tiers=layoutDown(dependencyGraph(rows));
  expect(tiers.map(tier=>tier.map(node=>node.id))).toEqual([["A","B"],["C","D"]]);
});

test("指向未在当前列表里的前置项（已归档或未知）不会凭空生节点",()=>{
  const rows=[task("A",{depends:["GONE"]})];
  const graph=dependencyGraph(rows);
  expect(graph.nodes.map(node=>node.id)).toEqual(["A"]);
  expect(graph.edges).toEqual([]);
});

test("环被报告出来，不会把布局挂死",()=>{
  const rows=[task("A",{depends:["B"]}),task("B",{depends:["A"]})];
  const graph=dependencyGraph(rows);
  expect(graph.cycles.length).toBeGreaterThan(0);
  expect(graph.nodes.length).toBe(2);
});
