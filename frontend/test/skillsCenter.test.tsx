// Skill 管理中心：目录只读、正文单独读、新建/导入/复制/删除/恢复/启停各走一次动作，写完刷新目录。
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";

const catalog={
	skills:{
		user:[{name:"review",description:"审阅改动",hidden:true,file:"/a/skills/review/SKILL.md"}],
		project:[{name:"deploy",description:"部署",hidden:true,file:"/b/.pi/skills/deploy/SKILL.md"}],
	},
	trash:[{key:"2026-01-01__project__old",name:"old",scope:"project",at:"2026-01-01T00:00:00Z"}],
	disabled:[{scope:"user",name:"paused"}],
	history:[{at:"2026-01-02T00:00:00Z",scope:"user",name:"renamed",actor:"user",before:"",after:"---\n---\n新正文"}],
};
let writeCalls:{action:string;[k:string]:unknown}[]=[];
vi.mock("../src/store/runtime",()=>({
	api:{
		skillCatalog:async()=>structuredClone(catalog),
		skillWrite:async(payload:{action:string;[k:string]:unknown})=>{writeCalls.push(payload);return structuredClone(catalog);},
		skillBody:async(_scope:string,name:string)=>({scope:"user",name,description:"x",body:"正文内容",file:"/f/SKILL.md"}),
	},
}));
vi.mock("../src/store/stores",()=>({notify:vi.fn()}));

const {default:Skills}=await import("../src/screens/Skills");
const {notify}=await import("../src/store/stores");

afterEach(()=>{cleanup();writeCalls=[];});

describe("skill center screen",()=>{
	test("lists personal Skills only and never the project scope",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("review")).toBeTruthy());
		// The app page has no project identity: a project Skill must not appear here at all.
		expect(screen.queryByText("deploy")).toBeNull();
		fireEvent.click(screen.getByRole("button",{name:"页面说明"}));
		expect(screen.getByText(/这里只管个人 Skill/)).toBeTruthy();
		expect(screen.getByText("不自动调用")).toBeTruthy();
		// The catalog never carries a body; only the name/description show before an explicit read.
		expect(screen.queryByText("正文内容")).toBeNull();
	});
	test("reading a body is its own action and shows the text",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("review")).toBeTruthy());
		within(screen.getByText("review").closest("li")!).getByText("读正文").click();
		await waitFor(()=>expect(screen.getByText("正文内容")).toBeTruthy());
		expect(document.querySelector(".skill-form .doc-viewer")).toBeTruthy();
		expect(screen.getByRole("button",{name:"源码"})).toBeTruthy();
		expect(screen.getByRole("button",{name:"全屏"})).toBeTruthy();
	});
	test("new skill saves with an edit action",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("review")).toBeTruthy());
		screen.getAllByText("新建 Skill")[0]!.click();
		await waitFor(()=>expect(screen.getByLabelText("Skill 名")).toBeTruthy());
		// 字段壳纵向满宽，长正文由底座 DocumentEditor 承载，不裸写 textarea。
		expect(screen.getByLabelText("Skill 名").closest(".form-field")).toBeTruthy();
		expect(screen.getByLabelText("说明").closest(".form-field")).toBeTruthy();
		const body=screen.getByLabelText("Skill 正文") as HTMLTextAreaElement;
		expect(body.classList.contains("text-area")).toBe(true);
		expect(document.querySelector(".skill-form .doc-editor")).toBeTruthy();
		fireEvent.change(screen.getByLabelText("Skill 名"),{target:{value:"brand-new"}});
		fireEvent.change(screen.getByLabelText("说明"),{target:{value:"新说明"}});
		fireEvent.change(body,{target:{value:"长正文"}});
		screen.getByRole("button",{name:"保存"}).click();
		await waitFor(()=>expect(writeCalls.some(c=>c.action==="edit"&&c.name==="brand-new"&&c.body==="长正文")).toBeTruthy());
	});
	test("editing an existing skill loads its body into the base DocumentEditor",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("review")).toBeTruthy());
		within(screen.getByText("review").closest("li")!).getByText("编辑").click();
		await waitFor(()=>expect((screen.getByLabelText("Skill 正文") as HTMLTextAreaElement).value).toBe("正文内容"));
		expect(screen.getByText("编辑 Skill")).toBeTruthy();
		expect(document.querySelector(".skill-form .doc-editor")).toBeTruthy();
	});
	test("delete moves to trash and restore brings it back",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("review")).toBeTruthy());
		within(screen.getByText("review").closest("li")!).getByText("删除").click();
		await waitFor(()=>expect(writeCalls.some(c=>c.action==="trash"&&c.name==="review")).toBeTruthy());
		await waitFor(()=>expect(screen.getByText("old")).toBeTruthy());
		within(screen.getByText("old").closest("li")!).getByText("恢复").click();
		await waitFor(()=>expect(writeCalls.some(c=>c.action==="restore"&&(c.key as string).endsWith("old"))).toBeTruthy());
	});
	test("a disabled skill re-enables",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("paused")).toBeTruthy());
		within(screen.getByText("paused").closest("li")!).getByRole("switch",{name:"paused 启用"}).click();
		await waitFor(()=>expect(writeCalls.some(c=>c.action==="enable"&&c.name==="paused"&&c.enabled===true)).toBeTruthy());
	});
	test("import takes a source dir",async()=>{
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("review")).toBeTruthy());
		screen.getAllByText("导入")[0]!.click();
		await waitFor(()=>expect(screen.getByLabelText("导入名")).toBeTruthy());
		fireEvent.change(screen.getByLabelText("导入名"),{target:{value:"ext"}});
		fireEvent.change(screen.getByLabelText("来源目录"),{target:{value:"/src/ext"}});
		const form=screen.getByLabelText("导入名").closest(".skill-form")! as HTMLElement;
		within(form).getByRole("button",{name:"导入"}).click();
		await waitFor(()=>expect(writeCalls.some(c=>c.action==="import"&&c.name==="ext"&&c.sourceDir==="/src/ext")).toBeTruthy());
	});
	test("an error from the server is surfaced",async()=>{
		const api=(await import("../src/store/runtime")).api;
		const spy=vi.spyOn(api,"skillWrite").mockRejectedValueOnce(new Error("已经有同名 Skill：old，先改名再恢复"));
		render(<Skills/>);
		await waitFor(()=>expect(screen.getByText("old")).toBeTruthy());
		within(screen.getByText("old").closest("li")!).getByText("恢复").click();
		await waitFor(()=>expect(notify).toHaveBeenCalledWith("已经有同名 Skill：old，先改名再恢复"));
		spy.mockRestore();
	});
});
