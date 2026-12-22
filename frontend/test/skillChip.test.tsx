// A referenced Skill renders as a chip with its name; the injected body never lands in the bubble.
import {cleanup,fireEvent,render} from "@testing-library/react";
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
test("图片缩放/转码备注不显示在用户气泡里，模型仍收得到原文", () => {
  const raw = "看看这个\n\n[Image: original 1260x2800, displayed at 900x2000. Multiply coordinates by 1.40 to map to original image.]";
  const parsed = parseSkills(raw);
  expect(parsed.text).toBe("看看这个");
  const onlyImageNote = parseSkills("[Image: original 10x10, displayed at 8x8. Multiply coordinates by 1.25 to map to original image.]");
  expect(onlyImageNote.text).toBe("");
  const converted = parseSkills("看图\n\n[Image converted from image/bmp to image/png.]");
  expect(converted.text).toBe("看图");
  const omitted = parseSkills("[Image omitted: could not be resized below the inline image size limit.]");
  expect(omitted.text).toContain("Image omitted");
  const [item] = historyToItems({historyId:"h", timestamp:"2026-01-01T00:00:00Z", kind:"user", text:raw});
  expect(item?.kind === "user" && item.text).toBe("看看这个");
});
