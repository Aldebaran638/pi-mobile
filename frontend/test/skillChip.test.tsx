// A referenced Skill renders as a chip with its name; the injected body never lands in the bubble.
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,describe,expect,test,vi} from "vitest";
import {historyToItems,parseSkills} from "../src/domain/chatModel";

vi.mock("../src/store/runtime",()=>({api:{fileUrl:()=>""}}));

const {UserMessage}=await import("../src/components/chat/ChatCards");

const body="正文第一段\n\n正文第二段";
const raw=`<skill name="minimalist-frontend-ui" location="/skills/minimalist/SKILL.md">\n指的是相对路径。\n\n${body}\n</skill>\n\n把侧栏收起来`;

afterEach(cleanup);

describe("skill chip",()=>{
	test("解析出技能块与用户自己写的话",()=>{
		const parsed=parseSkills(raw);
		expect(parsed.skills).toHaveLength(1);
		expect(parsed.skills[0]?.name).toBe("minimalist-frontend-ui");
		expect(parsed.skills[0]?.location).toBe("/skills/minimalist/SKILL.md");
		expect(parsed.text).toBe("把侧栏收起来");
	});

	test("整条都是技能时也不留一坨正文",()=>{
		const parsed=parseSkills(`<skill name="a" location="/a/SKILL.md">\n${body}\n</skill>`);
		expect(parsed.text).toBe("");
		expect(parsed.skills).toHaveLength(1);
	});

	test("气泡里只出现名称与用户的话，看不到原始标记",()=>{
		const parsed=parseSkills(raw);
		const {container}=render(<UserMessage sessionFile="/s.jsonl"
			item={{id:"u1",kind:"user",text:parsed.text,images:[],skills:parsed.skills,raw}}/>);
		const text=container.textContent??"";
		expect(text).toContain("minimalist-frontend-ui");
		expect(text).toContain("把侧栏收起来");
		expect(text).not.toContain("<skill");
		expect(text).not.toContain("正文第二段");
	});

	test("点开 chip 是只读浮层，× 可关",()=>{
		const parsed=parseSkills(raw);
		const {container,getByLabelText,queryByRole,getByRole}=render(<UserMessage sessionFile="/s.jsonl"
			item={{id:"u3",kind:"user",text:parsed.text,images:[],skills:parsed.skills,raw}}/>);
		expect(queryByRole("dialog")).toBeNull();
		fireEvent.click(container.querySelector(".skill-chip")!);
		const dialog=getByRole("dialog");
		expect(dialog.textContent).toContain("正文第二段");
		expect(dialog.textContent).toContain("/skills/minimalist/SKILL.md");
		// Nothing is sent while reading it.
		fireEvent.click(getByLabelText("关闭技能正文"));
		expect(queryByRole("dialog")).toBeNull();
	});

	test("历史消息走同一条路，也渲染成 chip",()=>{
		// 历史项进来时还是原始文本，渲染前必须过同一层解析。
		const [item]=historyToItems({kind:"user",historyId:"h1",timestamp:"2026-01-01T00:00:00Z",text:raw,images:[]} as never);
		expect(item?.kind).toBe("user");
		if(item?.kind!=="user")throw new Error("应当是用户消息");
		expect(item.skills?.map(skill=>skill.name)).toEqual(["minimalist-frontend-ui"]);
		expect(item.text).toBe("把侧栏收起来");
		const {container}=render(<UserMessage sessionFile="/s.jsonl" item={item}/>);
		expect(container.querySelectorAll(".skill-chip")).toHaveLength(1);
		expect(container.textContent).not.toContain("<skill");
	});

	test("多条技能各一个 chip",()=>{
		const parsed=parseSkills(`<skill name="one" location="/1/SKILL.md">\nbody\n</skill>\n\n<skill name="two" location="/2/SKILL.md">\nbody\n</skill>\n\n一起看`);
		const {container}=render(<UserMessage sessionFile="/s.jsonl"
			item={{id:"u2",kind:"user",text:parsed.text,images:[],skills:parsed.skills,raw:"x"}}/>);
		expect(container.querySelectorAll(".skill-chip")).toHaveLength(2);
	});
});