// 排队面板：纯图标汇总、单条展开完整正文与附件、点击图片开大图、流式滚动不误关。
import {cleanup,fireEvent,render,waitFor,within} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import type {Queue} from "../src/domain/chatModel";
import {useOverlayStore} from "../src/store/stores";

const sendMock=vi.hoisted(()=>vi.fn((message: unknown)=>{void message;return true;}));
vi.mock("../src/store/runtime",()=>({
  api:{fileUrl:(path:string)=>`/api/file?path=${encodeURIComponent(path)}`},
  send:sendMock,
}));

const {QueueDock}=await import("../src/components/composer/QueueDock");

afterEach(()=>{cleanup();sendMock.mockClear();});

const item=(id:string,text:string,files:Queue["steering"][number]["files"]=[])=>({id,text,files});
const queue=(overrides:Partial<Queue>={}):Queue=>({steering:[],followUp:[],...overrides});

describe("排队面板", () => {
  test("折叠时只有图标徽章与单行预览，没有汉字标签", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")],followUp:[item("f1","跟进那条")]})} sessionFile="/a.jsonl" canSend/>);
    const head=container.querySelector(".q-head")!;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(head.textContent).not.toContain("条排队");
    expect(head.textContent).toContain("转向这条");
    expect(head.querySelectorAll(".q-badge")).toHaveLength(2);
    expect(head.getAttribute("aria-label")).toBe("排队消息 2 条：转向 1，跟进 1");
  });

  test("点开列表按 转向 → 跟进 顺序渲染，点外面不收起，只有队列头按钮切换", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")],followUp:[item("f1","跟进那条")]})} sessionFile="/a.jsonl" canSend/>);
    const head=container.querySelector(".q-head")!;
    fireEvent.click(head);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
    const rows=[...container.querySelectorAll(".q-slot")].map(slot=>slot.getAttribute("data-id"));
    expect(rows).toEqual(["s1","f1"]);
    fireEvent.pointerDown(document.body);
    fireEvent.pointerDown(document.documentElement);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
    fireEvent.click(container.querySelector(".q-item-head")!);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
    fireEvent.click(head);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(false);
    fireEvent.click(head);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
  });

  test("单条默认折叠，点击展开完整正文与附件", () => {
    const long="第一行\n第二行比上面长很多很多很多很多很多很多很多很多很多";
    const files=[
      {name:"截图.png",isImage:true,path:"uploads/截图.png",size:2048},
      {name:"日志.log",size:1536},
    ];
    const {container}=render(<QueueDock queue={queue({steering:[item("s1",long,files)]})} sessionFile="/a.jsonl" canSend/>);
    const slot=container.querySelector(".q-slot")!;
    expect(slot.classList.contains("open")).toBe(false);
    // 折叠态是单行省略 + 附件纯图标角标
    expect(container.querySelector(".q-text")?.textContent).not.toContain("\n");
    expect(container.querySelectorAll(".q-att")).toHaveLength(2);
    fireEvent.click(container.querySelector(".q-item-head")!);
    expect(slot.classList.contains("open")).toBe(true);
    expect(container.querySelector(".q-text")?.textContent).toBe(long);
    expect(container.querySelector(".q-full")).toBeNull();
    expect(container.querySelector(".q-thumb img")?.getAttribute("src")).toBe("/api/file?path=uploads%2F%E6%88%AA%E5%9B%BE.png");
    expect(container.querySelector(".q-file")?.textContent).toContain("日志.log");
    expect(container.querySelector(".q-file")?.textContent).toContain("1.5 KB");
  });

  test("点图片缩略图打开大图预览", () => {
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","看图",[{name:"a.png",isImage:true,path:"uploads/a.png"}])]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-item-head")!);
    fireEvent.click(container.querySelector(".q-thumb")!);
    expect(useOverlayStore.getState().image?.src).toBe("/api/file?path=uploads%2Fa.png");
    useOverlayStore.setState({image:undefined});
  });

  test("流式追底滚动不会把已展开的队列关掉", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.scroll(document);
    fireEvent.scroll(window);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
  });

  test("只有队列首条带发送按钮，点了把首条交给服务端", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")],followUp:[item("f1","跟进那条")]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    const slots=[...container.querySelectorAll(".q-slot")];
    expect(slots).toHaveLength(2);
    expect(slots[0]?.querySelector(".q-send")).not.toBeNull();
    expect(slots[1]?.querySelector(".q-send")).toBeNull();
    fireEvent.click(slots[0]!.querySelector(".q-send")!);
    expect(sendMock).toHaveBeenCalledWith({type:"queue-send",sessionFile:"/a.jsonl"});
  });

  test("编辑排队消息：点击编辑展开输入框，保存发送 queue-edit", () => {
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","原始文字")]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.click(container.querySelector('[aria-label="编辑排队消息 原始文字"]')!);
    const area=container.querySelector('textarea[aria-label="编辑排队消息"]') as HTMLTextAreaElement;
    expect(area).not.toBeNull();
    expect(area.value).toBe("原始文字");
    fireEvent.change(area,{target:{value:"改过的文字"}});
    const save=[...container.querySelectorAll("button")].find(button=>button.textContent==="保存")!;
    fireEvent.click(save);
    expect(sendMock).toHaveBeenCalledWith({type:"queue-edit",sessionFile:"/a.jsonl",id:"f1",text:"改过的文字"});
  });

  test("AI 运行中仍可编辑与删除，只有立即发送被禁用", async () => {
    const {container,baseElement}=render(<QueueDock queue={queue({followUp:[item("f1","原始文字")]})} sessionFile="/a.jsonl" canSend={false}/>);
    fireEvent.click(container.querySelector(".q-head")!);
    const edit=container.querySelector('[aria-label="编辑排队消息 原始文字"]') as HTMLButtonElement;
    const remove=container.querySelector('[aria-label="删除排队消息 原始文字"]') as HTMLButtonElement;
    expect(edit.disabled).toBe(false);
    expect(remove.disabled).toBe(false);
    expect((container.querySelector(".q-send") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(edit);
    const area=container.querySelector('textarea[aria-label="编辑排队消息"]') as HTMLTextAreaElement;
    expect(area.value).toBe("原始文字");
    fireEvent.change(area,{target:{value:"运行中改文字"}});
    fireEvent.click([...container.querySelectorAll("button")].find(button=>button.textContent==="保存")!);
    expect(sendMock).toHaveBeenCalledWith({type:"queue-edit",sessionFile:"/a.jsonl",id:"f1",text:"运行中改文字"});
    fireEvent.click(remove);
    expect(await within(baseElement).findByText("删除排队消息")).not.toBeNull();
    fireEvent.click(within(baseElement).getByRole("button",{name:"删除"}));
    expect(sendMock).toHaveBeenCalledWith({type:"queue-delete",sessionFile:"/a.jsonl",id:"f1"});
  });

  test("删除排队消息需确认，确认后发送 queue-delete", async () => {
    const {container,baseElement}=render(<QueueDock queue={queue({followUp:[item("f1","要删的")]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.click(container.querySelector('[aria-label="删除排队消息 要删的"]')!);
    expect(await within(baseElement).findByText("删除排队消息")).not.toBeNull();
    fireEvent.click(within(baseElement).getByRole("button",{name:"删除"}));
    expect(sendMock).toHaveBeenCalledWith({type:"queue-delete",sessionFile:"/a.jsonl",id:"f1"});
  });

  test("编辑中可删除原有附件、保留其余附件；可把文字清空", () => {
    const files=[
      {name:"旧图.png",isImage:true,path:"uploads/old.png",size:2048},
      {name:"旧文.txt",path:"uploads/old.txt",size:12},
    ];
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","原始文字",files)]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.click(container.querySelector('[aria-label="编辑排队消息 原始文字"]')!);
    expect(container.querySelectorAll(".q-edit-file")).toHaveLength(2);
    fireEvent.click(container.querySelector('[aria-label="移除附件 旧文.txt"]')!);
    expect(container.querySelectorAll(".q-edit-file")).toHaveLength(1);
    fireEvent.change(container.querySelector('textarea[aria-label="编辑排队消息"]')!,{target:{value:""}});
    const save=[...container.querySelectorAll("button")].find(button=>button.textContent==="保存") as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(sendMock).toHaveBeenCalledWith({type:"queue-edit",sessionFile:"/a.jsonl",id:"f1",text:"",keep:["uploads/old.png"],files:[]});
  });

  test("编辑中可添加图片与文件并发送", async () => {
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","原始文字")]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.click(container.querySelector('[aria-label="编辑排队消息 原始文字"]')!);
    const fileInput=container.querySelector('input[aria-label="添加排队消息文件"]') as HTMLInputElement;
    fireEvent.change(fileInput,{target:{files:[new File(["hello"],"new.txt",{type:"text/plain"})]}});
    await waitFor(()=>expect(container.textContent).toContain("new.txt"));
    const imageInput=container.querySelector('input[aria-label="添加排队消息图片"]') as HTMLInputElement;
    fireEvent.change(imageInput,{target:{files:[new File([new Uint8Array([137,80,78,71])],"new.png",{type:"image/png"})]}});
    await waitFor(()=>expect(container.querySelectorAll(".q-edit-file")).toHaveLength(2));
    fireEvent.click([...container.querySelectorAll("button")].find(button=>button.textContent==="保存")!);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const sent=sendMock.mock.calls[0]?.[0] as {files?: {name?:string;mime?:string;isImage?:boolean;data?:string}[]};
    expect(sent).toMatchObject({type:"queue-edit",sessionFile:"/a.jsonl",id:"f1",text:"原始文字",keep:[],});
    expect(sent.files).toHaveLength(2);
    expect(sent.files?.[0]).toMatchObject({name:"new.txt",mime:"text/plain",isImage:false,data:"aGVsbG8="});
    expect(sent.files?.[1]).toMatchObject({name:"new.png",mime:"image/png",isImage:true});
  });

  test("删光附件并清空文字时保存禁用", () => {
    const files=[{name:"旧文.txt",path:"uploads/old.txt",size:12}];
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","原始文字",files)]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.click(container.querySelector('[aria-label="编辑排队消息 原始文字"]')!);
    fireEvent.click(container.querySelector('[aria-label="移除附件 旧文.txt"]')!);
    fireEvent.change(container.querySelector('textarea[aria-label="编辑排队消息"]')!,{target:{value:"   "}});
    const save=[...container.querySelectorAll("button")].find(button=>button.textContent==="保存") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  test("AI 运行中发送按钮禁用，点击不发请求", () => {
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","跟进那条")]})} sessionFile="/a.jsonl" canSend={false}/>);
    fireEvent.click(container.querySelector(".q-head")!);
    const button=container.querySelector(".q-send") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("title")).toContain("AI 正在运行");
    fireEvent.click(button);
    expect(sendMock).not.toHaveBeenCalled();
  });

  test("首条发出后队列未变化时不重复发送", () => {
    const {container,rerender}=render(<QueueDock queue={queue({followUp:[item("f1","跟进那条"),item("f2","第二条")]})} sessionFile="/a.jsonl" canSend/>);
    fireEvent.click(container.querySelector(".q-head")!);
    const button=container.querySelector(".q-send") as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(button);
    expect(sendMock).toHaveBeenCalledTimes(1);
    // 服务端确认后队列变了，下一条重新可用。
    rerender(<QueueDock queue={queue({followUp:[item("f2","第二条")]})} sessionFile="/a.jsonl" canSend/>);
    const next=container.querySelector(".q-send") as HTMLButtonElement;
    expect(next.disabled).toBe(false);
  });

  test("队列清空后先挂 empty 再卸载", async () => {
    const {container,rerender}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")]})} sessionFile="/a.jsonl" canSend/>);
    rerender(<QueueDock queue={queue()} sessionFile="/a.jsonl" canSend/>);
    expect(container.querySelector("#queue-dock")?.classList.contains("empty")).toBe(true);
    await waitFor(()=>expect(container.querySelector("#queue-dock")).toBeNull());
  });
});
