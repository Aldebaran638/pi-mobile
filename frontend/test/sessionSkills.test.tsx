// 会话 Skill 页：按目录列出项目与个人 Skill，同名标出生效者；操作都落到该行自己的作用域。
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const calls:{kind:string;payload:unknown;cwd?:string}[]=[];
const view={
	tools:[],extensions:[],handlers:[],errors:[],warnings:[],events:[],
	skills:{
		skills:[
			{name:"dup",description:"项目版说明",filePath:"/w/.pi/skills/dup/SKILL.md",scope:"project",source:"local",hidden:false,disabled:true,attachments:[{folder:"references",files:["a.md"]}],covers:["/a/skills/dup/SKILL.md"]},
			{name:"dup",description:"个人版说明",filePath:"/a/skills/dup/SKILL.md",scope:"user",source:"local",hidden:false,disabled:true,attachments:[],coveredBy:"/w/.pi/skills/dup/SKILL.md"},
			{name:"frompackage",description:"扩展包里的",filePath:"/pkg/skills/frompackage/SKILL.md",scope:"package",source:"pkg",hidden:false,attachments:[]},
		],
		diagnostics:[],disabled:["dup"],metadataOnly:true,
	},
};
vi.mock("../src/store/runtime",()=>({
	api:{
		sessionTools:async()=>structuredClone(view),
		sessionSkillDisabled:async(payload:unknown)=>{calls.push({kind:"disable",payload});return structuredClone(view);},
		sessionSkillRead:async(payload:{name:string;file?:string})=>{calls.push({kind:"read",payload});return {scope:"user",name:payload.name,description:"x",body:"旧正文",file:payload.file??"/a/skills/dup/SKILL.md"};},
		sessionSkillBody:async(payload:unknown)=>{calls.push({kind:"save",payload});return structuredClone(view);},
		sessionSkillTrash:async(payload:unknown)=>{calls.push({kind:"trash",payload});return structuredClone(view);},
		skillWrite:async(payload:unknown,cwd?:string)=>{calls.push({kind:"project-disable",payload,cwd});return {skills:{user:[],project:[]},trash:[],disabled:[],history:[]};},
	},
}));
vi.mock("../src/store/stores",()=>({notify:vi.fn(),useChatStore:Object.assign(()=>undefined,{getState:()=>({})})}));

const {default:SessionSkills}=await import("../src/screens/SessionSkills");

afterEach(()=>{cleanup();calls.length=0;});

describe("session skills",()=>{
	test("同名两行都在，标明谁生效、谁被覆盖",async()=>{
		render(<SessionSkills sessionFile="/s.jsonl"/>);
		expect(await screen.findByText("项目版说明")).toBeTruthy();
		expect(screen.getByText("个人版说明")).toBeTruthy();
		expect(screen.getByText("被同名覆盖")).toBeTruthy();
		expect(screen.getByText(/覆盖 1 个同名/)).toBeTruthy();
		expect(screen.getByText(/references：a\.md/)).toBeTruthy();
	});

	test("在项目里停用与在本会话停用是两个动作",async()=>{
		render(<SessionSkills sessionFile="/s.jsonl"/>);
		await screen.findByText("项目版说明");
		// Only the project row offers the project-wide action.
		const projectButtons=screen.getAllByText("在项目里停用");
		expect(projectButtons.length).toBe(1);
		fireEvent.click(projectButtons[0]!);
		await waitFor(()=>expect(calls.length).toBe(1));
		expect(calls[0]).toMatchObject({kind:"project-disable",payload:{action:"enable",scope:"project",name:"dup",enabled:false}});
	});

	test("停用只改本会话的名单",async()=>{
		render(<SessionSkills sessionFile="/s.jsonl"/>);
		await screen.findByText("项目版说明");
		// dup 已在本会话停用，按钮是「启用」，点了就从名单里移除。
		fireEvent.click(screen.getAllByText("本会话启用")[0]!);
		await waitFor(()=>expect(calls.length).toBe(1));
		expect(calls[0]).toMatchObject({kind:"disable",payload:{sessionFile:"/s.jsonl",disabled:[]}});
	});

	test("改正文按那一行的文件读，保存也带上文件",async()=>{
		render(<SessionSkills sessionFile="/s.jsonl"/>);
		await screen.findByText("个人版说明");
		fireEvent.click(screen.getAllByText("改正文")[1]!);
		const box=await screen.findByLabelText("Skill 正文") as HTMLTextAreaElement;
		expect(box.value).toBe("旧正文");
		expect(calls[0]).toMatchObject({kind:"read",payload:{name:"dup",file:"/a/skills/dup/SKILL.md"}});
		fireEvent.change(box,{target:{value:"新正文"}});
		fireEvent.click(screen.getByText("保存"));
		await waitFor(()=>expect(calls.some(call=>call.kind==="save")).toBe(true));
		const saved=calls.find(call=>call.kind==="save");
		expect(saved?.payload).toMatchObject({name:"dup",file:"/a/skills/dup/SKILL.md",body:"新正文"});
	});

	test("删除落到该行作用域，扩展包来源不给删",async()=>{
		render(<SessionSkills sessionFile="/s.jsonl"/>);
		await screen.findByText("个人版说明");
		fireEvent.click(screen.getAllByText("删除")[1]!);
		await waitFor(()=>expect(calls.length).toBe(1));
		expect(calls[0]).toMatchObject({kind:"trash",payload:{name:"dup",file:"/a/skills/dup/SKILL.md"}});
		const buttons=screen.getAllByText("删除") as HTMLButtonElement[];
		expect(buttons[2]!.disabled).toBe(true);
	});
});