import {act,cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import type {LabAttempt,LabBatch,LabBatchesState} from "../src/domain/apps";

const calls: Array<Record<string, unknown>> = [];
let state: LabBatchesState;
let copyError = "";
vi.mock("../src/store/runtime", () => ({api: {labBatches: vi.fn(), labBatchAction: vi.fn(), labPreviewTicket: vi.fn()}}));

const {api} = await import("../src/store/runtime");
const {useAuthStore} = await import("../src/store/stores");
const {default:LabBatches} = await import("../src/screens/LabBatches");

function attempt(patch: Partial<LabAttempt> & {id: string}): LabAttempt {
  return {questionIndex:0,sample:"bookmarks",repeatIndex:0,startDirectory:"/lab/start",phase:"preparing",rating:{state:"unrated"},...patch};
}
function batch(id: string, status: LabBatch["status"], attempts: LabAttempt[]): LabBatch {
  return {format:1,labRoot:"/lab",batchId:id,owner:"owner",mode:"mock",limits:{maxRequests:20,maxTokens:1000000,timeoutMs:120000},
    questions:[{sample:"bookmarks",repeats:1,startDirectory:"/lab/start"}],attempts,status,transitions:[],createdAt:"2026-12-23T00:00:00.000Z",updatedAt:"2026-12-23T00:00:00.000Z"};
}
function fixture(): LabBatchesState {
  return {batches:[
    batch("run-1","running",[attempt({id:"r1",phase:"running"})]),
    batch("src-1","complete",[attempt({id:"e1",phase:"done",trialId:"trial-e1",rating:{state:"unrated"}}),attempt({id:"e2",phase:"failed",sample:"signup",questionIndex:1,trialId:"trial-e2"})]),
    batch("old-1","stopped",[attempt({id:"o1",phase:"cancelled"})]),
  ],storage:{totalBytes:4096,batches:{count:3,bytes:1200},trials:{count:2,bytes:2000,frozenBytes:1500},otherBytes:896}};
}

beforeEach(() => {
  calls.length = 0;copyError = "";
  state = fixture();
  useAuthStore.setState({connection:"online"});
  vi.mocked(api.labBatches).mockReset().mockImplementation(async () => structuredClone(state));
  vi.mocked(api.labPreviewTicket).mockReset().mockImplementation(async (trialId: string) => ({ticket: "opaque-ticket", url: "/api/apps/lab/preview/opaque-ticket/index.html", expiresAt: "2099-01-01T00:00:00.000Z", trialId}));
  vi.mocked(api.labBatchAction).mockReset().mockImplementation(async (payload: Record<string, unknown>) => {
    calls.push(payload);
    if (payload.action === "rate") {
      const rated = payload.state === "rated";
      state = {...state,batches:state.batches.map(row => row.batchId === payload.batchId ? {...row,attempts:row.attempts.map(row2 => row2.id === payload.attemptId ? {...row2,rating:{state:rated?"rated":"unrated"}} : row2)} : row)};
      return {...structuredClone(state),batch:state.batches.find(row => row.batchId === payload.batchId)};
    }
    if (payload.action === "copy") {
      if (copyError) throw new Error(copyError);
      const copy = {...batch("copy-1","created",[attempt({id:"c1",phase:"preparing",sourceAttemptId:"e1"})]),sourceBatchId:String(payload.batchId)};
      state = {...state,batches:[copy,...state.batches]};
      return {...structuredClone(state),batch:copy};
    }
    if (payload.action === "cleanup") {
      state = {...state,batches:state.batches.filter(row => row.batchId !== payload.batchId)};
      return {...structuredClone(state),cleanup:{removedBatch:String(payload.batchId),removedTrials:[],keptShared:["t1"],freedBytes:2048}};
    }
    throw new Error("unexpected action");
  });
});
afterEach(cleanup);

test("重连只读恢复：筛选与滚动保留，不触发任何写操作", async () => {
  const {container} = render(<LabBatches/>);
  await screen.findByText("src-1");
  expect(api.labBatches).toHaveBeenCalledTimes(1);
  expect(calls).toHaveLength(0);
  fireEvent.click(screen.getByRole("button",{name:/已结束/}));
  expect(screen.queryByText("run-1")).toBeNull();
  expect(screen.getByText("src-1")).toBeTruthy();
  expect(screen.getByText("old-1")).toBeTruthy();
  const list = container.querySelector<HTMLElement>(".lab-batch-list")!;
  list.scrollTop = 120;
  act(() => {useAuthStore.setState({connection:"offline"});});
  act(() => {useAuthStore.setState({connection:"online"});});
  await waitFor(() => expect(api.labBatches).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByText("src-1")).toBeTruthy());
  expect(container.querySelector(".lab-batch-list")).toBe(list);
  expect(list.scrollTop).toBe(120);
  expect(screen.getByRole("button",{name:/已结束/}).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("run-1")).toBeNull();
  expect(calls).toHaveLength(0);
});

