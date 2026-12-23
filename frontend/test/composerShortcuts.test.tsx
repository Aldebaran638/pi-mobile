// 输入框快捷键：开头 ! 切指令模式、生成中 Ctrl+Enter 排队 / Ctrl+Shift+Enter 插入、
// Shift+Tab 轮权限、Alt+P 切计划模式。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,test,vi} from "vitest";

const sent:unknown[]=[];
vi.mock("../src/store/runtime",()=>({
  send:(message:unknown)=>{sent.push(message);return true;},
  submitPrompt:(_file:string,queue?:"steer"|"followUp")=>{sent.push({type:"prompt",queue});},
  refreshSession:()=>{sent.push({type:"refresh"});},
  api:{fileUrl:()=>""},
}));

const {Composer}=await import("../src/components/composer/Composer");
const {setDraft,useAuthStore,useChatStore,useComposerStore}=await import("../src/store/stores");

const file="/tmp/session.jsonl";
const draft=()=>useComposerStore.getState().drafts[file]!;
const session=(busy:boolean,permissionMode:"strict"|"ask"|"allow"="ask")=>({
  open:true,sessionTitle:"t",streaming:busy,compacting:false,model:null,permissionMode,contextUsage:null,drift:false,
});
function setup(busy=false,text=""){
  setDraft(file,{text,files:[],bang:0});
  useChatStore.setState({session:session(busy),chat:{items:[],queue:{steering:[],followUp:[]},streaming:false,serial:0}});
  const {container}=render(<Composer sessionFile={file}/>);
  return container.querySelector<HTMLTextAreaElement>("#chat-input")!;
}
const press=(el:Element,key:string,options:Record<string,unknown>={})=>fireEvent.keyDown(el,{key,...options});

beforeEach(()=>{sent.length=0;useAuthStore.setState({connection:"online"});useChatStore.setState({bashRunning:false,plan:false});});
afterEach(cleanup);

describe("指令模式", () => {
  test("光标在最前面时按 ! 依次切到 1、2、0，且不插入字符", () => {
    const input=setup();
    input.focus();input.setSelectionRange(0,0);
    press(input,"!");
    expect(draft().bang).toBe(1);
    press(input,"!");
    expect(draft().bang).toBe(2);
    press(input,"!");
    expect(draft().bang).toBe(0);
    expect(draft().text).toBe("");
  });

  test("光标不在最前面时 ! 是普通字符", () => {
    const input=setup(false,"hi");
    input.focus();input.setSelectionRange(2,2);
    press(input,"!");
    expect(draft().bang).toBe(0);
  });
});

describe("生成中发送", () => {
  test("Ctrl+Enter 排进队列", () => {
    const input=setup(true,"再来一条");
    press(input,"Enter",{ctrlKey:true});
    expect(sent).toEqual([{type:"prompt",queue:"followUp"}]);
  });

  test("Ctrl+Shift+Enter 插入当前回合", () => {
    const input=setup(true,"插一条");
    press(input,"Enter",{ctrlKey:true,shiftKey:true});
    expect(sent).toEqual([{type:"prompt",queue:"steer"}]);
  });

  test("空闲时 Ctrl+Enter 是普通发送", () => {
    const input=setup(false,"你好");
    press(input,"Enter",{ctrlKey:true});
    expect(sent).toEqual([{type:"prompt",queue:undefined}]);
  });

  test("生成中内容为空时不发", () => {
    const input=setup(true,"");
    press(input,"Enter",{ctrlKey:true});
    expect(sent).toEqual([]);
  });
});

describe("点弹层外面收起", () => {
  test("点输入框也收起弹层（不只在聊天空白处才收）", async () => {
    const input=setup();
    fireEvent.click(document.querySelector("#btn-model")!);
    expect(document.querySelector("#model-pop")).not.toBeNull();
    fireEvent.pointerDown(input);
    expect(document.querySelector("#model-pop")?.classList.contains("closing")).toBe(true);
    await waitFor(()=>expect(document.querySelector("#model-pop")).toBeNull());
  });

  test("点弹层内部不收起", () => {
    setup();
    fireEvent.click(document.querySelector("#btn-model")!);
    const pop=document.querySelector("#model-pop")!;
    fireEvent.pointerDown(pop);
    expect(pop.classList.contains("closing")).toBe(false);
  });
});

