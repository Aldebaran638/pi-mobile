// One Markdown export of the unified tree, so the same data leaves the phone without a second source.
import type { Book } from "./task-book.mts";
import type { Requirements } from "./task-edit.mts";

type Row = Requirements[number];

const mark = (row: Row) => (row.status === "done" ? "[x]" : row.status === "active" ? "[~]" : row.status === "blocked" ? "[!]" : "[ ]");

/** Parents before children, each level indented; a row whose parent is missing stays at the top. */
export function exportMarkdown(rows: readonly Row[], book?: Book, at = new Date()): string {
	const ids = new Set(rows.map((row) => row.id));
	const children = new Map<string, Row[]>();
	for (const row of rows) {
		const parent = row.parent && ids.has(row.parent) ? row.parent : "";
		children.set(parent, [...(children.get(parent) ?? []), row]);
	}
	const lines: string[] = [];
	const walk = (parent: string, depth: number) => {
		for (const row of children.get(parent) ?? []) {
			const indent = "  ".repeat(depth);
			lines.push(`${indent}- ${mark(row)} ${row.id} ${row.text}`);
			if (row.result) lines.push(`${indent}  - 结果：${row.result}`);
			if (row.next) lines.push(`${indent}  - 下一步：${row.next}`);
			if (row.depends?.length) lines.push(`${indent}  - 依赖：${row.depends.join("、")}`);
			walk(row.id, depth + 1);
		}
	};
	lines.push(`# Pi Mobile 需求清单`, ``, `导出时间：${at.toISOString()} · 共 ${rows.length} 项`, ``);
	walk("", 0);
	const seen = new Set<string>();
	const collect = (parent: string) => {
		for (const row of children.get(parent) ?? []) {
			seen.add(row.id);
			collect(row.id);
		}
	};
	collect("");
	const orphaned = rows.filter((row) => !seen.has(row.id));
	if (orphaned.length) lines.push("", "## 未归类", "", ...orphaned.map((row) => `- ${mark(row)} ${row.id} ${row.text}`));
	if (book) {
		const { draft } = book;
		lines.push(
			"",
			`## 历史任务书 ${book.id} v${book.version} · ${book.status === "approved" ? "已批准" : "未批准（仅供查看）"}`,
			"",
			`需求 ${draft.requirement} · ${draft.title}`,
			"",
			`**目的** ${draft.purpose}`,
			"",
			`**验收**`,
			...draft.acceptance.map((row) => `- ${row.id} ${row.text} · 如何核对：${row.check}`),
		);
	}
	return `${lines.join("\n").trimEnd()}\n`;
}
