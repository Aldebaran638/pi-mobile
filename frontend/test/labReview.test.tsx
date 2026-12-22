import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,test,vi} from "vitest";
import type {LabReviewItem,LabReviewState} from "../src/domain/labReview";

const calls: Array<Record<string, unknown>> = [];
const previewCalls: Array<{batchId:string;ticket:string}> = [];
let evaluateError = "";
let loadError = "";
const navigate = vi.fn();
vi.mock("../src/store/runtime", () => ({
  navigate: (...args: unknown[]) => navigate(...args),
  api: {labReview: vi.fn(), labReviewPreviewTicket: vi.fn(), labReviewEvaluate: vi.fn(), labReviewReveal: vi.fn()},
}));

const {api} = await import("../src/store/runtime");
const {useAuthStore} = await import("../src/store/stores");
const {default:LabReview} = await import("../src/screens/LabReview");

function item(ticket: string, title: string): LabReviewItem {
  return {ticket,title,prompt:`${title}题面`,reviewPoints:`${title}体验要点`};
}
function makeView(items: LabReviewItem[], evaluations: Record<string, {choice: "usable"|"needs-work"|"later";selfMarked?: boolean}> = {}, revision = "r1"): LabReviewState {
  const withEval = items.map(row => evaluations[row.ticket] ? {...row,evaluation:{...evaluations[row.ticket]!,updatedAt:"2026-12-23T00:00:00.000Z"}} : row);
  const evaluated = withEval.filter(row => row.evaluation && row.evaluation.choice !== "later").length;
  const later = withEval.filter(row => row.evaluation?.choice === "later").length;
  const pending = withEval.length - evaluated - later;
  const nextTicket = withEval.find(row => !row.evaluation)?.ticket ?? withEval.find(row => row.evaluation?.choice === "later")?.ticket;
  return {state:"sealed",sealedAt:"2026-12-23T00:00:00.000Z",note:"本批次为单模型批次，无法隐藏已知模型选型；自署名可标记。",revision,total:withEval.length,excludedCount:1,items:withEval,progress:{evaluated,later,pending,remaining:pending+later,...(nextTicket?{nextTicket}:{})}};
}
const initialItems = () => [item("t1","书签筛选与空态"),item("t2","报名名额与撤销"),item("t3","行程编辑")];
let evaluations: Record<string, {choice:"usable"|"needs-work"|"later";selfMarked?: boolean}>;
let revision = 1;

beforeEach(() => {
  calls.length = 0;previewCalls.length = 0;navigate.mockReset();
  evaluateError = "";loadError = "";
  evaluations = {};revision = 1;
  const items = initialItems();
  useAuthStore.setState({connection:"online"});
  vi.mocked(api.labReview).mockReset().mockImplementation(async () => {
    if (loadError) throw new Error(loadError);
    return structuredClone(makeView(items, evaluations, `r${revision}`));
  });
  vi.mocked(api.labReviewPreviewTicket).mockReset().mockImplementation(async (batchId: string, ticket: string) => {
    previewCalls.push({batchId,ticket});
    return {url:`/api/apps/lab/preview/anon-${ticket}/index.html`,expiresAt:"2099-01-01T00:00:00.000Z"};
  });
  vi.mocked(api.labReviewReveal).mockReset().mockImplementation(async () => makeView(items, evaluations, "r-revealed"));
  vi.mocked(api.labReviewEvaluate).mockReset().mockImplementation(async (payload: Record<string, unknown>) => {
    calls.push(payload);
    if (evaluateError) throw new Error(evaluateError);
    if (payload.revision !== `r${revision}`) throw new Error("其他设备已更新，请刷新进度后重试");
    evaluations[String(payload.ticket)] = {choice: payload.choice as "usable"|"needs-work"|"later",...(payload.selfMarked ? {selfMarked:true} : {})};
    revision++;
    return structuredClone(makeView(items, evaluations, `r${revision}`));
  });
});
afterEach(cleanup);

