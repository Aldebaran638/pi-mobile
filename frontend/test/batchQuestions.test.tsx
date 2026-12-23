import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,test,vi} from "vitest";
import {BatchQuestions} from "../src/components/inbox/BatchQuestions";
import type {Dialog} from "../src/domain/protocol";
import {send} from "../src/store/runtime";

vi.mock("../src/store/runtime",()=>({send:vi.fn(()=>true)}));

const sessionFile="/job/session.jsonl";
const dialog:Extract<Dialog,{type:"ui-batch"}>={type:"ui-batch",id:"dlg-7",sessionFile,questions:[
  {questionId:"q1",question:"(1/2) Scope?",multiSelect:false,options:[{label:"Narrow"},{label:"Broad"}]},
  {questionId:"q2",question:"(2/2) Notes?",multiSelect:false},
]};
afterEach(()=>{cleanup();sessionStorage.clear();vi.restoreAllMocks();vi.clearAllMocks();});

test("a batch is answered together, with navigation and per-question draft kept",()=>{
  render(<BatchQuestions dialog={dialog} sessionFile={sessionFile}/>);
  const submit=()=>screen.getByRole<HTMLButtonElement>("button",{name:"提交全部"});
  expect(submit().disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Narrow"}));
  // 前后翻页在顶部题号栏左右两侧（纯图标锚点，aria-label 可读）；底栏只剩统一的三个文字按钮。
  const prev=screen.getByRole("button",{name:"上一题"});
  expect(prev.classList.contains("icon-btn")).toBe(true);
  expect(prev.closest(".batch-top")).toBeTruthy();
  expect(screen.getByRole("button",{name:"下一题"}).closest(".batch-top")).toBeTruthy();
  const actions=document.querySelector(".dialog-card > form .page-actions")!;
  expect([...actions.querySelectorAll("button")].map(button=>button.textContent?.trim())).toEqual(["跳过这题","全部跳过","提交全部"]);
  expect(actions.querySelector(".icon-btn")).toBeNull();
  const answer = screen.getByLabelText("补充回答") as HTMLTextAreaElement;
  expect(answer.tagName).toBe("TEXTAREA");
  expect(answer.classList.contains("text-area")).toBe(true);
  expect(answer.classList.contains("batch-answer")).toBe(true);
  expect(answer.placeholder).toBe("或输入补充说明…");
  fireEvent.click(screen.getByRole("button",{name:"下一题"}));
  expect(screen.getByText("(2/2) Notes?")).toBeTruthy();
  expect(submit().disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("补充回答"),{target:{value:"note"}});
  expect(submit().disabled).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"上一题"}));
  expect(screen.getByText("(1/2) Scope?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"下一题"}));
  fireEvent.click(submit());
  expect(send).toHaveBeenCalledWith({type:"ui-batch-answer",id:"dlg-7",sessionFile,answers:[
    {status:"answered",answer:"Narrow",options:[1]},
    {status:"answered",answer:"note",customAnswer:"note"},
  ]});
});

test("closing a deferable batch saves the drafts instead of cancelling it",()=>{
  render(<BatchQuestions dialog={{...dialog,canDefer:true}} sessionFile={sessionFile}/>);
  fireEvent.click(screen.getByRole("button",{name:"暂存并关闭"}));
  expect(send).toHaveBeenCalledWith({type:"ui-batch-answer",id:"dlg-7",sessionFile,answers:[
    {status:"deferred",draft:{selectedOptions:[],customAnswer:"",text:""}},
    {status:"deferred",draft:{selectedOptions:[],customAnswer:"",text:""}},
  ]});
});

