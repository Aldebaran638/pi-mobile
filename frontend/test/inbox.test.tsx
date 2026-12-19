import {cleanup,render,screen} from "@testing-library/react";
import {afterEach,expect,test} from "vitest";
import {groupByRequirement} from "../src/domain/inbox";
import {SessionInbox} from "../src/components/overlays/SessionInbox";
import {useChatStore,useOverlayStore} from "../src/store/stores";

afterEach(()=>{cleanup();useChatStore.setState({board:undefined});useOverlayStore.setState({questions:[],dialog:undefined,terminals:[]});});

const row=(id:string,text:string,status:"pending"|"active"|"blocked"|"done",parent?:string)=>({id,group:"g",text,status,...(parent?{parent}:{})});

test("inbox groups work under the requirement it belongs to",()=>{
  const project=[row("U1","阶段 3","active"),row("U11","写任务书","active","U1"),row("U12","发布","blocked","U1"),row("U2","阶段 4","active")];
  const groups=groupByRequirement([project[2]!,row("U111","子子项","blocked","U11"),project[3]!],project);
  expect(groups.map(group=>group.key)).toEqual(["U1","U2"]);
  expect(groups[0]!.rows.map(item=>item.id)).toEqual(["U12","U111"]);
  expect(groups[0]!.label).toContain("阶段 3");
});

test("a missing parent or a cycle still lists the work",()=>{
  const project=[{...row("A","孤儿","blocked","gone"),id:"A"},{...row("B","互相","blocked","C")},{...row("C","依赖","blocked","B")}];
  const groups=groupByRequirement(project,project);
  expect(groups.map(group=>group.key).sort()).toEqual(["A","B","C"]);
});

test("the panel shows the requirement header next to its rows",()=>{
  useChatStore.setState({board:{revision:"1",project:[row("U1","阶段 3","active"),row("U12","发布","blocked","U1")],steps:[]}});
  render(<SessionInbox sessionFile="/a" close={()=>{}} tasks={()=>{}} terminal={()=>{}}/>);
  expect(screen.getAllByText("U1 · 阶段 3").length).toBeGreaterThan(0);
  expect(screen.getByText("U12 · 发布")).toBeTruthy();
  expect(screen.getByText(/需要你决定 · 0/)).toBeTruthy();
});
