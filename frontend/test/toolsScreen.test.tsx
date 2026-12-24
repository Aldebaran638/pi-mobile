// 工具与 Hook 页：列出真实注册的工具，启停走接口，无会话时给出提示而不是空白。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const selectionCalls:unknown[]=[];
const view={
  tools:[
    {name:"bash",description:"Run a command",active:true,builtin:true,sourcePath:"builtin:bash",source:"builtin",scope:"user",origin:"top-level"},
    {name:"designer",description:"Consult a designer",active:false,builtin:false,sourcePath:"/ext/designer.ts",source:"lab",scope:"user",origin:"package"},
  ],
  extensions:[{path:"/ext/designer.ts",source:"lab",scope:"user",events:["before_turn"],tools:["designer"],commands:[]}],
  handlers:[{id:"nudge",label:"自动催促",timing:"每轮结束且会话空闲后",source:"server/task-run.mts"}],
  events:[{at:"2026-01-01T00:00:00Z",boundary:"tool",actor:"session",effect:"observe",summary:"调用工具 bash"}],
  errors:[],
  warnings:[],
  skills:{
    skills:[
      {name:"probe",description:"探针 Skill",filePath:"/skills/probe/SKILL.md",scope:"user",source:"local",hidden:false,attachments:[{folder:"references",files:["a.md","b.md"]}]},
      {name:"off-one",description:"已停用的",filePath:"/skills/off-one/SKILL.md",scope:"project",source:"local",hidden:true,disabled:true,attachments:[]},
    ],
    diagnostics:[],
    disabled:["off-one"],
    metadataOnly:true,
  },
};
vi.mock("../src/store/runtime",()=>({
  send:()=>true,
  navigate:()=>{},
  refreshSession:()=>{},
  newSession:()=>{},
  closeSession:()=>{},
  api:{
    sessionTools:async()=>view,
    toolSelection:async(payload:unknown)=>{selectionCalls.push(payload);return {...view,selection:{active:["designer"],rejected:[],changed:true}};},
  },
}));

const {default:Tools}=await import("../src/screens/Tools");
const {useChatStore}=await import("../src/store/stores");

afterEach(()=>{cleanup();selectionCalls.length=0;});

describe("tools screen",()=>{
  test("without an open session it asks for one instead of showing an empty list",()=>{
    useChatStore.setState({session:undefined});
    const {getByText,queryByText}=render(<Tools/>);
    expect(getByText(/先打开一个会话/)).toBeTruthy();
    expect(queryByText("bash")).toBeNull();
  });

  test("lists registered tools with their origin and activation",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText,getByRole}=render(<Tools/>);
    expect(await findByText("bash")).toBeTruthy();
    expect(getByText("designer")).toBeTruthy();
    expect(getByText(/内置/)).toBeTruthy();
    expect(getByText(/扩展包/)).toBeTruthy();
    // 启停改成行内开关（原来一段文字按钮），用 switch 语义断言
    expect(getByRole("switch",{name:"bash 启用"})).toBeTruthy();
    expect(getByRole("switch",{name:"designer 启用"})).toBeTruthy();
  });

  test("an extension only shows the events it registered",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText}=render(<Tools/>);
    await findByText("bash");
    fireEvent.click(screen.getByRole("button",{name:/Hook/}));
    expect(await findByText(/before_turn/)).toBeTruthy();
    expect(await findByText("自动催促")).toBeTruthy();
  });

  test("mobile handlers are listed apart and carry their timing",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText}=render(<Tools/>);
    await findByText("bash");
    fireEvent.click(screen.getByRole("button",{name:/Hook/}));
    expect(await findByText("自动催促")).toBeTruthy();
    expect(getByText(/会话空闲后/)).toBeTruthy();
  });

  test("turning a tool off calls the selection endpoint for this session",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText}=render(<Tools/>);
    await findByText("bash");
    fireEvent.click(screen.getByRole("switch",{name:"bash 启用"}));
    await waitFor(()=>expect(selectionCalls.length).toBe(1));
    expect(selectionCalls[0]).toMatchObject({sessionFile:"/tmp/s.jsonl",disable:["bash"]});
  });

  test("turning a tool on calls the selection endpoint with an enable list",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText}=render(<Tools/>);
    await findByText("bash");
    fireEvent.click(screen.getByRole("switch",{name:"designer 启用"}));
    await waitFor(()=>expect(selectionCalls.length).toBe(1));
    expect(selectionCalls[0]).toMatchObject({enable:["designer"]});
  });

  test("skills are read-only here: no controls, only what the session declared",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText,queryByText}=render(<Tools/>);
    await findByText("probe");
    expect(getByText(/references：a\.md、b\.md/)).toBeTruthy();
    expect(queryByText("改正文")).toBeNull();
    expect(queryByText("停用")).toBeNull();
    expect(queryByText("启用")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Skill 段说明"}));
    expect(screen.getByText(/这里只说明这个会话声明了什么/)).toBeTruthy();
    // The disabled one is still listed, marked as switched off in this session.
    expect(getByText(/本会话已停用/)).toBeTruthy();
  });
});