test("逐件评价：稍后评移到末尾不计分，全部评完后可返回改判", async () => {
  render(<LabReview batchId="b1"/>);
  const firstFrame = await screen.findByTitle("书签筛选与空态 · 匿名作品");
  expect(firstFrame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(firstFrame.getAttribute("src")).toBe("/api/apps/lab/preview/anon-t1/index.html");
  expect(screen.getByText(/已评 0 · 稍后 0 · 待评 3/)).toBeTruthy();
  const actions = screen.getByRole("group",{name:"评价作品"});
  expect(within(actions).getAllByRole("button").map(button => button.textContent)).toEqual(["满意，可直接用","不满意，需要修改","稍后评"]);
  expect(screen.getByText(/单模型批次/)).toBeTruthy();

  fireEvent.click(within(actions).getByRole("button",{name:"稍后评"}));
  await waitFor(() => expect(calls).toContainEqual({batchId:"b1",ticket:"t1",choice:"later",revision:"r1"}));
  await screen.findByTitle("报名名额与撤销 · 匿名作品");
  expect(screen.getByText(/已评 0 · 稍后 1 · 待评 2/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button",{name:"满意，可直接用"}));
  await screen.findByTitle("行程编辑 · 匿名作品");
  await waitFor(() => expect(screen.getByText(/已评 1 · 稍后 1 · 待评 1/)).toBeTruthy());

  fireEvent.click(screen.getByRole("button",{name:"满意，可直接用"}));
  await waitFor(() => expect(calls).toHaveLength(3));
  // The skipped item moved to the end of the pending queue (not counted as judged).
  await screen.findByTitle("书签筛选与空态 · 匿名作品");
  await waitFor(() => expect(screen.getByText(/已评 2 · 稍后 1 · 待评 0/)).toBeTruthy());

  // Go back to an earlier item from the anonymous strip and change the verdict.
  fireEvent.click(screen.getByRole("button",{name:/第 2 件/}));
  await screen.findByTitle("报名名额与撤销 · 匿名作品");
  fireEvent.click(screen.getByRole("button",{name:/第 1 件/}));
  await screen.findByTitle("书签筛选与空态 · 匿名作品");
  fireEvent.click(screen.getByRole("switch",{name:"本作品有自署名或模型标识"}));
  fireEvent.click(screen.getByRole("button",{name:"不满意，需要修改"}));
  await waitFor(() => expect(calls).toHaveLength(4));
  expect(calls[3]).toMatchObject({batchId:"b1",ticket:"t1",choice:"needs-work",revision:"r4",selfMarked:true});
  await screen.findByText(/本批已全部评完/);
});

test("重新打开时恢复服务端保存的进度与下一件", async () => {
  evaluations = {t1:{choice:"usable"}};
  revision = 2;
  render(<LabReview batchId="b1"/>);
  await screen.findByTitle("报名名额与撤销 · 匿名作品");
  expect(screen.getByText(/已评 1 · 稍后 0 · 待评 2/)).toBeTruthy();
  expect(screen.getByRole("button",{name:/第 1 件/}).querySelector(".ui-dot")).toBeTruthy();
  expect(Object.fromEntries(previewCalls.map(call => [call.ticket,call.batchId]))).toMatchObject({t2:"b1"});
});

test("保存失败可重试，多端冲突提示刷新进度且不覆盖", async () => {
  render(<LabReview batchId="b1"/>);
  await screen.findByTitle("书签筛选与空态 · 匿名作品");
  evaluateError = "保存失败，请重试";
  fireEvent.click(screen.getByRole("button",{name:"稍后评"}));
  await screen.findByRole("alert");
  expect(screen.getByText(/保存失败，请重试/)).toBeTruthy();
  expect(screen.getByTitle("书签筛选与空态 · 匿名作品")).toBeTruthy();
  evaluateError = "";
  fireEvent.click(screen.getByRole("button",{name:"重试保存"}));
  await screen.findByTitle("报名名额与撤销 · 匿名作品");
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);

  evaluateError = "其他设备已更新，请刷新进度后重试";
  fireEvent.click(screen.getByRole("button",{name:"稍后评"}));
  await screen.findByText(/其他设备已更新/);
  expect(screen.getByTitle("报名名额与撤销 · 匿名作品")).toBeTruthy();
  evaluateError = "";
  const beforeLoads = vi.mocked(api.labReview).mock.calls.length;
  fireEvent.click(screen.getByRole("button",{name:"刷新进度"}));
  await waitFor(() => expect(vi.mocked(api.labReview).mock.calls.length).toBeGreaterThan(beforeLoads));
});

test("零件可评时明确收尾而不是伪造评价", async () => {
  vi.mocked(api.labReview).mockResolvedValue({state:"sealed",sealedAt:"2026-12-23T00:00:00.000Z",note:"单模型批次说明",revision:"r1",total:0,excludedCount:2,items:[],progress:{evaluated:0,later:0,pending:0,remaining:0}});
  render(<LabReview batchId="empty"/>);
  await screen.findByText(/本批没有可评作品/);
  expect(screen.queryByRole("group",{name:"评价作品"})).toBeNull();
});

test("读取失败显示重试并能重新加载", async () => {
  loadError = "读取失败";
  render(<LabReview batchId="b1"/>);
  await screen.findByText("读取失败");
  loadError = "";
  fireEvent.click(screen.getByRole("button",{name:"重试加载"}));
  await screen.findByTitle("书签筛选与空态 · 匿名作品");
});


test("整批评完需二次确认后揭晓，揭晓后锁定首轮评价并展示映射", async () => {
  const allJudged = {t1:{choice:"usable" as const},t2:{choice:"needs-work" as const},t3:{choice:"needs-work" as const}};
  evaluations = allJudged;revision = 4;
  vi.mocked(api.labReview).mockResolvedValue({...makeView(initialItems(), allJudged, "r4"),progress:{evaluated:3,later:0,pending:0,remaining:0}});
  const revealed: LabReviewState = {
    ...makeView(initialItems(), allJudged, "r5"),
    state:"revealed",
    progress:{evaluated:3,later:0,pending:0,remaining:0},
    revealed:{revealedAt:"2026-12-23T01:00:00.000Z",items:[
      {ticket:"t1",order:2,attemptId:"trial-1",trialId:"trial-1",sample:"bookmarks",title:"书签筛选与空态",choice:"usable",evaluatedAt:"2026-12-23T00:10:00.000Z",traceAvailable:true,traceUrl:"/api/apps/lab/trace?trialId=trial-1"},
      {ticket:"t2",order:1,attemptId:"trial-2",trialId:"trial-2",sample:"signup",title:"报名名额与撤销",choice:"needs-work",selfMarked:true,evaluatedAt:"2026-12-23T00:20:00.000Z",traceAvailable:false},
    ]},
  };
  vi.mocked(api.labReviewReveal).mockResolvedValue(revealed);
  render(<LabReview batchId="b1"/>);
  await screen.findByTitle("书签筛选与空态 · 匿名作品");
  fireEvent.click(screen.getByRole("button",{name:"整批揭晓"}));
  expect(api.labReviewReveal).not.toHaveBeenCalled();
  expect(screen.getByRole("button",{name:"确认揭晓"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"确认揭晓"}));
  await waitFor(() => expect(api.labReviewReveal).toHaveBeenCalledWith({batchId:"b1",confirm:true,revision:"r4"}));
  await screen.findByText(/已揭晓，首轮评价已锁定/);
  for (const name of ["满意，可直接用","不满意，需要修改","稍后评"]) {
    expect(screen.getByRole("button",{name}).hasAttribute("disabled")).toBe(true);
  }
  expect(screen.getByText(/第 2 次 · bookmarks/)).toBeTruthy();
  expect(screen.getByText("trial-1")).toBeTruthy();
});

test("零可评也能确认揭晓并进入异常汇总", async () => {
  const empty: LabReviewState = {state:"sealed",sealedAt:"2026-12-23T00:00:00.000Z",note:"单模型批次说明",revision:"r1",total:0,excludedCount:2,items:[],progress:{evaluated:0,later:0,pending:0,remaining:0}};
  vi.mocked(api.labReview).mockResolvedValue(empty);
  vi.mocked(api.labReviewReveal).mockResolvedValue({...empty,state:"revealed",revision:"r2",revealed:{revealedAt:"2026-12-23T01:00:00.000Z",items:[]}});
  render(<LabReview batchId="empty"/>);
  await screen.findByText(/本批没有可评作品/);
  fireEvent.click(screen.getByRole("button",{name:"整批揭晓"}));
  fireEvent.click(screen.getByRole("button",{name:"确认揭晓"}));
  await waitFor(() => expect(api.labReviewReveal).toHaveBeenCalledWith({batchId:"empty",confirm:true,revision:"r1"}));
  await screen.findByText(/已揭晓：本批没有可评作品，已归入异常汇总/);
});
