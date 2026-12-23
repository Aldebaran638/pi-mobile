import {cleanup,fireEvent,render,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {MessageList} from "../src/components/chat/MessageList";
import {chatReducer} from "../src/domain/chatReducer";
import {emptyChat} from "../src/domain/chatModel";
import type {HistoryItem,Hello} from "../src/domain/protocol";
import {useChatStore} from "../src/store/stores";

const {historyItem}=vi.hoisted(()=>({historyItem:vi.fn()}));
vi.mock("../src/store/runtime",()=>({
  api:{historyItem,fileUrl:()=>""},
  send:vi.fn(()=>true),
  promptAcknowledged:vi.fn(),
  promptRejected:vi.fn(),
}));
const timestamp=Date.parse("2026-01-01T00:00:00Z"),iso=new Date(timestamp).toISOString();
const meta=(historyId:string)=>({historyId,timestamp:iso});
const hello=(items:HistoryItem[]):Hello=>({type:"hello",dev:false,history:items,models:[],historyVersion:{count:items.length,tailId:null},state:{open:true,sessionTitle:"chat",streaming:false,compacting:false,model:null,permissionMode:"ask",contextUsage:null,drift:false}});
const session={open:true,sessionTitle:"chat",sessionFile:"/s.jsonl",streaming:false,compacting:false,model:null,permissionMode:"ask" as const,contextUsage:null,drift:false};

beforeEach(()=>{historyItem.mockReset();useChatStore.setState({session,chat:emptyChat()});});
afterEach(cleanup);

test("大工具结果保留 toolCallId，仍与思考合在同一 ProcessBox，展开时原地拉正文",async()=>{
  const history:HistoryItem[]=[
    {...meta("1"),kind:"user",text:"看个大输出"},
    {...meta("2"),kind:"assistant",parts:[{type:"thinking",text:"想一想"},{type:"toolCall",toolCallId:"x",toolName:"read",args:{path:"big.log"}}],stopReason:"toolUse"},
    {...meta("3"),kind:"toolResult",toolCallId:"x",toolName:"read",isError:false,bodyDeferred:true,deferredBytes:30*1024},
  ];
  const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello(history)});
  useChatStore.setState({chat});
  const view=render(<MessageList chat={chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  expect(view.container.querySelectorAll(".process-box")).toHaveLength(1);
  const tool=view.container.querySelector("details.tool-exec") as HTMLDetailsElement;
  expect(tool.open).toBe(false);
  expect(tool.querySelector(".tool-size")?.textContent).toBe("30.0 KB");
  expect(view.container.querySelector(".deferred-card")).toBeNull();
  historyItem.mockResolvedValueOnce({item:{...meta("3"),kind:"toolResult",toolCallId:"x",toolName:"read",isError:false,text:"完整的大输出"}});
  fireEvent.click(tool.querySelector("summary")!);
  await waitFor(()=>expect(historyItem).toHaveBeenCalledWith("/s.jsonl","3"));
  await waitFor(()=>expect(useChatStore.getState().chat.items.some(item=>item.kind==="tool"&&item.output==="完整的大输出")).toBe(true));
  view.rerender(<MessageList chat={useChatStore.getState().chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  expect(view.container.querySelectorAll(".process-box")).toHaveLength(1);
  expect(view.container.querySelector(".tool-out")?.textContent).toBe("完整的大输出");
});

test("大压缩摘要不换皮肤：仍是 compaction-card，点击展开后原地填回全文",async()=>{
  const skeleton={...meta("9"),kind:"compaction" as const,bodyDeferred:true,deferredBytes:83_000,tokensBefore:12000};
  const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello([skeleton])});
  useChatStore.setState({chat});
  const view=render(<MessageList chat={chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  const card=view.container.querySelector(".compaction-card")!;
  expect(card).toBeTruthy();
  expect(view.container.querySelector(".deferred-card")).toBeNull();
  expect(card.querySelector(".cc-label")?.textContent).toBe("上下文压缩");
  expect(card.textContent).toContain("KB");
  historyItem.mockResolvedValueOnce({item:{...meta("9"),kind:"compaction",summary:"完整摘要",tokensBefore:12000}});
  fireEvent.click(card.querySelector("summary")!);
  await waitFor(()=>expect(historyItem).toHaveBeenCalledWith("/s.jsonl","9"));
  await waitFor(()=>expect(useChatStore.getState().chat.items[0]?.kind==="compaction").toBe(true));
  view.rerender(<MessageList chat={useChatStore.getState().chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  expect(view.container.querySelector(".compaction-card")).toBeTruthy();
  expect(view.container.querySelector(".cc-body")?.textContent).toContain("完整摘要");
});

test("大 bash 输出默认折叠显示体积，展开才请求并回填输出",async()=>{
  const skeleton={...meta("5"),kind:"bash" as const,command:"cat big.log",exitCode:0,excluded:false,cancelled:false,bodyDeferred:true,deferredBytes:50_000};
  const chat=chatReducer(emptyChat(),{type:"snapshot",hello:hello([skeleton])});
  useChatStore.setState({chat});
  const view=render(<MessageList chat={chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  const bash=view.container.querySelector("details.tool-exec.bash") as HTMLDetailsElement;
  expect(bash.open).toBe(false);
  expect(bash.textContent).toContain("cat big.log");
  expect(bash.textContent).toContain("KB");
  historyItem.mockResolvedValueOnce({item:{...meta("5"),kind:"bash",command:"cat big.log",output:"大输出正文",exitCode:0,excluded:false,cancelled:false}});
  fireEvent.click(bash.querySelector("summary")!);
  await waitFor(()=>expect(historyItem).toHaveBeenCalledWith("/s.jsonl","5"));
  await waitFor(()=>{const stored=useChatStore.getState().chat.items[0];expect(stored?.kind==="bash"?stored.output:undefined).toBe("大输出正文");});
  view.rerender(<MessageList chat={useChatStore.getState().chat} sessionFile="/s.jsonl" holdAnchor={()=>()=>{}}/>);
  expect(view.container.querySelector(".tool-out")?.textContent).toBe("大输出正文");
});
