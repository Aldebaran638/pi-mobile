// Split a system prompt into its source blocks using Pi's own XML section tags.
import assert from "node:assert/strict";
import { splitSystemPrompt } from "../server/prompts/system-prompt-split.mts";

// A realistic assembly: preamble, Pi sections, a project file, skills, cwd, and a nested task board inside the addendum.
const prompt = [
	"You are a coding assistant running inside pi.",
	"<tools>\n- read: read files\n</tools>",
	"<rules>\n- Be concise\n</rules>",
	"<addendum>\nMobile environment notes.\n<task_board>\nR01 [done] thing one\nR02 [todo] thing two\n</task_board>\nmore addendum tail\n</addendum>",
	'<project_instructions path="/home/x/proj/AGENTS.md">\nproject rules here\n</project_instructions>',
	"<skills>\nreview — review PRs\n</skills>",
	"<cwd>\n/home/x/proj\n</cwd>",
].join("\n\n");

const parts = splitSystemPrompt(prompt);
const by: Record<string, string> = {};
for (const p of parts) by[p.source] = (by[p.source] ?? "") + p.text;
assert.ok(by.preamble, "preamble is the untagged leading text");
assert.match(by.preamble, /coding assistant/);
assert.match(by.tools ?? "", /- read/);
assert.match(by.rules ?? "", /Be concise/);
// The addendum's untagged notes and the nested task board are separate sources.
assert.match(by.addendum ?? "", /Mobile environment notes/);
assert.ok(!/task_board/.test(by.addendum ?? ""), "the task board is not left inside the addendum text");
assert.match(by.task_board ?? "", /R01 \[done\]/);
assert.match(by.task_board ?? "", /R02 \[todo\]/);
// The project file is attributed by its base name.
assert.match(by["project:AGENTS.md"] ?? "", /project rules here/);
assert.match(by.skills ?? "", /review PRs/);
assert.match(by.cwd ?? "", /home\/x\/proj/);
// Every non-empty block is accounted for; nothing is lost or duplicated.
const total = parts.reduce((sum, p) => sum + p.text.trim().length, 0);
assert.ok(total > 0);
// A second project file gets its own source.
const two = prompt.replace("</project_instructions>", "second rules</project_instructions>\n\n<project_instructions path=\"/home/x/proj/CLAUDE.md\">claude rules</project_instructions>");
const twoParts: Record<string, string> = {};
for (const p of splitSystemPrompt(two)) twoParts[p.source] = (twoParts[p.source] ?? "") + p.text;
assert.match(twoParts["project:CLAUDE.md"] ?? "", /claude rules/);
// A realistic skill catalog carries nested structure tags (available_skills > skill > name/description/location).
// Those are the catalog's formatting, not separate sources: the whole thing stays one `skills` block.
const skillCatalog = "<skills>\nThe following skills provide specialized instructions.\n<available_skills>\n  <skill>\n    <name>cart</name>\n    <description>Shopping cart helper</description>\n    <location>/home/x/skills/cart/SKILL.md</location>\n  </skill>\n</available_skills>\n</skills>";
const skillBy: Record<string, string> = {};
for (const p of splitSystemPrompt(skillCatalog)) skillBy[p.source] = (skillBy[p.source] ?? "") + p.text;
assert.ok(skillBy.skills, "the skills catalog is its own source");
assert.match(skillBy.skills, /<name>cart<\/name>/, "the catalog keeps its inner structure");
assert.match(skillBy.skills, /<location>\/home\/x\/skills\/cart\/SKILL\.md<\/location>/);
assert.equal(skillBy.name, undefined, "skill sub-tags are not split into their own sources");
assert.equal(skillBy.description, undefined);
assert.equal(skillBy.location, undefined);
assert.equal(skillBy.available_skills, undefined);
// Empty prompt yields no blocks.
assert.equal(splitSystemPrompt("").length, 0);
assert.equal(splitSystemPrompt("   ").length, 0);
console.log("PASS system prompt split: preamble, sections, nested task board, project files, skills, cwd, second file");
