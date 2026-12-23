// 灵感池已完成状态：旧灵感默认未完成，点击翻转并随整组保存，同步中禁用，不影响讨论勾选。
import {act,cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
const uploads:{name:string}[]=[];
vi.mock("../src/store/runtime",()=>({
  send:(message:unknown)=>{sent.push(message);return true;},
  navigate:()=>{},
  refreshSession:()=>{},
  newSession:()=>{},
  closeSession:()=>{},
  api:{fileUrl:()=>"",themePack:async()=>({ticket:"",name:""}),themePackUrl:()=>"",
    uploadIdeaFile:async(payload:{name:string})=>{uploads.push(payload);return {name:payload.name,path:`/work/.pi/ideas/files/${payload.name}`,size:3,mime:"image/png"};}},
}));

const {delivered}=vi.hoisted(()=>({delivered:[] as string[]}));
// The real deliver needs browser persistence, which jsdom lacks; the body it would send is what matters here.
vi.mock("../src/store/delivery",()=>({
  deliver:async(_file:string,_send:unknown,_queue:unknown,body:string)=>{delivered.push(body);return true;},
  useDelivery:Object.assign(()=>undefined,{setState:()=>{}}),
}));
const {IdeasPanel}=await import("../src/components/ideas/IdeasPanel");
const {useIdeas,receiveIdeas}=await import("../src/store/ideas");
const {useAuthStore}=await import("../src/store/stores");
const {useDelivery}=await import("../src/store/delivery");

const file="/tmp/session.jsonl";
const cwd="/tmp/work";
const fresh={id:"a".repeat(32),text:"旧灵感没有状态"};
const legacy={id:"b".repeat(32),text:"另一条旧灵感"};
const data={anchor:"branch",revision:"r1",items:[fresh,legacy]};

function settle(){
  const requestId=useIdeas.getState().request;
  // Acknowledge whatever the panel currently holds, so a local save is not replaced by the seed data.
  const snapshot=useIdeas.getState().data??data;
  if(requestId)act(()=>{receiveIdeas({type:"ideas-result",cwd,sessionFile:file,requestId,snapshot} as never,
    ((message:unknown)=>{sent.push(message);return true;}) as never);});
}

function mount(){
  localStorage.setItem(`private-ideas:${cwd}`,JSON.stringify({data,dirty:false}));
  useAuthStore.setState({connection:"online",token:"t"});
  useChatStoreIdle();
  const view=render(<IdeasPanel cwd={cwd} sessionFile={file} close={()=>{}}/>);
  settle();
  return view;
}

function useChatStoreIdle(){
  useDelivery.setState({[file]:undefined});
}

afterEach(()=>{cleanup();sent.length=0;localStorage.clear();useIdeas.setState({cwd:"",sessionFile:"",dirty:false});
  useDelivery.setState({[file]:undefined});});

describe("灵感池已完成状态", () => {
  test("旧灵感默认显示未完成", () => {
    const {getAllByLabelText}=mount();
    // 状态画在条目上：每行一个色点，「标记完成」只是动作
    expect(document.querySelectorAll(".idea-dot").length).toBe(2);
    expect(getAllByLabelText("标记完成").length).toBe(2);
    expect(document.querySelectorAll(".task-description.is-done").length).toBe(0);
    expect(document.body.textContent).toContain("旧灵感没有状态");
  });

  test("点击翻转文字并随整组保存，其他条目保留", () => {
    const {getAllByLabelText}=mount();
    const buttons=getAllByLabelText("标记完成");
    fireEvent.click(buttons[0]!);
    expect(useIdeas.getState().data?.items[0]?.done).toBe(true);
    expect(useIdeas.getState().data?.items[1]).toEqual(legacy);
    expect(sent).toContainEqual(expect.objectContaining({
      type:"ideas-save",
      sessionFile:file,
      change:expect.objectContaining({items:[{...fresh,done:true},legacy]}),
    }));
    settle();
    expect(document.querySelectorAll(".task-description.is-done").length).toBe(1);
    expect(getAllByLabelText("标记未完成").length).toBe(1);
    fireEvent.click(getAllByLabelText("标记未完成")[0]!);
    expect(useIdeas.getState().data?.items[0]?.done).toBe(false);
  });

  test("同步中状态按钮禁用", () => {
    const {getAllByLabelText}=mount();
    act(()=>{useIdeas.setState({request:"idea-1"});});
    const button=getAllByLabelText("标记完成")[0]! as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(document.body.textContent).toContain("同步中…");
    expect(useIdeas.getState().data?.items[0]?.done).toBeUndefined();
  });

  test("采纳与作废把条目移进归档区，可还原", () => {
    const {getAllByLabelText,getAllByText,getByText}=mount();
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>(".task-detail")[0]!);
    fireEvent.click(getAllByText("采纳")[0]!);
    expect(useIdeas.getState().data?.items[0]?.archived).toBe("accepted");
    settle();
    expect(getByText(/归档 · 1 条/)).toBeTruthy();
    expect(getByText(/已采纳/)).toBeTruthy();
    // The archived row no longer carries the working-list actions.
    expect(getAllByLabelText("标记完成").length).toBe(1);
    fireEvent.click(getByText("还原"));
    expect(useIdeas.getState().data?.items[0]?.archived).toBeUndefined();
  });

  test("作废用另一种标记，与采纳分得开", () => {
    const {getAllByText,getByText,queryByText}=mount();
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>(".task-detail")[0]!);
    fireEvent.click(getAllByText("作废")[0]!);
    expect(useIdeas.getState().data?.items[0]?.archived).toBe("discarded");
    settle();
    expect(getByText(/已作废/)).toBeTruthy();
    expect(queryByText(/已采纳/)).toBeNull();
  });

  test("勾选不因标记完成而丢失", async () => {
    const {getAllByLabelText,queryByText}=mount();
    const checkboxes=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    fireEvent.click(checkboxes[0]!);
    // 标记完成会写一次，勾选必须还在
    fireEvent.click(getAllByLabelText("标记完成")[0]!);
    settle();
    expect(queryByText(/交给 AI 讨论 · 1 条/)).not.toBeNull();
    const after=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    expect((after[0] as HTMLInputElement).checked).toBe(true);
  });

  test("附件随灵感保存，讨论时正文带上路径", async () => {
    const {getByLabelText,getAllByText}=mount();
    const input=getByLabelText("灵感附件") as HTMLInputElement;
    fireEvent.change(input,{target:{files:[new File(["abc"],"a.png",{type:"image/png"})]}});
    await waitFor(()=>expect(uploads.length).toBe(1));
    expect(getByLabelText("灵感内容").classList.contains("text-area")).toBe(true);
    fireEvent.change(getByLabelText("灵感内容"),{target:{value:"带图的灵感"}});
    fireEvent.click(getAllByText("记下灵感")[0]!);
    const saved=useIdeas.getState().data?.items[0];
    expect(saved?.files?.[0]?.path).toContain("/.pi/ideas/files/");
    settle();
    fireEvent.click(document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[0]!);
    fireEvent.click(getAllByText(/交给 AI 讨论/)[0]!);
    await waitFor(()=>expect(delivered.length).toBe(1));
    expect(delivered[0]).toContain("附件：/work/.pi/ideas/files/a.png");
    expect(delivered[0]).toContain("带图的灵感");
  });

  test("确认删除先收起再移除，不同步消失", async () => {
    const {getAllByText,container}=mount();
    fireEvent.click(document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[0]!);
    fireEvent.click(getAllByText("删除")[0]!);
    fireEvent.click(getAllByText("确认删除")[0]!);
    // 点击的当下：行还在，只是开始收起
    expect(container.querySelectorAll(".idea-collapse.is-collapsing").length).toBe(1);
    expect(useIdeas.getState().data?.items.length).toBe(2);
    // 收起结束后才真正移除，勾选里也不再有它
    await waitFor(()=>expect(useIdeas.getState().data?.items.length).toBe(1),{timeout:1200});
    expect(container.querySelectorAll(".idea-collapse.is-collapsing").length).toBe(0);
    expect(document.querySelectorAll<HTMLInputElement>("input[type=checkbox]").length).toBe(1);
  });

  test("就地编辑只改那一行，勾选与其它行不动", () => {
    const {getAllByText,getByLabelText}=mount();
    const boxes=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    // 编辑第二条：那一行变成输入框，顶部「记下灵感」仍在
    fireEvent.click(getAllByText("编辑")[1]!);
    const inline=getByLabelText("修改灵感") as HTMLInputElement;
    expect(inline.value).toBe("另一条旧灵感");
    fireEvent.change(inline,{target:{value:"改过的文字"}});
    fireEvent.click(getAllByText("保存")[0]!);
    const state=useIdeas.getState().data;
    expect(state?.items[1]?.text).toBe("改过的文字");
    expect(state?.items[0]?.text).toBe("旧灵感没有状态");
    // 勾选还在
    expect(document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[0]?.checked).toBe(true);
  });
});

// 服务端改成按目录存之后，返回的池里没有 anchor。这条帧必须仍能通过协议校验：
// 校验失败会被整条丢弃，界面就永远停在「正在读取灵感…」，看起来像服务端没回。
test("没有 anchor 的回执能过协议校验并显示条目",async()=>{
  const {messageSchema}=await import("../src/domain/protocol");
  localStorage.clear();
  useAuthStore.setState({connection:"online",token:"t"});
  useChatStoreIdle();
  const view=render(<IdeasPanel cwd={cwd} sessionFile={file} close={()=>{}}/>);
  const requestId=useIdeas.getState().request;
  expect(requestId).toBeTruthy();
  const frame={type:"ideas-result",cwd,sessionFile:file,requestId,snapshot:{revision:"r9",items:[{id:"c".repeat(32),text:"目录级灵感"}]}};
  expect(messageSchema.safeParse(frame).success).toBe(true);
  act(()=>{receiveIdeas((messageSchema.parse(frame)) as never,((message:unknown)=>{sent.push(message);return true;}) as never);});
  // 标题行与展开正文各有一份，所以按数量断言
  await waitFor(()=>expect(view.getAllByText("目录级灵感").length).toBeGreaterThan(0));
});
