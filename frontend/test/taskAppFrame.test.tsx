// 任务详情里的应用入口：一次性票换页面，iframe 只给脚本不给同源；打不开时说人话。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const calls:{kind:string;payload:unknown}[]=[];
let fail=false;
vi.mock("../src/store/runtime",()=>({
  api:{
    openTaskApp:async(sessionFile:string,taskId:string)=>{
      calls.push({kind:"ticket",payload:{sessionFile,taskId}});
      if(fail)throw new Error("这个任务还没有应用");
      return {ticket:"one-shot",url:"/api/apps/task-app?ticket="};
    },
    fileUrl:()=>"",
    taskAppVersions:async(sessionFile:string,taskId:string)=>{calls.push({kind:"versions",payload:{sessionFile,taskId}});return {current:{hash:"abc123",at:"2026-01-02T00:00:00Z",size:2048},versions:[{hash:"old111",at:"2026-01-01T00:00:00Z",size:1024}]};},
    revertTaskApp:async(sessionFile:string,taskId:string,hash:string)=>{calls.push({kind:"revert",payload:{sessionFile,taskId,hash}});return {current:{hash:"old111",at:"2026-01-03T00:00:00Z",size:1024},versions:[{hash:"abc123",at:"2026-01-02T00:00:00Z",size:2048}]};},
  },
  send:()=>true,
}));
// 用真实的 stores：TaskPanel 会订阅任务结果与面板状态，替身只会缺东西。

const {TaskPanel}=await import("../src/components/tasks/TaskPanel");

const board=(app?:{hash:string;at:string;size:number})=>({
  revision:"r",steps:[],
  project:[{id:"T01",group:"测试",text:"需求",status:"pending",...(app?{app}:{})}],
  history:[],review:[],removed:[],
} as never);

afterEach(()=>{cleanup();calls.length=0;fail=false;});

describe("任务应用入口",()=>{
	test("有应用时才出现入口，打开后是可运行的沙箱 iframe",async()=>{
		render(<TaskPanel board={board({hash:"abc123",at:"2026-01-01T00:00:00Z",size:2048})} sessionFile="/s.jsonl" close={()=>{}}/>);
		fireEvent.click(document.querySelector<HTMLButtonElement>(".expand-card-toggle")!);
		const open=await screen.findByText("打开应用");
		expect(screen.getByText(/哈希 abc123/)).toBeTruthy();
		fireEvent.click(open);
		await waitFor(()=>expect(calls.length).toBe(1));
		const frame=await screen.findByTitle("任务应用");
		// 只给脚本，绝不给同源：页面拿不到会话、存储或 token。
		expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
		expect(frame.getAttribute("src")).toContain("ticket=one-shot");
		fireEvent.click(screen.getByLabelText("关闭应用"));
		expect(screen.queryByTitle("任务应用")).toBeNull();
	});

	test("历史版本可列出并回退，回退后当前版本变成旧版",async()=>{
		render(<TaskPanel board={board({hash:"abc123",at:"2026-01-01T00:00:00Z",size:2048})} sessionFile="/s.jsonl" close={()=>{}}/>);
		fireEvent.click(document.querySelector<HTMLButtonElement>(".expand-card-toggle")!);
		fireEvent.click(await screen.findByText("历史版本"));
		await waitFor(()=>expect(calls.some(call=>call.kind==="versions")).toBe(true));
		expect(await screen.findByText("回退到此版")).toBeTruthy();
		fireEvent.click(screen.getByText("回退到此版"));
		await waitFor(()=>expect(calls.some(call=>call.kind==="revert")).toBe(true));
		const revert=calls.find(call=>call.kind==="revert");
		expect(revert?.payload).toMatchObject({taskId:"T01",hash:"old111"});
	});

	test("没有应用的任务不显示入口",async()=>{
		render(<TaskPanel board={board()} sessionFile="/s.jsonl" close={()=>{}}/>);
		fireEvent.click(document.querySelector<HTMLButtonElement>(".expand-card-toggle")!);
		expect(screen.queryByText("打开应用")).toBeNull();
	});

	test("打不开时给出原因，而不是空白",async()=>{
		fail=true;
		render(<TaskPanel board={board({hash:"abc123",at:"2026-01-01T00:00:00Z",size:2048})} sessionFile="/s.jsonl" close={()=>{}}/>);
		fireEvent.click(document.querySelector<HTMLButtonElement>(".expand-card-toggle")!);
		fireEvent.click(await screen.findByText("打开应用"));
		expect(await screen.findByRole("alert")).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toContain("还没有应用");
	});
});