describe("Esc 暂停", () => {
  test("生成中按 Esc 发 abort", () => {
    setup(true);
    press(document.body,"Escape");
    expect(sent).toEqual([{type:"abort"}]);
  });

  test("bash 指令运行中按 Esc 发 bash_abort", () => {
    setup();
    useChatStore.setState({bashRunning:true});
    press(document.body,"Escape");
    expect(sent).toEqual([{type:"bash_abort"}]);
  });

  test("空闲时按 Esc 不发指令", () => {
    setup(false);
    press(document.body,"Escape");
    expect(sent).toEqual([]);
  });

  test("有弹层时 Esc 只关弹层，不打断回合", async () => {
    const input=setup(true);
    fireEvent.click(document.querySelector("#btn-perm")!);
    expect(document.querySelector("#perm-pop")).not.toBeNull();
    press(input,"Escape");
    // 关闭先播退场动画（.closing），--dur-exit 之后才卸载
    expect(document.querySelector("#perm-pop")?.classList.contains("closing")).toBe(true);
    await waitFor(()=>expect(document.querySelector("#perm-pop")).toBeNull());
    expect(sent).toEqual([]);
  });

  test("在别的输入框里按 Esc 不打断回合", () => {
    setup(true);
    const other=document.createElement("input");
    document.body.append(other);
    press(other,"Escape");
    expect(sent).toEqual([]);
    other.remove();
  });
});

describe("全局快捷键", () => {
  test("Shift+Tab 在三种权限模式间轮换", () => {
    useChatStore.setState(s=>({session:{...s.session!,permissionMode:"ask"}}));
    setup();
    press(document.body,"Tab",{shiftKey:true});
    expect(sent).toEqual([{type:"permission-mode",mode:"allow"}]);
    useChatStore.setState(s=>({session:{...s.session!,permissionMode:"allow"}}));
    press(document.body,"Tab",{shiftKey:true});
    expect(sent.at(-1)).toEqual({type:"permission-mode",mode:"strict"});
  });

  test("Alt+P 切计划模式", () => {
    setup();
    press(document.body,"p",{altKey:true});
    expect(sent).toEqual([{type:"plan-mode"}]);
  });

  test("Alt+R 从会话文件刷新状态", () => {
    setup();
    press(document.body,"r",{altKey:true});
    expect(sent).toEqual([{type:"refresh"}]);
  });
});

describe("高级操作行动效", () => {
  test("生成中出现时挂 in，结束后挂 out 并在一段动画后卸载", async () => {
    const input=setup(true);
    expect(document.querySelector(".composer-adv")?.classList.contains("in")).toBe(true);
    useChatStore.setState(s=>({session:{...s.session!,streaming:false,compacting:false},bashRunning:false,chat:{...s.chat,streaming:false}}));
    await waitFor(()=>expect(document.querySelector(".composer-adv")?.classList.contains("out")).toBe(true));
    await waitFor(()=>expect(document.querySelector(".composer-adv")).toBeNull());
    expect(input).toBeTruthy();
  });
});


test("底栏权限与思考强度始终纯图标，模型名照常显示", () => {
  useChatStore.setState({session:{...session(false),model:{provider:"local",id:"m1",name:"Model-X"}}});
  const {container}=render(<Composer sessionFile={file}/>);
  expect(container.querySelector("#btn-perm")?.textContent?.trim()).toBe("");
  expect(container.querySelector("#btn-think")?.textContent?.trim()).toBe("");
  expect(container.querySelector("#btn-model")?.textContent).toContain("Model-X");
});
