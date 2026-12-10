// 过程框回归：连续的工具/思考节点合并成一个过程块，收工后折叠，展开后全部可见。
// 取代旧 web/ 的 process-box-test（那套断言针对 app.js 的 DOM 生成逻辑）。
import {cleanup,fireEvent,render} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {emptyChat,type Chat,type ChatItem} from "../src/domain/chatModel";
import type {WirePart} from "../src/domain/protocol";

afterEach(cleanup);

const tools=5;

function chatWithTools(streaming=false):Chat{
  const parts:WirePart[]=Array.from({length:tools},(_,i)=>({type:"toolCall",toolCallId:`t${i}`,toolName:"read",args:{path:`f${i}`}}));
  const items:ChatItem[]=[
    {id:"u1",kind:"user",text:"开始",images:[]},
    {id:"a1",kind:"assistant",parts,isStreaming:streaming,stopReason:streaming?undefined:"toolUse"},
    ...Array.from({length:tools},(_,i)=>({id:`tool:t${i}`,kind:"tool" as const,toolCallId:`t${i}`,name:"read",args:{path:`f${i}`},output:"ok",status:"ok" as const,animate:false})),
    ...(streaming?[]:[{id:"a2",kind:"assistant" as const,parts:[{type:"text" as const,text:"完成"}],isStreaming:false}]),
  ];
  return {...emptyChat(),items,streaming};
}

const nodeSlots=(root:ParentNode)=>Array.from(root.querySelectorAll(".node-slot"));
const evicted=(root:ParentNode)=>nodeSlots(root).filter(node=>node.classList.contains("evicted"));

describe("过程框",()=>{
  test("连续工具节点合并为一个过程块，且带上节点数",()=>{
    const holdAnchor=vi.fn(()=>()=>{});
    const {container}=render(<MessageList chat={chatWithTools()} sessionFile="/s.jsonl" holdAnchor={holdAnchor}/>);
    const box=container.querySelector<HTMLElement>(".process-box");
    expect(box).toBeTruthy();
    if(!box)return;
    expect(box.querySelector(".process-toggle")?.getAttribute("aria-label")).toBe(`过程 · ${tools} 项`);
    expect(nodeSlots(box)).toHaveLength(tools);
  });
  test("回合结束后默认折叠，点击展开全部节点",()=>{
    const holdAnchor=vi.fn(()=>()=>{});
    const {container}=render(<MessageList chat={chatWithTools()} sessionFile="/s.jsonl" holdAnchor={holdAnchor}/>);
    const box=container.querySelector(".process-box")!;
    const toggle=box.querySelector(".process-toggle")!;
    expect(box.className).toContain("done");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(evicted(box)).toHaveLength(tools);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(box.className).toContain("expanded");
    expect(evicted(box)).toHaveLength(0);
    expect(holdAnchor).toHaveBeenCalledTimes(1);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
  test("进行中默认展开，只保留最近 3 个节点可见",()=>{
    const {container}=render(<MessageList chat={chatWithTools(true)} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
    const box=container.querySelector(".process-box")!;
    expect(box.className).not.toContain("done");
    expect(box.querySelector(".process-toggle")?.getAttribute("aria-expanded")).toBe("true");
    expect(evicted(box)).toHaveLength(tools-3);
  });
});