test("skipping one question clears it, and skipping all submits once with no cancel button",()=>{
  render(<BatchQuestions dialog={{...dialog,canDefer:true}} sessionFile={sessionFile}/>);
  expect(screen.queryByRole("button",{name:/取消整批/})).toBeNull();
  fireEvent.change(screen.getByLabelText("补充回答"),{target:{value:"先填一点"}});
  fireEvent.click(screen.getByRole("button",{name:"跳过这题"}));
  expect(screen.getByText("(2/2) Notes?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"全部跳过"}));
  expect(send).toHaveBeenLastCalledWith({type:"ui-batch-answer",id:"dlg-7",sessionFile,answers:[
    {status:"skipped"},{status:"skipped"},
  ]});
});

test("skipping all keeps answers already filled and marks the rest skipped in one submit",()=>{
  render(<BatchQuestions dialog={dialog} sessionFile={sessionFile}/>);
  fireEvent.click(screen.getByRole("button",{name:"Narrow"}));
  fireEvent.click(screen.getByRole("button",{name:"全部跳过"}));
  expect(send).toHaveBeenLastCalledWith({type:"ui-batch-answer",id:"dlg-7",sessionFile,answers:[
    {status:"answered",answer:"Narrow",options:[1]},
    {status:"skipped"},
  ]});
});

test("drafts and the current question survive a reload, keyed by the stable batch id",()=>{
  const keyed={...dialog,batchId:"qa-abc123"};
  const first=render(<BatchQuestions dialog={keyed} sessionFile={sessionFile}/>);
  fireEvent.click(screen.getByRole("button",{name:"Broad"}));
  fireEvent.click(screen.getByRole("button",{name:"下一题"}));
  fireEvent.change(screen.getByLabelText("补充回答"),{target:{value:"第二题草稿"}});
  first.unmount();
  render(<BatchQuestions dialog={keyed} sessionFile={sessionFile}/>);
  expect(screen.getByText("(2/2) Notes?")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("第二题草稿");
  fireEvent.click(screen.getByRole("button",{name:"上一题"}));
  expect(screen.getByRole("button",{name:"Broad"}).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button",{name:"提交全部"}));
  expect(send).toHaveBeenCalledWith(expect.objectContaining({id:"dlg-7",answers:[
    {status:"answered",answer:"Broad",options:[2]},
    {status:"answered",answer:"第二题草稿",customAnswer:"第二题草稿"},
  ]}));
  cleanup();
  render(<BatchQuestions dialog={{...keyed,id:"dlg-new"}} sessionFile={sessionFile}/>);
  expect(screen.getByRole("button",{name:"Broad"}).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button",{name:"下一题"}));
  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("第二题草稿");
  expect(send).toHaveBeenCalledTimes(1);
  cleanup();
  render(<BatchQuestions dialog={keyed} sessionFile="/other"/>);
  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
});

test("storage failure keeps the live draft and warns before refresh",()=>{
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new Error("quota");});
  render(<BatchQuestions dialog={dialog} sessionFile={sessionFile}/>);
  fireEvent.change(screen.getByLabelText("补充回答"),{target:{value:"保留"}});
  expect(screen.getByRole("alert").textContent).toContain("暂存失败");
  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("保留");
});


test("单选确定项可反选，清空后仅填自定义也可提交",()=>{
  const one={...dialog,questions:[dialog.questions[0]!]};
  render(<BatchQuestions dialog={one} sessionFile={sessionFile}/>);
  const narrow=screen.getByRole("button",{name:"Narrow"});
  fireEvent.click(narrow);
  expect(narrow.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(narrow);
  expect(narrow.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole<HTMLButtonElement>("button",{name:"提交全部"}).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("补充回答"),{target:{value:"只写自定义"}});
  expect(screen.getByRole<HTMLButtonElement>("button",{name:"提交全部"}).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"提交全部"}));
  expect(send).toHaveBeenCalledWith({type:"ui-batch-answer",id:"dlg-7",sessionFile,answers:[
    {status:"answered",answer:"只写自定义",customAnswer:"只写自定义"},
  ]});
});

test("单选确定项与自定义回答同时保留并一起提交",()=>{
  const one={...dialog,questions:[dialog.questions[0]!]};
  render(<BatchQuestions dialog={one} sessionFile={sessionFile}/>);
  fireEvent.click(screen.getByRole("button",{name:"Broad"}));
  fireEvent.change(screen.getByLabelText("补充回答"),{target:{value:"补充说明"}});
  fireEvent.click(screen.getByRole("button",{name:"提交全部"}));
  expect(send).toHaveBeenCalledWith({type:"ui-batch-answer",id:"dlg-7",sessionFile,answers:[
    {status:"answered",answer:"Broad\n补充说明",options:[2],customAnswer:"补充说明"},
  ]});
});
