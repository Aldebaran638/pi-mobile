// 排队面板：纯图标汇总、单条展开完整正文与附件、点击图片开大图、流式滚动不误关。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import type {Queue} from "../src/domain/chatModel";
import {useOverlayStore} from "../src/store/stores";

vi.mock("../src/store/runtime",()=>({
  api:{fileUrl:(path:string)=>`/api/file?path=${encodeURIComponent(path)}`},
  send:()=>true,
}));

const {QueueDock}=await import("../src/components/composer/QueueDock");

afterEach(cleanup);

const item=(id:string,text:string,files:Queue["steering"][number]["files"]=[])=>({id,text,files});
const queue=(overrides:Partial<Queue>={}):Queue=>({steering:[],followUp:[],...overrides});

describe("排队面板", () => {
  test("折叠时只有图标徽章与单行预览，没有汉字标签", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")],followUp:[item("f1","跟进那条")]})} sessionFile="/a.jsonl"/>);
    const head=container.querySelector(".q-head")!;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(head.textContent).not.toContain("条排队");
    expect(head.textContent).toContain("转向这条");
    expect(head.querySelectorAll(".q-badge")).toHaveLength(2);
    expect(head.getAttribute("aria-label")).toBe("排队消息 2 条：转向 1，跟进 1");
  });

  test("点开列表按 转向 → 跟进 顺序渲染，点外面收起", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")],followUp:[item("f1","跟进那条")]})} sessionFile="/a.jsonl"/>);
    fireEvent.click(container.querySelector(".q-head")!);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
    const rows=[...container.querySelectorAll(".q-slot")].map(slot=>slot.getAttribute("data-id"));
    expect(rows).toEqual(["s1","f1"]);
    fireEvent.pointerDown(document.body);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(false);
  });

  test("单条默认折叠，点击展开完整正文与附件", () => {
    const long="第一行\n第二行比上面长很多很多很多很多很多很多很多很多很多";
    const files=[
      {name:"截图.png",isImage:true,path:"uploads/截图.png",size:2048},
      {name:"日志.log",size:1536},
    ];
    const {container}=render(<QueueDock queue={queue({steering:[item("s1",long,files)]})} sessionFile="/a.jsonl"/>);
    const slot=container.querySelector(".q-slot")!;
    expect(slot.classList.contains("open")).toBe(false);
    // 折叠态是单行省略 + 附件纯图标角标
    expect(container.querySelector(".q-text")?.textContent).not.toContain("\n");
    expect(container.querySelectorAll(".q-att")).toHaveLength(2);
    fireEvent.click(container.querySelector(".q-item-head")!);
    expect(slot.classList.contains("open")).toBe(true);
    expect(container.querySelector(".q-full")?.textContent).toBe(long);
    expect(container.querySelector(".q-thumb img")?.getAttribute("src")).toBe("/api/file?path=uploads%2F%E6%88%AA%E5%9B%BE.png");
    expect(container.querySelector(".q-file")?.textContent).toContain("日志.log");
    expect(container.querySelector(".q-file")?.textContent).toContain("1.5 KB");
  });

  test("点图片缩略图打开大图预览", () => {
    const {container}=render(<QueueDock queue={queue({followUp:[item("f1","看图",[{name:"a.png",isImage:true,path:"uploads/a.png"}])]})} sessionFile="/a.jsonl"/>);
    fireEvent.click(container.querySelector(".q-item-head")!);
    fireEvent.click(container.querySelector(".q-thumb")!);
    expect(useOverlayStore.getState().image?.src).toBe("/api/file?path=uploads%2Fa.png");
    useOverlayStore.setState({image:undefined});
  });

  test("流式追底滚动不会把已展开的队列关掉", () => {
    const {container}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")]})} sessionFile="/a.jsonl"/>);
    fireEvent.click(container.querySelector(".q-head")!);
    fireEvent.scroll(document);
    fireEvent.scroll(window);
    expect(container.querySelector("#queue-dock")?.classList.contains("open")).toBe(true);
  });

  test("队列清空后先挂 empty 再卸载", async () => {
    const {container,rerender}=render(<QueueDock queue={queue({steering:[item("s1","转向这条")]})} sessionFile="/a.jsonl"/>);
    rerender(<QueueDock queue={queue()} sessionFile="/a.jsonl"/>);
    expect(container.querySelector("#queue-dock")?.classList.contains("empty")).toBe(true);
    await waitFor(()=>expect(container.querySelector("#queue-dock")).toBeNull());
  });
});
