import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {QuestionBar,SessionInbox} from "../src/components/inbox/SessionInbox";
import {dialogSchema,messageSchema} from "../src/domain/protocol";
import {receive} from "../src/store/receive";
import {resetSessionOverlay} from "../src/store/stores";
import {PendingDialog} from "../src/components/pending/PendingDialog";
import {QueueDock} from "../src/components/composer/QueueDock";
import {bootTheme,hideTheme,restoreThemes,themeEngine} from "../src/theme/themeEngine";
import {clearDraft,readDraft,setDraft,useChatStore,useOverlayStore} from "../src/store/stores";
import {send} from "../src/store/runtime";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true),api:{}}));
afterEach(()=>{cleanup();vi.clearAllMocks();sessionStorage.clear();resetSessionOverlay();useChatStore.setState({session:undefined,board:undefined});});
test("question submits multi-select and custom draft to the originating dialog",()=>{
  useOverlayStore.setState({dialog:{type:"ui-question",sessionFile:"/a.jsonl",id:"dlg-1",questionId:"q-1",question:"Pick",multiSelect:true,canDefer:true,options:[{label:"Alpha"},{label:"Beta"}]}});
  render(<PendingDialog/>);
  fireEvent.click(screen.getByRole("button",{name:"Alpha"}));
  fireEvent.click(screen.getByRole("button",{name:"Beta"}));
  fireEvent.click(screen.getByRole("button",{name:"自定义回答"}));
  fireEvent.change(screen.getByRole("textbox",{name:"回答"}),{target:{value:"Plus"}});
  fireEvent.click(screen.getByRole("button",{name:"稍后回答"}));
  expect(send).toHaveBeenCalledWith({type:"ui-question-answer",sessionFile:"/a.jsonl",id:"dlg-1",answer:{status:"deferred",draft:{selectedOptions:[0,1],customAnswer:"Plus",text:"Plus"}}});
  expect(screen.queryByRole("dialog")).toBeNull();
});
test("session inbox only shows its own pending questions and opens the selected ID, not a prompt",()=>{
  useChatStore.setState({session:{open:true,sessionTitle:"Test",sessionFile:"/a",streaming:false,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false}});
  const frame={type:"questions-state",sessionFile:"/a",questions:[{id:"first",question:"Same",deferred:false},{id:"second",question:"Same",deferred:true}]};
  expect(messageSchema.safeParse({...frame,questions:[{id:"missing"}]}).success).toBe(false);
  receive(messageSchema.parse(frame));
  receive(messageSchema.parse({...frame,sessionFile:"/other",questions:[]}));
  const open=vi.fn(),close=vi.fn();
  render(<><QuestionBar open={open}/><SessionInbox sessionFile="/a" close={close} tasks={vi.fn()} terminal={vi.fn()}/></>);
  fireEvent.click(screen.getByRole("button",{name:/待回答 2/}));
  expect(open).toHaveBeenCalledOnce();expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:/Same\s*已暂存/}));
  expect(send).toHaveBeenCalledWith({type:"question-open",sessionFile:"/a",id:"second"});
  expect(close).toHaveBeenCalledOnce();
});
test("viewing a permission, plan, blocked task or terminal cannot send an answer",()=>{
  const tasks=vi.fn(),terminal=vi.fn(),close=vi.fn();
  useChatStore.setState({board:{revision:"1",project:[],steps:[{id:"P01",group:"steps",text:"Review",status:"blocked"}]}});
  useOverlayStore.setState({questions:[{id:"q",question:"Wait",deferred:false}],terminals:[{name:"Checks",description:"run",id:"t",state:"open",commandState:"running",cwd:"/a",startedAt:123}],dialog:{type:"ui-confirm",permission:true,id:"approve",title:"Update",message:"Confirm"}});
  const props={sessionFile:"/a",close,tasks,terminal};
  const view=render(<SessionInbox {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:/待确认权限/}));
  fireEvent.click(screen.getByRole("button",{name:/Wait/}));
  fireEvent.click(screen.getByRole("button",{name:/P01/}));
  fireEvent.click(screen.getByRole("button",{name:/Checks/}));
  expect(close).toHaveBeenCalledOnce();expect(tasks).toHaveBeenCalledOnce();expect(terminal).toHaveBeenCalledWith("t");
  view.unmount();
  useOverlayStore.setState({dialog:{type:"ui-select",id:"plan",execution:{},title:"执行计划",options:[]}});
  render(<SessionInbox {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:/待审阅计划/}));
  expect(send).not.toHaveBeenCalled();
});
test("multi-selection uses draft indices but submits option numbers; skip omits draft content",()=>{
  const dialog=dialogSchema.parse({type:"ui-question",sessionFile:"/a",id:"d",questionId:"q",question:"Pick",multiSelect:true,canDefer:true,options:[{label:"A"},{label:"B"}],draft:{selectedOptions:[1],customAnswer:"More",text:"More"}});
  useOverlayStore.setState({dialog});
  const view=render(<PendingDialog/>);
  expect(screen.getByRole("button",{name:"B"}).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button",{name:"提交"}));
  expect(send).toHaveBeenCalledWith({type:"ui-question-answer",sessionFile:"/a",id:"d",answer:{status:"answered",options:[2],answer:"B\nMore",customAnswer:"More"}});
  view.unmount();useOverlayStore.setState({dialog});render(<PendingDialog/>);
  fireEvent.click(screen.getByRole("button",{name:"跳过"}));
  expect(send).toHaveBeenLastCalledWith({type:"ui-question-answer",sessionFile:"/a",id:"d",answer:{status:"skipped"}});
});
test("reconnect restores only the exact question and clears it on server dismissal, never on send",()=>{
  const dialog=dialogSchema.parse({type:"ui-question",sessionFile:"/a",id:"live",questionId:"q",question:"Pick",multiSelect:true,canDefer:false,options:[{label:"Alpha"},{label:"Beta"}]});
  useChatStore.setState({session:{open:true,sessionTitle:"Test",sessionFile:"/a",streaming:true,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false}});
  function mount(frame=dialog){useOverlayStore.setState({dialog:frame});return render(<PendingDialog/>);}
  let view=mount();
  fireEvent.click(screen.getByRole("button",{name:"Alpha"}));
  fireEvent.click(screen.getByRole("button",{name:"自定义回答"}));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"offline"}});
  view.unmount();resetSessionOverlay();
  for(const patch of [{id:"other"},{questionId:"different"},{sessionFile:"/b"},{permission:true}]){
    view=mount({...dialog,...patch});expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button",{name:"Alpha"}).getAttribute("aria-pressed")).toBe("false");view.unmount();
  }
  view=mount();expect(screen.getByDisplayValue("offline")).toBeTruthy();expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"提交"}));view.unmount();
  receive({type:"ui-dismiss",sessionFile:"/a",id:"stale"});
  view=mount();expect(screen.getByDisplayValue("offline")).toBeTruthy();view.unmount();
  receive({type:"ui-dismiss",sessionFile:"/a",id:"live"});
  mount();expect(screen.queryByRole("textbox")).toBeNull();expect(send).toHaveBeenCalledOnce();
});
test("ui-editor uses the base TextArea and submits the edited value",()=>{
  useOverlayStore.setState({dialog:{type:"ui-editor",sessionFile:"/a",id:"ed",title:"编辑内容",prefill:"旧内容"}});
  render(<PendingDialog/>);
  const box=screen.getByLabelText("编辑内容") as HTMLTextAreaElement;
  expect(box.classList.contains("text-area")).toBe(true);
  expect(box.value).toBe("旧内容");
  fireEvent.change(box,{target:{value:"新内容"}});
  fireEvent.click(screen.getByRole("button",{name:"提交"}));
  expect(send).toHaveBeenCalledWith({type:"ui-editor-answer",sessionFile:"/a",id:"ed",value:"新内容"});
});
test("plan approval submits the selected execution profile only when confirmed",()=>{
  useChatStore.setState({models:[{provider:"local",id:"normal",name:"Normal"},{provider:"local",id:"other",name:"Other"}]});
  useOverlayStore.setState({dialog:{type:"ui-select",sessionFile:"/a",id:"review",title:"执行计划",options:["Stay","Execute","Edit"],execution:{model:"local/normal",thinkingLevel:"low"}}});
  render(<PendingDialog/>);
  // 模型与档位是自绘按钮：点开底座 ChoiceSheet 选，不依赖原生下拉。
  const model=screen.getByRole("button",{name:"执行模型"});
  const level=screen.getByRole("button",{name:"思考强度"});
  expect(model.textContent).toContain("Normal");
  expect(level.textContent).toContain("低");
  fireEvent.click(model);
  fireEvent.click(screen.getByRole("button",{name:/Other · local/}));
  fireEvent.click(screen.getByRole("button",{name:"思考强度"}));
  fireEvent.click(screen.getByRole("button",{name:"高"}));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"执行计划"}));
  expect(send).toHaveBeenCalledWith({type:"ui-select-answer",id:"review",sessionFile:"/a",value:{choice:"Execute",model:"local/other",thinkingLevel:"high"}});
  useChatStore.setState({models:[]});
});
test("queue renders only in the dock, with steering before follow-up",()=>{
  const item=(id:string,text:string)=>({id,text,files:[]});
  render(<QueueDock queue={{steering:[item("s1","steering")],followUp:[item("f1","follow")]}} sessionFile="/a.jsonl" canSend/>);
  fireEvent.click(screen.getByRole("button",{name:/排队消息 2 条/}));
  // 每条既有折叠单行、也有展开后的完整正文（默认收起，两段文本都在 DOM 里）
  expect(document.querySelectorAll("#queue-body .q-slot")).toHaveLength(2);
  expect(document.querySelectorAll("#queue-body .q-slot")[0]?.getAttribute("data-id")).toBe("s1");
});
test("draft and bang mode are isolated per session",()=>{
  setDraft("draft-a",{text:"A",bang:2});setDraft("draft-b",{text:"B"});clearDraft("draft-a");
  expect(readDraft("draft-a")).toEqual({text:"",bang:0,files:[]});expect(readDraft("draft-b").text).toBe("B");
});
test("legacy registration queue works after boot, hidden themes stay hidden until restored",()=>{
  bootTheme();
  const host=window as Window&{PI_THEME_PLUGINS_QUEUE?:unknown[]};
  const entry={id:"queued-probe",name:"Queued"};
  host.PI_THEME_PLUGINS_QUEUE?.push(entry);
  expect(themeEngine.list().some(item=>item.id===entry.id)).toBe(true);
  hideTheme(entry.id);host.PI_THEME_PLUGINS_QUEUE?.push(entry);
  expect(themeEngine.list().some(item=>item.id===entry.id)).toBe(false);
  restoreThemes();expect(themeEngine.list().some(item=>item.id===entry.id)).toBe(true);
});


