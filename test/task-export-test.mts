// The Markdown export keeps parents before children and never loses a row.
import assert from "node:assert/strict";
import { exportMarkdown } from "../server/tasks/task-export.mts";

const row = (id: string, text: string, status: string, extra = {}) => ({ id, group: "G", text, status, ...extra });

const rows = [
	row("A", "阶段", "active"),
	row("A1", "子项", "done", { parent: "A", result: "已核对", next: "继续" }),
	row("A1a", "孙项", "blocked", { parent: "A1", depends: ["A1"] }),
	row("B", "另一项", "pending"),
	row("C", "孤儿", "pending", { parent: "missing" }),
];

const markdown = exportMarkdown(rows, undefined, new Date("2026-12-16T00:00:00Z"));
const order = markdown
	.split("\n")
	.map((line) => line.trim().match(/^- \[[ x~!]\] ([A-Z]\w*) /)?.[1])
	.filter(Boolean);
assert.deepEqual(order, ["A", "A1", "A1a", "B", "C"], "parents come before children, orphans still appear");
assert.match(markdown, /- \[~\] A 阶段/);
assert.match(markdown, /- \[x\] A1 子项/);
assert.match(markdown, /- \[!\] A1a 孙项/);
assert.match(markdown, /结果：已核对/);
assert.match(markdown, /下一步：继续/);
assert.match(markdown, /依赖：A1/);
assert.match(markdown, /共 5 项/);
// A cycle cannot be walked from the root, so it is listed instead of silently dropped.
const cycle = exportMarkdown(
	[row("X", "甲", "pending", { parent: "Y" }), row("Y", "乙", "pending", { parent: "X" })],
	undefined,
	new Date("2026-12-16T00:00:00Z"),
);
assert.match(cycle, /未归类/);
assert.match(cycle, /X 甲/);
assert.match(cycle, /Y 乙/);

const withBook = exportMarkdown(rows, {
	id: "B12345", version: 2, status: "approved", tasks: [],
	draft: { requirement: "A", title: "示例", purpose: "p", outcome: "o", current: "c", scope: [], outOfScope: [], risks: [], permissions: [], acceptance: [{ id: "A1", text: "可核对", check: "刷新后仍可继续" }], breakdown: [] },
});
assert.match(withBook, /任务书 B12345 v2 · 已批准/);
assert.match(withBook, /如何核对：刷新后仍可继续/);
console.log("PASS export markdown keeps the tree order, orphans, evidence and the latest book");
