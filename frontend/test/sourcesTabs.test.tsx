// 来源总览：提示词与工具/Hook 是同一页的两个 tab，不再各自一个应用入口。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const sources:{sources:unknown[];settings:unknown[];history:unknown[];sourceHistory:unknown[]}={sources:[],settings:[],history:[],sourceHistory:[]};
const writes:unknown[]=[];
const tools={
  tools:[{name:"bash",description:"Run",active:true,builtin:true,sourcePath:"builtin:bash",source:"builtin",scope:"user",origin:"top-level"}],
  extensions:[],handlers:[],events:[],errors:[],warnings:[],
};
vi.mock("../src/store/runtime",()=>({send:()=>true,navigate:()=>{},refreshSession:()=>{},newSession:()=>{},closeSession:()=>{},
  api:{promptSources:async()=>sources,promptWrite:async(payload:unknown)=>{writes.push(payload);return {ok:true};},sessionTools:async()=>tools,toolSelection:async()=>({...tools,selection:{active:[],rejected:[],changed:false}})}}));
vi.mock("../src/store/stores",async()=>{
  const actual=await vi.importActual<typeof import("../src/store/stores")>("../src/store/stores");
  return {...actual,notify:()=>{}};
});

const {default:Sources}=await import("../src/screens/PromptSources");
const {useChatStore}=await import("../src/store/stores");

afterEach(()=>{cleanup();sources.sources=[];writes.length=0;});

describe("sources screen tabs",()=>{
  test("one screen holds both views and switches between them",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    render(<Sources/>);
    const promptsTab=await screen.findByRole("tab",{name:"提示词"});
    const toolsTab=screen.getByRole("tab",{name:"工具与 Hook"});
    expect(promptsTab.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(toolsTab);
    await waitFor(()=>expect(toolsTab.getAttribute("aria-selected")).toBe("true"));
    expect(await screen.findByText("bash")).toBeTruthy();
    expect(screen.getByRole("heading",{name:"来源总览"})).toBeTruthy();
  });

  test("the tools tab asks for a session instead of showing an empty list",async()=>{
    useChatStore.setState({session:undefined});
    render(<Sources/>);
    fireEvent.click(await screen.findByRole("tab",{name:"工具与 Hook"}));
    expect(await screen.findByText(/先打开一个会话/)).toBeTruthy();
  });

  test("editable source uses the base DocumentEditor: edit, save source and cancel resets",async()=>{
    useChatStore.setState({session:{sessionFile:"/tmp/s.jsonl",cwd:"/tmp"} as never});
    sources.sources=[{id:"agents",label:"AGENTS.md",kind:"text",scope:"project",location:"/tmp/AGENTS.md",present:true,text:"# 旧内容",editable:true,order:1,layer:"system"}];
    render(<Sources/>);
    const row=await screen.findByText("AGENTS.md");
    fireEvent.click(row.closest("button")!);
    const box=await screen.findByLabelText("编辑 AGENTS.md 源文件") as HTMLTextAreaElement;
    expect(box.classList.contains("text-area")).toBe(true);
    expect(box.value).toBe("# 旧内容");
    expect(screen.getByRole("button",{name:"预览"})).toBeTruthy();
    fireEvent.change(box,{target:{value:"# 新内容"}});
    fireEvent.click(screen.getByRole("button",{name:"保存源文件"}));
    await waitFor(()=>expect(writes.some(item=>JSON.stringify(item).includes('"action":"edit-source"')&&JSON.stringify(item).includes("# 新内容"))).toBeTruthy());
    await screen.findByLabelText("编辑 AGENTS.md 源文件");
    fireEvent.click(screen.getByRole("button",{name:"取消"}));
    expect((screen.getByLabelText("编辑 AGENTS.md 源文件") as HTMLTextAreaElement).value).toBe("# 旧内容");
  });
});