test("单选问题点击只选择不立即提交，可反选，确定项与自定义同时发送",()=>{
  const single={type:"ui-question" as const,sessionFile:"/a",id:"single-1",questionId:"q-single",question:"Pick one",multiSelect:false,canDefer:false,options:[{label:"Alpha"},{label:"Beta"}]};
  useOverlayStore.setState({dialog:single});
  const view=render(<PendingDialog/>);
  const alpha=screen.getByRole("button",{name:"Alpha"});
  fireEvent.click(alpha);
  expect(alpha.getAttribute("aria-pressed")).toBe("true");
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(alpha);
  expect(alpha.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole<HTMLButtonElement>("button",{name:"提交"}).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"自定义回答"}));
  fireEvent.change(screen.getByRole("textbox",{name:"回答"}),{target:{value:"只写自定义"}});
  fireEvent.click(screen.getByRole("button",{name:"提交"}));
  expect(send).toHaveBeenCalledWith({type:"ui-question-answer",sessionFile:"/a",id:"single-1",answer:{status:"answered",answer:"只写自定义"}});
  view.unmount();vi.mocked(send).mockClear();
  useOverlayStore.setState({dialog:{...single,id:"single-2"}});
  render(<PendingDialog/>);
  fireEvent.click(screen.getByRole("button",{name:"Beta"}));
  fireEvent.click(screen.getByRole("button",{name:"自定义回答"}));
  fireEvent.change(screen.getByRole("textbox",{name:"回答"}),{target:{value:"补充"}});
  fireEvent.click(screen.getByRole("button",{name:"提交"}));
  expect(send).toHaveBeenCalledWith({type:"ui-question-answer",sessionFile:"/a",id:"single-2",answer:{status:"answered",answer:"Beta\n补充",option:2,customAnswer:"补充"}});
});
