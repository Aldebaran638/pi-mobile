// 过程框回归：连续的工具/思考节点合并成一个过程块，收工后折叠，展开后全部可见。
// 取代旧 web/ 的 process-box-test（那套断言针对 app.js 的 DOM 生成逻辑）。
import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {ProcessBox} from "../src/components/chat/ProcessBox";
import type {FlowNode} from "../src/domain/projectFlow";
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

describe("过程块：卡片展开与滚筒",()=>{
  const chatWithThinking=(streaming=true):Chat=>{
    const parts:WirePart[]=[];
    for(let i=0;i<5;i++)parts.push({type:"thinking",text:`想一想 ${i}`},{type:"toolCall",toolCallId:`t${i}`,toolName:"read",args:{path:`f${i}`}});
    const items:ChatItem[]=[
      {id:"u1",kind:"user",text:"开始",images:[]},
      {id:"a1",kind:"assistant",parts,isStreaming:streaming,stopReason:streaming?undefined:"toolUse"},
      ...Array.from({length:5},(_,i)=>({id:`tool:t${i}`,kind:"tool" as const,toolCallId:`t${i}`,name:"read",args:{path:`f${i}`},output:"ok",status:"ok" as const,animate:false})),
    ];
    return {...emptyChat(),items,streaming};
  };
  test("展开窗口里的卡片会暂停挤出，全部合上后自动回到 3 行滚筒",async()=>{
    const {container}=render(<MessageList chat={chatWithThinking()} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
    const box=container.querySelector<HTMLElement>(".process-box")!;
    expect(box.dataset.mode).toBe("drum");
    expect(evicted(box).length).toBe(nodeSlots(box).length-3);
    const summary=box.querySelector(".thinking summary");
    if(!summary)throw new Error("fixture 里没有思考块");
    fireEvent.click(summary);
    await waitFor(()=>expect(box.dataset.mode).toBe("focus"));
    expect(evicted(box)).toHaveLength(0);
    fireEvent.click(summary);
    await waitFor(()=>expect(box.dataset.mode).toBe("drum"));
    expect(evicted(box).length).toBe(nodeSlots(box).length-3);
  });
  // 回归：还在跑的回合，展开后收起必须回到"最新 3 行"的滚筒，而不是整个关死。
  test("进行中只在滚筒与整块之间来回，不会关死",async()=>{
    const {container}=render(<MessageList chat={chatWithThinking(true)} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
    const box=container.querySelector<HTMLElement>(".process-box")!;
    const toggle=box.querySelector(".process-toggle")!;
    const drum=()=>nodeSlots(box).length-3;
    expect(box.dataset.mode).toBe("drum");
    fireEvent.click(toggle);
    expect(box.dataset.mode).toBe("full");
    expect(evicted(box)).toHaveLength(0);
    fireEvent.click(toggle);
    expect(box.dataset.mode, "从整块收回应回到自动滚筒").toBe("drum");
    expect(evicted(box)).toHaveLength(drum());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    // 焦点态（窗口里有卡片被点开）同样只在展开/收回之间走，不会关死；
    // 卡片还开着，所以收回后停在 focus，全部合上才回 drum（另一条用例已覆盖）
    const summary=box.querySelector(".thinking summary")!;
    fireEvent.click(summary);
    await waitFor(()=>expect(box.dataset.mode).toBe("focus"));
    fireEvent.click(toggle);
    expect(box.dataset.mode).toBe("full");
    fireEvent.click(toggle);
    expect(box.dataset.mode).toBe("focus");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });
  test("点开整块后模式切到 full 并解除所有裁剪",()=>{
    const {container}=render(<MessageList chat={chatWithThinking(false)} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
    const box=container.querySelector<HTMLElement>(".process-box")!;
    expect(box.dataset.mode).toBe("closed");
    fireEvent.click(box.querySelector(".process-toggle")!);
    expect(box.dataset.mode).toBe("full");
    expect(evicted(box)).toHaveLength(0);
  });
});

test("随过程块一起挂载的节点不叠加入场动画，之后追加的才播",()=>{
  const tool=(id:string):FlowNode=>({id,kind:"tool",toolCallId:id,name:"read",args:{},output:"ok",status:"ok",animate:false,enter:"live"});
  const view=(nodes:FlowNode[])=><ProcessBox id="p" nodes={nodes} settled={false} holdAnchor={()=>()=>{}}>{nodes.map(node=><span key={node.id}>{node.id}</span>)}</ProcessBox>;
  const {container,rerender}=render(view([tool("t0")]));
  const first=container.querySelectorAll(".node-slot");
  expect(first[0]?.getAttribute("data-enter")).toBeNull();
  rerender(view([tool("t0"),tool("t1")]));
  const slots=container.querySelectorAll(".node-slot");
  expect(slots[0]?.getAttribute("data-enter")).toBeNull();
  expect(slots[1]?.getAttribute("data-enter")).toBe("live");
});
describe("活跃态", () => {
  test("回合未结束时过程块带 active，收工后去掉", () => {
    const holdAnchor=vi.fn(()=>()=>{});
    const {rerender,container}=render(<MessageList chat={chatWithTools(true)} sessionFile="/s.jsonl" holdAnchor={holdAnchor}/>);
    expect(container.querySelector(".process-box")?.classList.contains("active")).toBe(true);
    rerender(<MessageList chat={chatWithTools(false)} sessionFile="/s.jsonl" holdAnchor={holdAnchor}/>);
    expect(container.querySelector(".process-box")?.classList.contains("active")).toBe(false);
  });
});
