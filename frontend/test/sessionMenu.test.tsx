// ⋯ 菜单：顶栏下拉面板，不遮背景、点外面或 Esc 关闭、轻量操作齐全。
import {cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({
  send:(message:unknown)=>{sent.push(message);return true;},
  navigate:(route:unknown)=>{sent.push({type:"navigate",route});},
  refreshSession:()=>{sent.push({type:"refresh"});},
  newSession:()=>{sent.push({type:"new-session"});},
  closeSession:()=>{sent.push({type:"close-session"});},
  api:{fileUrl:()=>"",themePack:async()=>({ticket:"",name:""}),themePackUrl:()=>""},
}));

const {SessionMenu}=await import("../src/components/overlays/SessionMenu");
const {useChatStore}=await import("../src/store/stores");

const base={open:true,sessionTitle:"t",streaming:false,compacting:false,model:null,permissionMode:"ask" as const,contextUsage:null,drift:false,cwd:"/tmp"};
const session=(overrides:Partial<typeof base>={})=>({...base,...overrides});

afterEach(()=>{cleanup();sent.length=0;});

describe("会话菜单", () => {
  test("是顶栏下拉面板，不用遮罩", () => {
    useChatStore.setState({session:session()});
    const {container}=render(<SessionMenu close={()=>{}}/>);
    expect(container.querySelector(".menu-pop")).not.toBeNull();
    expect(document.querySelector(".overlay")).toBeNull();
    expect(document.querySelector(".menu-panel")).toBeNull();
  });

  test("点面板外面关闭，点面板里面不关", () => {
    useChatStore.setState({session:session()});
    const close=vi.fn();
    const {container}=render(<SessionMenu close={close}/>);
    fireEvent.pointerDown(container.querySelector(".menu-pop")!);
    expect(close).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("主题操作在二级页，返回后仍可管理会话",()=>{
    useChatStore.setState({session:session()});
    const {getByText,queryByText,getByLabelText}=render(<SessionMenu close={()=>{}} tasks={()=>{}}/>);
    expect(queryByText("新建主题")).toBeNull();
    fireEvent.click(getByText("外观与主题"));
    expect(getByText("新建主题")).toBeTruthy();
    fireEvent.click(getByLabelText("返回菜单"));
    expect(getByText("任务清单")).toBeTruthy();
  });

  test("Esc 关闭", () => {
    useChatStore.setState({session:session()});
    const close=vi.fn();
    render(<SessionMenu close={close}/>);
    fireEvent.keyDown(document.body,{key:"Escape"});
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("计划模式按钮反映当前状态并发对应指令", () => {
    useChatStore.setState({session:session(),plan:false});
    const {getByText}=render(<SessionMenu close={()=>{}}/>);
    fireEvent.click(getByText("计划模式（只读）"));
    expect(sent).toContainEqual({type:"plan-mode"});
  });

  test("设置与快捷键跳到设置页", () => {
    useChatStore.setState({session:session()});
    const {getByText}=render(<SessionMenu close={()=>{}}/>);
    fireEvent.click(getByText("设置与快捷键"));
    expect(sent).toContainEqual({type:"navigate",route:{screen:"settings"}});
  });
});
