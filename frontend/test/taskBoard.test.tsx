import {act,cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {TaskPanel} from "../src/components/tasks/TaskPanel";
import {messageSchema} from "../src/domain/protocol";
import {boardSchema,type TaskBoard} from "../src/domain/taskBoard";
import {receive} from "../src/store/receive";
import {send} from "../src/store/runtime";
import {useChatStore} from "../src/store/stores";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true),api:{fileUrl:(path:string)=>path}}));
const sessionFile="/job/session.jsonl";
const row={id:"T04",group:"T · 任务",text:"编辑步骤",status:"active"} as const;
const board:TaskBoard={revision:"v1",mode:"on",steps:[],project:[row,{...row,id:"T05",status:"done",text:"恢复"}]};
const props={board,sessionFile,close:vi.fn()};
const button=(name:string)=>screen.getByRole<HTMLButtonElement>("button",{name});
// 低频操作都收在行的 ⋮ 菜单里：先点开再选。
const openMenu=(id:string)=>fireEvent.click(button(`更多操作 ${id}`));
const menuItem=(name:string)=>screen.getByRole<HTMLButtonElement>("menuitem",{name});
const statusItem=(name:string)=>screen.getByRole<HTMLButtonElement>("menuitemradio",{name});
afterEach(()=>{cleanup();vi.clearAllMocks();useChatStore.setState({taskResult:undefined,board:undefined,session:undefined});});

test("split is a revision-checked single operation; preserve draft until the server confirms",()=>{
  render(<TaskPanel {...props}/>);
  fireEvent.click(button("展开 T04"));
  openMenu("T04");
  expect(menuItem("上移").disabled).toBe(true);
  fireEvent.click(menuItem("拆分"));
  const draft=screen.getByRole("textbox");
  expect(draft.classList.contains("text-area")).toBe(true);
  fireEvent.change(draft,{target:{value:"一步"}});
  expect(button("保存").disabled).toBe(true);
  fireEvent.change(draft,{target:{value:"一步\n 二步"}});
  fireEvent.click(button("保存"));
  const message=vi.mocked(send).mock.calls[0]?.[0];
  expect(message).toMatchObject({type:"task-edit",sessionFile,revision:"v1",edit:{list:"project",change:{kind:"split",id:"T04",parts:["一步","二步"]}}});
  if(message?.type!=="task-edit")throw new Error("missing task edit");
  act(()=>useChatStore.setState({taskResult:{requestId:"unrelated"}}));
  expect(screen.getByRole("textbox")).toBe(draft);
  act(()=>useChatStore.setState({taskResult:{requestId:message.requestId}}));
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("a newer board prevents stale writes without discarding text",()=>{
  const view=render(<TaskPanel {...props}/>);
  fireEvent.click(button("展开 T04"));openMenu("T04");fireEvent.click(menuItem("改名"));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"我正在改"}});
  view.rerender(<TaskPanel {...props} board={{...board,revision:"v2"}}/>);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("我正在改");
  expect(button("保存").disabled).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

test("destructive actions need confirmation, protected tasks only permit a status change",()=>{
  const view=render(<TaskPanel {...props}/>);
  fireEvent.click(button("展开 T04"));openMenu("T04");fireEvent.click(menuItem("删除"));
  expect(send).not.toHaveBeenCalled();fireEvent.click(button("取消"));
  view.rerender(<TaskPanel {...props} board={{...board,project:[{...row,group:"L · 需用户明确授权"}]}}/>);
  openMenu("T04");
  expect(screen.queryByRole("menuitem",{name:"删除"})).toBeNull();
  fireEvent.click(statusItem("阻塞"));
  expect(send).toHaveBeenCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"status",id:"T04",status:"blocked"}}}));
});

test("project execution needs a separate confirmation; the panel shows evidence and pause controls",()=>{
  const view=render(<TaskPanel {...props}/>);
  // 开始会真的花钱跑任务：第一次点只是把同一个槽位变成确认，第二次才发。
  fireEvent.click(button("自动推进"));
  expect(vi.mocked(send).mock.calls.filter(([message])=>message.type==="task-edit")).toHaveLength(0);
  fireEvent.click(button("确认开始"));
  expect(send).toHaveBeenCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"start"}}}));
  const message=vi.mocked(send).mock.calls[0]?.[0];
  if(message?.type!=="task-edit")throw new Error("missing start command");
  act(()=>useChatStore.setState({taskResult:{requestId:message.requestId}}));
  view.rerender(<TaskPanel {...props} board={{...board,project:[{...row,result:"检查通过",next:"写文档"}],run:{state:"running",list:"project",reason:"自动推进中"}}}/>);
  fireEvent.click(button("展开 T04"));
  expect(screen.getByText("检查通过")).toBeTruthy();
  expect(screen.getByText("写文档")).toBeTruthy();
  fireEvent.click(button("暂停自动推进"));
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"pause"}}}));
});

