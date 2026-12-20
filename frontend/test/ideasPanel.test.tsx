// 灵感池已完成状态：旧灵感默认未完成，点击翻转并随整组保存，同步中禁用，不影响讨论勾选。
import {act,cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({
  send:(message:unknown)=>{sent.push(message);return true;},
  navigate:()=>{},
  refreshSession:()=>{},
  newSession:()=>{},
  closeSession:()=>{},
  api:{fileUrl:()=>"",themePack:async()=>({ticket:"",name:""}),themePackUrl:()=>""},
}));

const {IdeasPanel}=await import("../src/components/overlays/IdeasPanel");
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
  if(requestId)receiveIdeas({type:"ideas-result",cwd,sessionFile:file,requestId,snapshot:data} as never,
    ((message:unknown)=>{sent.push(message);return true;}) as never);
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
    const {getAllByText}=mount();
    // 状态画在条目上：每行一个色点，「标记完成」只是动作
    expect(document.querySelectorAll(".idea-dot").length).toBe(2);
    expect(getAllByText("标记完成").length).toBe(2);
    expect(document.querySelectorAll(".task-description.is-done").length).toBe(0);
    expect(document.body.textContent).toContain("旧灵感没有状态");
  });

  test("点击翻转文字并随整组保存，其他条目保留", () => {
    const {getAllByText}=mount();
    const buttons=getAllByText("标记完成");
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
    expect(getAllByText("标记未完成").length).toBe(1);
    fireEvent.click(getAllByText("标记未完成")[0]!);
    expect(useIdeas.getState().data?.items[0]?.done).toBe(false);
  });

  test("同步中状态按钮禁用", () => {
    const {getAllByText}=mount();
    act(()=>{useIdeas.setState({request:"idea-1"});});
    const button=getAllByText("标记完成")[0]!;
    // jsdom 不把 disabled fieldset 传到内部按钮，直接核对所在分组
    expect(button.closest("fieldset")?.disabled).toBe(true);
    expect(document.body.textContent).toContain("同步中…");
    expect(useIdeas.getState().data?.items[0]?.done).toBeUndefined();
  });

  test("采纳与作废把条目移进归档区，可还原", () => {
    const {getAllByText,getByText}=mount();
    fireEvent.click(getAllByText("采纳")[0]!);
    expect(useIdeas.getState().data?.items[0]?.archived).toBe("accepted");
    settle();
    expect(getByText(/归档 · 1 条/)).toBeTruthy();
    expect(getByText(/已采纳/)).toBeTruthy();
    // The archived row no longer carries the working-list actions.
    expect(getAllByText("标记完成").length).toBe(1);
    fireEvent.click(getByText("还原"));
    expect(useIdeas.getState().data?.items[0]?.archived).toBeUndefined();
  });

  test("作废用另一种标记，与采纳分得开", () => {
    const {getAllByText,getByText,queryByText}=mount();
    fireEvent.click(getAllByText("作废")[0]!);
    expect(useIdeas.getState().data?.items[0]?.archived).toBe("discarded");
    settle();
    expect(getByText(/已作废/)).toBeTruthy();
    expect(queryByText(/已采纳/)).toBeNull();
  });

  test("勾选不因标记完成而丢失", async () => {
    const {getAllByText,queryByText}=mount();
    const checkboxes=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    fireEvent.click(checkboxes[0]!);
    // 标记完成会写一次，勾选必须还在
    fireEvent.click(getAllByText("标记完成")[0]!);
    settle();
    expect(queryByText(/交给 AI 讨论 · 1 条/)).not.toBeNull();
    const after=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    expect((after[0] as HTMLInputElement).checked).toBe(true);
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
