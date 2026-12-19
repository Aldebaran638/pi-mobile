// 工具与 Hook 页：列出真实注册的工具，启停走接口，无会话时给出提示而不是空白。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const selectionCalls:unknown[]=[];
const skillDisableCalls:unknown[]=[];
const skillBodyCalls:unknown[]=[];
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
    sessionSkillDisabled:async(payload:unknown)=>{skillDisableCalls.push(payload);return view;},
    sessionSkillRead:async()=>({scope:"user",name:"probe",description:"探针 Skill",body:"旧正文",file:"/skills/probe/SKILL.md"}),
    sessionSkillBody:async(payload:unknown)=>{skillBodyCalls.push(payload);return view;},
  },
}));

const {default:Tools}=await import("../src/screens/Tools");
const {useChatStore}=await import("../src/store/stores");

afterEach(()=>{cleanup();selectionCalls.length=0;skillDisableCalls.length=0;skillBodyCalls.length=0;});

describe("tools screen",()=>{
  test("without an open session it asks for one instead of showing an empty list",()=>{
    useChatStore.setState({session:undefined});
    const {getByText,queryByText}=render(<Tools/>);
    expect(getByText(/先打开一个会话/)).toBeTruthy();
    expect(queryByText("bash")).toBeNull();
  });

  test("lists registered tools with their origin and activation",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText}=render(<Tools/>);
    expect(await findByText("bash")).toBeTruthy();
    expect(getByText("designer")).toBeTruthy();
    expect(getByText(/内置/)).toBeTruthy();
    expect(getByText(/扩展包/)).toBeTruthy();
    expect(getByText("关闭")).toBeTruthy();
    expect(getByText("开启")).toBeTruthy();
  });

  test("an extension only shows the events it registered",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText}=render(<Tools/>);
    expect(await findByText(/before_turn/)).toBeTruthy();
  });

  test("mobile handlers are listed apart and carry their timing",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText}=render(<Tools/>);
    expect(await findByText("自动催促")).toBeTruthy();
    expect(getByText(/会话空闲后/)).toBeTruthy();
  });

  test("turning a tool off calls the selection endpoint for this session",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findAllByText,findByText}=render(<Tools/>);
    await findByText("bash");
    const [firstToggle]=await findAllByText("关闭");
    await waitFor(()=>fireEvent.click(firstToggle!));
    await waitFor(()=>expect(selectionCalls.length).toBe(1));
    expect(selectionCalls[0]).toMatchObject({sessionFile:"/tmp/s.jsonl",disable:["bash"]});
  });

  test("turning a tool on calls the selection endpoint with an enable list",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findAllByText,findByText}=render(<Tools/>);
    await findByText("bash");
    const [toggleOn]=await findAllByText("开启");
    fireEvent.click(toggleOn!);
    await waitFor(()=>expect(selectionCalls.length).toBe(1));
    expect(selectionCalls[0]).toMatchObject({enable:["designer"]});
  });

  test("skills list their attachments by name and which ones this session switched off",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText}=render(<Tools/>);
    await findByText("probe");
    expect(getByText(/references：a\.md、b\.md/)).toBeTruthy();
    expect(getByText(/本会话停用：off-one/)).toBeTruthy();
  });

  test("disabling a skill sends the whole list for this session",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText}=render(<Tools/>);
    await findByText("probe");
    fireEvent.click(getByText("停用"));
    await waitFor(()=>expect(skillDisableCalls.length).toBe(1));
    expect(skillDisableCalls[0]).toMatchObject({sessionFile:"/tmp/s.jsonl",disabled:["off-one","probe"]});
  });

  test("enabling a disabled skill drops it from the list",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText}=render(<Tools/>);
    await findByText("probe");
    fireEvent.click(getByText("启用"));
    await waitFor(()=>expect(skillDisableCalls.length).toBe(1));
    expect(skillDisableCalls[0]).toMatchObject({disabled:[]});
  });

  test("editing a body starts from the file and saves back",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    const {findByText,getByText,getAllByText,findByLabelText}=render(<Tools/>);
    await findByText("probe");
    fireEvent.click(getAllByText("改正文")[0]!);
    const box=await findByLabelText("Skill 正文") as HTMLTextAreaElement;
    expect(box.value).toBe("旧正文");
    fireEvent.change(box,{target:{value:"新正文"}});
    fireEvent.click(getByText("保存"));
    await waitFor(()=>expect(skillBodyCalls.length).toBe(1));
    expect(skillBodyCalls[0]).toMatchObject({sessionFile:"/tmp/s.jsonl",name:"probe",body:"新正文"});
  });
});