test("任务模式跟着第一次执行一起打开，第一下只是确认",()=>{
  render(<TaskPanel {...props} board={{...board,mode:"off"}}/>);
  fireEvent.click(button("自动推进"));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(button("确认开始"));
  expect(send).toHaveBeenCalledWith({type:"task-mode",sessionFile,enabled:true});
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"start"}}}));
});

test("one tree counts roots only and keeps import and audit out of the everyday view",()=>{
  render(<TaskPanel {...props} board={{...board,project:[...board.project,{...row,id:"P01",parent:"T04",text:"子任务"}],review:[{id:"T04",reason:"历史差异"}]}}/>);
  expect(screen.queryByText(/导入项目清单|迁移待复核/)).toBeNull();
  fireEvent.click(button("展开 T04"));
  expect(screen.getAllByText("子任务").length).toBeGreaterThan(0);
  openMenu("T04");
  fireEvent.click(statusItem("完成"));
  expect(send).toHaveBeenCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"status",id:"T04",status:"done"}}}));
  const message=vi.mocked(send).mock.calls[0]?.[0];
  if(message?.type!=="task-edit")throw new Error("missing edit");
  act(()=>useChatStore.setState({taskResult:{requestId:message.requestId}}));
  fireEvent.click(button("更多"));fireEvent.click(menuItem("清单管理"));
  expect(button("导入项目清单")).toBeTruthy();
  fireEvent.click(button("导出 Markdown"));
  expect(vi.mocked(send)).toHaveBeenCalledWith(expect.objectContaining({type:"task-export",sessionFile}));
  expect(screen.getByText(/迁移待复核/)).toBeTruthy();
});

const historyBook={id:"B12345",version:1,status:"approved" as const,tasks:["U111111"],
  draft:{requirement:"T04",title:"批量问答",purpose:"减少来回追问",outcome:"一次答完",current:"已支持 2–8 题",
    scope:["统一提交"],outOfScope:["多 Agent"],risks:["草稿丢失"],permissions:["无"],
    acceptance:[{id:"A1",text:"草稿可恢复",check:"刷新后仍可继续"}],
    breakdown:[{text:"存草稿",acceptance:["A1"]}]},
  progress:{A1:{state:"met" as const,tasks:[{...row,id:"U111111",status:"done" as const,text:"存草稿",result:"已核对",proof:"uploads/B99151-inbox.png"}]}}};

test("an old task book is reference only: no approval, details under 清单管理",()=>{
  render(<TaskPanel {...props} board={{...board,book:historyBook}}/>);
  // 历史任务书不再占用需求列表首屏，也不再提供任何批准入口。
  expect(screen.queryByText(/任务书 B12345/)).toBeNull();
  expect(screen.queryByText("批准并执行")).toBeNull();
  fireEvent.click(button("更多"));fireEvent.click(menuItem("清单管理"));
  fireEvent.click(screen.getByText(/历史任务书 · B12345 v1/));
  fireEvent.click(screen.getByText(/任务书 B12345 · v1/).closest("button")!);
  expect(screen.getByText(/如何核对：刷新后仍可继续/)).toBeTruthy();
  expect(screen.getByText(/已批准任务 U111111/)).toBeTruthy();
  expect(screen.queryByRole("combobox",{name:/执行模型/})).toBeNull();
  expect(screen.queryByText("仅批准计划")).toBeNull();
  const link=screen.getByRole("link",{name:/证据 · B99151-inbox.png/});
  expect(link.getAttribute("href")).toBe("uploads/B99151-inbox.png");
  expect(vi.mocked(send).mock.calls.filter(([m])=>m.type==="task-edit")).toHaveLength(0);
});

test("a later version shows what changed against the previous one",()=>{
  const book={...historyBook,version:2,baseVersion:1,
    changes:[{field:"scope",kind:"added" as const,now:"新范围"},{field:"risks",kind:"removed" as const,was:"旧风险"}]};
  render(<TaskPanel {...props} board={{...board,book}}/>);
  fireEvent.click(button("更多"));fireEvent.click(menuItem("清单管理"));
  fireEvent.click(screen.getByText(/历史任务书 · B12345 v2/));
  fireEvent.click(screen.getByText(/任务书 B12345 · v2/).closest("button")!);
  expect(screen.getByText(/与 v1 相比 · 2 处变化/)).toBeTruthy();
  const diff=document.querySelector(".book-diff")!;
  expect(diff.textContent).toContain("新范围");
  expect(diff.textContent).toContain("旧风险");
  expect(diff.querySelector("li[data-kind=added]")).toBeTruthy();
  expect(diff.querySelector("li[data-kind=removed]")).toBeTruthy();
});

