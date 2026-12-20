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
    expect(getAllByText("未完成").length).toBe(2);
    expect(document.body.textContent).toContain("旧灵感没有状态");
  });

  test("点击翻转文字并随整组保存，其他条目保留", () => {
    const {getAllByText}=mount();
    const buttons=getAllByText("未完成");
    fireEvent.click(buttons[0]!);
    expect(useIdeas.getState().data?.items[0]?.done).toBe(true);
    expect(useIdeas.getState().data?.items[1]).toEqual(legacy);
    expect(sent).toContainEqual(expect.objectContaining({
      type:"ideas-save",
      sessionFile:file,
      change:expect.objectContaining({items:[{...fresh,done:true},legacy]}),
    }));
    settle();
    expect(document.body.textContent).toContain("已完成");
    fireEvent.click(getAllByText("已完成")[0]!);
    expect(useIdeas.getState().data?.items[0]?.done).toBe(false);
  });

  test("同步中状态按钮禁用", () => {
    const {getAllByText}=mount();
    act(()=>{useIdeas.setState({request:"idea-1"});});
    const button=getAllByText("未完成")[0]!;
    // jsdom 不把 disabled fieldset 传到内部按钮，直接核对所在分组
    expect(button.closest("fieldset")?.disabled).toBe(true);
    expect(document.body.textContent).toContain("同步中…");
    expect(useIdeas.getState().data?.items[0]?.done).toBeUndefined();
  });

  test("勾选交给 AI 讨论不受已完成状态影响", async () => {
    const {getAllByText,getByLabelText,queryByText}=mount();
    const checkboxes=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    fireEvent.click(checkboxes[0]!);
    // 先把第一条标记为已完成，再勾选讨论
    fireEvent.click(getAllByText("未完成")[0]!);
    settle();
    const chosen=document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    fireEvent.click(chosen[0]!);
    expect(getByLabelText("灵感内容")).toBeTruthy();
    const discuss=queryByText(/交给 AI 讨论/);
    expect(discuss).not.toBeNull();
  });
});