test("已结束作品可评，进行中的尝试没有评价入口", async () => {
  render(<LabBatches/>);
  await screen.findByText("src-1");
  expect(screen.getAllByRole("button",{name:"评为可评"})).toHaveLength(2);
  const article = screen.getByText("src-1").closest("article")!;
  fireEvent.click(within(article).getAllByRole("button",{name:"评为可评"})[0]!);
  await waitFor(() => expect(calls).toContainEqual({action:"rate",batchId:"src-1",attemptId:"e1",state:"rated"}));
  await waitFor(() => expect(within(screen.getByText("src-1").closest("article")!).getAllByRole("button",{name:"取消评价"})).toHaveLength(1));
  expect(within(screen.getByText("src-1").closest("article")!).getAllByText(/已评/).length).toBeGreaterThan(0);
});

test("复制保留来源、清理需二次确认并提示共享成果、起点不可用有错误提示", async () => {
  render(<LabBatches/>);
  await screen.findByText("src-1");
  const findArticle = () => screen.getByText("src-1").closest("article")!;
  fireEvent.click(within(findArticle()).getByRole("button",{name:"复制再跑"}));
  await waitFor(() => expect(calls).toContainEqual({action:"copy",batchId:"src-1"}));
  await screen.findByText("copy-1");
  expect(screen.getByText(/已复制为 copy-1/)).toBeTruthy();
  const article = findArticle();
  fireEvent.click(within(article).getByRole("button",{name:"清理"}));
  expect(calls.filter(call => call.action === "cleanup")).toHaveLength(0);
  await screen.findByText(/再点一次确认清理/);
  fireEvent.click(within(article).getByRole("button",{name:"确认清理"}));
  await waitFor(() => expect(calls).toContainEqual({action:"cleanup",batchId:"src-1",confirm:true}));
  await screen.findByText(/保留共享成果 1 项/);
  expect(screen.queryByText("src-1")).toBeNull();
  copyError = "起点不可用：bookmarks（找不到冻结起点）";
  const remaining = screen.getByText("old-1").closest("article")!;
  fireEvent.click(within(remaining).getByRole("button",{name:"复制再跑"}));
  await screen.findByText(/起点不可用/);
});


test("安全预览：申请不透明票据并在 sandbox allow-scripts 的 iframe 打开，无法预览时提示", async () => {
  render(<LabBatches/>);
  await screen.findByText("src-1");
  const article = screen.getByText("src-1").closest("article")!;
  fireEvent.click(within(article).getAllByRole("button",{name:"预览"})[0]!);
  await waitFor(() => expect(api.labPreviewTicket).toHaveBeenCalledWith("trial-e1"));
  const dialog = await screen.findByRole("dialog",{name:"作品预览"});
  const frame = within(dialog).getByTitle("bookmarks · 第 1 次");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("src")).toBe("/api/apps/lab/preview/opaque-ticket/index.html");
  expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  fireEvent.click(within(dialog).getByRole("button",{name:"重置"}));
  const resetFrame = within(dialog).getByTitle("bookmarks · 第 1 次");
  expect(resetFrame).not.toBe(frame);
  expect(resetFrame.getAttribute("src")).toBe("/api/apps/lab/preview/opaque-ticket/index.html");
  fireEvent.click(within(dialog).getByRole("button",{name:"关闭"}));
  expect(screen.queryByRole("dialog",{name:"作品预览"})).toBeNull();
  vi.mocked(api.labPreviewTicket).mockRejectedValueOnce(new Error("无法预览：这个作品没有可预览的构建产物"));
  fireEvent.click(within(article).getAllByRole("button",{name:"预览"})[1]!);
  await screen.findByText(/无法预览/);
});
