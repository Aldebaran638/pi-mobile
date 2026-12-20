// 输入框 @ 面板：只列 Skill，可过滤，点选后插入 skill 命令；没有 Skill 时说明而不是空白。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

const state=vi.hoisted(()=>({
  skills:[
    {name:"code-review",description:"审查改动",filePath:"/s/code-review/SKILL.md",scope:"user",source:"local",hidden:false,attachments:[]},
    {name:"release",description:"发版流程",filePath:"/s/release/SKILL.md",scope:"user",source:"local",hidden:false,attachments:[]},
  ],
}));

vi.mock("../src/store/runtime",()=>({
  send:()=>true,
  submitPrompt:()=>{},
  refreshSession:()=>{},
  api:{fileUrl:()=>"",sessionTools:async()=>({skills:{skills:state.skills,diagnostics:[],disabled:[],metadataOnly:true}})},
}));

const {Composer}=await import("../src/components/composer/Composer");
const {setDraft,useAuthStore,useChatStore,useComposerStore}=await import("../src/store/stores");

const file="/tmp/s.jsonl";
const draft=()=>useComposerStore.getState().drafts[file]!;
function setup(text=""){
  setDraft(file,{text,files:[],bang:0});
  useChatStore.setState({
    session:{open:true,sessionTitle:"t",streaming:false,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false},
    chat:{items:[],queue:{steering:[],followUp:[]},streaming:false,serial:0},
  });
  render(<Composer sessionFile={file}/>);
  return screen.getByLabelText("消息输入") as HTMLTextAreaElement;
}
/** Typing needs a real caret; a change event alone leaves selectionStart at 0 in jsdom. */
function type(input:HTMLTextAreaElement,value:string){
  input.setSelectionRange(value.length,value.length);
  fireEvent.change(input,{target:{value,selectionStart:value.length,selectionEnd:value.length}});
}

beforeEach(()=>{useAuthStore.setState({connection:"online"});useChatStore.setState({bashRunning:false,plan:false});state.skills.length=0;state.skills.push(
  {name:"code-review",description:"审查改动",filePath:"/s/code-review/SKILL.md",scope:"user",source:"local",hidden:false,attachments:[]},
  {name:"release",description:"发版流程",filePath:"/s/release/SKILL.md",scope:"user",source:"local",hidden:false,attachments:[]},
);});
afterEach(cleanup);

describe("@ 引用 Skill",()=>{
  test("打 @ 列出名称与说明",async()=>{
    const input=setup();
    type(input,"@");
    expect(await screen.findByText("code-review")).toBeTruthy();
    expect(screen.getByText("审查改动")).toBeTruthy();
    expect(screen.getByText("release")).toBeTruthy();
  });

  test("继续输入按名字过滤，不匹配的不显示",async()=>{
    const input=setup();
    type(input,"@rel");
    expect(await screen.findByText("release")).toBeTruthy();
    expect(screen.queryByText("code-review")).toBeNull();
  });

  test("点选后输入框出现 skill 命令，用户不用手打",async()=>{
    const input=setup();
    type(input,"@rel");
    fireEvent.mouseDown(await screen.findByText("release"));
    expect(draft().text).toBe("/skill:release ");
  });

  test("点选一次只插一次，再打 @ 才会插入下一次",async()=>{
    const input=setup();
    type(input,"@rel");
    fireEvent.mouseDown(await screen.findByText("release"));
    await waitFor(()=>expect(draft().text).toBe("/skill:release "));
    type(input,"/skill:release @");
    fireEvent.mouseDown(await screen.findByText("code-review"));
    await waitFor(()=>expect(draft().text).toBe("/skill:release /skill:code-review "));
  });

  test("词中间打 @ 不弹面板，避免邮箱和路径被当成引用",async()=>{
    const input=setup();
    type(input,"abc@def");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("一个 Skill 都没有时说明，而不是空白或报错",async()=>{
    state.skills.length=0;
    const input=setup();
    type(input,"@");
    expect(await screen.findByText("还没有 Skill")).toBeTruthy();
  });
});