test("wire board is validated and scoped to the current session",()=>{
  useChatStore.setState({session:{sessionFile,open:true,streaming:false,compacting:false,sessionTitle:"demo",model:null,permissionMode:"ask",contextUsage:null,drift:false}});
  const frame={type:"task-state",sessionFile,board};
  receive(messageSchema.parse({...frame,sessionFile:"/other"}));
  expect(useChatStore.getState().board).toBeUndefined();
  receive(messageSchema.parse(frame));
  expect(useChatStore.getState().board).toEqual(board);
  expect(messageSchema.safeParse({...frame,board:{...board,steps:[{...row,status:"unknown"}]}}).success).toBe(false);
});

// 归档是标记而不是删除：主列表过滤掉，行本身还在（已归档页要能还原）。
test("归档的任务不再出现在主列表，但记录仍在",()=>{
  const board=boardSchema.parse({revision:"r",steps:[],project:[
    {id:"T01",group:"测试",text:"在办",status:"active"},
    {id:"T02",group:"测试",text:"旧任务A",status:"done",archived:true,archiveResult:"done",outcome:"归档时的预期效果"},
    {id:"T03",group:"测试",text:"旧任务B",status:"active",archived:true,archiveResult:"partial",acceptance:["部分达成的标准"],checks:[{passed:false,result:"差一点",proof:"uploads/a.png"}]},
  ]});
  render(<TaskPanel board={board} sessionFile="demo" close={()=>{}}/>);
  expect(document.body.textContent).not.toContain("旧任务A");
  expect(document.body.textContent).toContain("在办");

  // 已归档页单独列出来，并按归档时的结果区分完成与部分完成。
  fireEvent.click(button("更多"));fireEvent.click(menuItem("已归档"));
  expect(screen.getByText("旧任务A")).toBeTruthy();
  // 「已完成」也是 tab 名，所以只查归档行自己的结果标签。
  expect(document.querySelector(".task-arch-tag")?.textContent).toBe("已完成");
  // 两条都能打开详情：归档时的预期结果与验收仍可读。
  expect(screen.getByText("旧任务B")).toBeTruthy();
  const rows=[...document.querySelectorAll(".task-arch details")];
  expect(rows.length).toBe(2);
  expect(rows[1]?.textContent).toContain("部分完成");
  expect(rows[1]?.textContent).toContain("部分达成的标准");
  expect(rows[0]?.textContent).toContain("归档时的预期效果");
  // 还原走用户通道：发的是 task-edit 帧，不是模型工具。
  fireEvent.click(screen.getAllByText("还原")[0]!);
  const last=vi.mocked(send).mock.calls.at(-1)?.[0];
  expect(JSON.stringify(last)).toContain('"unarchive"');
});

// 分组名是「R · 恢复整个工作现场」这种格式：芯片上显示「·」后的名字，不再是看不懂的编号。
test("依赖在带搜索的选择浮层里挑，不再把整张表的 checkbox 倒进展开区",()=>{
  const withDeps={...board,project:[row,{...row,id:"T05",status:"done" as const,text:"恢复"},{...row,id:"T06",text:"写文档"}]};
  render(<TaskPanel {...props} board={withDeps}/>);
  fireEvent.click(button("展开 T04"));
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  openMenu("T04");
  fireEvent.click(menuItem("依赖…"));
  const picker=screen.getByRole("dialog",{name:"选择依赖"});
  // 候选只列别的任务，输入关键字直接收窄
  expect(picker.querySelectorAll(".choice-row")).toHaveLength(2);
  fireEvent.change(within(picker).getByLabelText("搜索依赖"),{target:{value:"恢复"}});
  const rows=picker.querySelectorAll<HTMLButtonElement>(".choice-row");
  expect(rows).toHaveLength(1);
  expect(rows[0]!.textContent).toContain("恢复");
  fireEvent.click(rows[0]!);
  fireEvent.click(within(picker).getByRole("button",{name:"保存依赖"}));
  expect(send).toHaveBeenCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"dependencies",id:"T04",depends:["T05"]}}}));
});

test("group chips show the readable name instead of the bare prefix",()=>{
  render(<TaskPanel {...props} board={{...board,project:[{...row,group:"R · 恢复整个工作现场"}]}}/>);
  expect(screen.queryByRole("button",{name:"R"})).toBeNull();
  expect(screen.getByRole("button",{name:"恢复整个工作现场"})).toBeTruthy();
});

// 收起的需求行不挂详情：一屏上百行、每行详情常驻就是 20 万字符。
test("collapsed rows do not render their detail",()=>{
  const withDetail={...board,project:board.project.map(item=>item.id==="T04"?{...item,acceptance:["结果可见"]}:item)};
  render(<TaskPanel {...props} board={withDetail}/>);
  expect(screen.queryByText("结果可见")).toBeNull();
  fireEvent.click(button("展开 T04"));
  expect(screen.getByText("结果可见")).toBeTruthy();
});

test("任务行元信息与标题分行，展开按语义分区，变更记录默认折叠",()=>{
  const detail=boardSchema.parse({revision:"r",steps:[],history:[{id:"T04",list:"project",at:"2026-01-01T00:00:00Z",summary:"改过标题"}],
    project:[
      {id:"T04",group:"T · 任务",text:"一个很长需要换行的标题",status:"active",outcome:"预期效果",acceptance:["验收一"],checks:[{passed:true,result:"通过",proof:"uploads/a.png"}]},
      {id:"T05",group:"T · 任务",parent:"T04",text:"子步骤",status:"done"},
    ]});
  render(<TaskPanel board={detail} sessionFile={sessionFile} close={vi.fn()}/>);
  const row=document.querySelector("article.expand-card")!;
  expect(row.querySelector(".expand-card-meta")!.textContent).toContain("T04");
  expect(row.querySelector(".expand-card-meta")!.textContent).not.toContain("一个很长");
  expect(row.querySelector(".expand-card-toggle")!.textContent).toContain("一个很长");
  fireEvent.click(button("展开 T04"));
  expect(row.querySelector(".section-changes-toggle")!.getAttribute("aria-expanded")).toBe("false");
  expect(row.querySelector(".section-overview")!.textContent).toContain("预期效果");
  expect(row.querySelector(".section-steps")!.textContent).toContain("子步骤");
  expect(row.querySelector(".section-acceptance")!.textContent).toContain("验收一");
  expect(row.querySelector(".section-acceptance")!.textContent).toContain("通过");
  const changeWrap=row.querySelector(".section-changes .collapse-wrap")!;
  expect(changeWrap.getAttribute("aria-hidden")).toBe("true");
  fireEvent.click(row.querySelector(".section-changes-toggle")!);
  expect(changeWrap.getAttribute("aria-hidden")).toBe("false");
});

test("行内 ⋮ 菜单由底座 Popover 承载：点外面或 Esc 只收菜单，点触发不重开",()=>{
  vi.useFakeTimers();
  try {
    render(<TaskPanel {...props}/>);
    openMenu("T04");
    const pop=document.querySelector(".menu-pop.task-row-menu")!;
    expect(pop.getAttribute("role")).toBe("menu");
    expect(button("更多操作 T04").getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerDown(document.body);
    expect(pop.classList.contains("closing")).toBe(true);
    expect(document.querySelector(".task-panel")).toBeTruthy();
    act(()=>{vi.advanceTimersByTime(220);});
    expect(document.querySelector(".menu-pop.task-row-menu")).toBeNull();

    openMenu("T04");
    fireEvent.keyDown(document.body,{key:"Escape"});
    expect(document.querySelector(".menu-pop.task-row-menu")?.classList.contains("closing")).toBe(true);
    expect(document.querySelector(".task-panel")).toBeTruthy();
    act(()=>{vi.advanceTimersByTime(220);});
    expect(document.querySelector(".menu-pop.task-row-menu")).toBeNull();

    openMenu("T04");
    const trigger=button("更多操作 T04");
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".menu-pop.task-row-menu")?.classList.contains("closing")).toBe(true);
    act(()=>{vi.advanceTimersByTime(220);});
    expect(document.querySelector(".menu-pop.task-row-menu")).toBeNull();
    expect(screen.getByRole("button",{name:"更多操作 T04"}).getAttribute("aria-expanded")).toBe("false");
  } finally { vi.useRealTimers(); }
});

test("状态胶囊点按切换仍发状态变更，标题栏更多菜单也走 Popover",()=>{
  vi.useFakeTimers();
  try {
    render(<TaskPanel {...props}/>);
    fireEvent.click(screen.getByRole("button",{name:/T04 状态/}));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({edit:{list:"project",change:{kind:"status",id:"T04",status:"done"}}}));
    fireEvent.click(button("更多"));
    expect(document.querySelector(".menu-pop.task-menu")?.getAttribute("role")).toBe("menu");
    fireEvent.keyDown(document.body,{key:"Escape"});
    expect(document.querySelector(".menu-pop.task-menu")?.classList.contains("closing")).toBe(true);
    expect(document.querySelector(".task-panel")).toBeTruthy();
    act(()=>{vi.advanceTimersByTime(220);});
    expect(document.querySelector(".menu-pop.task-menu")).toBeNull();
  } finally { vi.useRealTimers(); }
});
