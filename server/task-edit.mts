// One operation changes one list. Both phone and model use the same validation and ordering rules.
import { randomInt } from "node:crypto";
import { type Static, Type } from "typebox";

export const Status = Type.Union([
	Type.Literal("pending"),
	Type.Literal("active"),
	Type.Literal("done"),
	Type.Literal("blocked"),
]);
export const Text = Type.String({ minLength: 1, maxLength: 512, pattern: "\\S" });
export const Id = Type.String({ pattern: "^[A-Z][0-9]{2,}$" });
// A proof is a screenshot or file the user can open later, so an acceptance row binds to real evidence.
const Proof = Type.String({ minLength: 1, maxLength: 2048, pattern: "^(https?://|/|uploads/)" });
export const Notes = { result: Type.Optional(Text), next: Type.Optional(Text), proof: Type.Optional(Proof) };
export const Links = { parent: Type.Optional(Id), depends: Type.Optional(Type.Array(Id, { maxItems: 32, uniqueItems: true })) };
export const Checks = Type.Array(Type.Object({ passed: Type.Boolean(), result: Text, proof: Proof }, { additionalProperties: false }), { minItems: 1, maxItems: 20, description: "One verified result per acceptance criterion, in order. Required to complete approved goals." });
const GoalText = Type.String({ minLength: 1, maxLength: 2048, pattern: "\\S" });
export const Project = Type.Array(Type.Object({ id: Id, group: Text, text: Text, status: Status, ...Notes, ...Links,
	outcome: Type.Optional(GoalText), acceptance: Type.Optional(Type.Array(GoalText, { minItems: 1, maxItems: 20 })), checks: Type.Optional(Checks) }), {
	maxItems: 296,
});
export type Requirements = Static<typeof Project>;
const strict = { additionalProperties: false };
export const TaskEdit = Type.Object(
	{
		list: Type.Literal("project"),
		change: Type.Union([
			Type.Object({ kind: Type.Literal("add"), text: Text, group: Type.Optional(Text), parent: Type.Optional(Id) }, strict),
			Type.Object({ kind: Type.Literal("dependencies"), id: Id, depends: Type.Array(Id, { maxItems: 32, uniqueItems: true }) }, strict),
			Type.Object({ kind: Type.Literal("rename"), id: Id, text: Text }, strict),
			Type.Object({ kind: Type.Literal("status"), id: Id, status: Status, ...Notes, checks: Type.Optional(Checks) }, strict),
			Type.Object({ kind: Type.Literal("delete"), id: Id }, strict),
			// Bulk archive: unrelated history leaves the active tree in one operation, still recorded.
			Type.Object({ kind: Type.Literal("archive"), ids: Type.Array(Id, { minItems: 1, maxItems: 200 }) }, strict),
			Type.Object(
				{ kind: Type.Literal("move"), id: Id, direction: Type.Union([Type.Literal("up"), Type.Literal("down")]) },
				strict,
			),
			Type.Object(
				{ kind: Type.Literal("book-approve"), id: Type.String({ pattern: "^B[A-Z0-9]{5}$" }),
					mode: Type.Union([Type.Literal("plan"), Type.Literal("execute")]),
					model: Type.Optional(Text), thinking: Type.Optional(Text) },
				strict,
			),
			Type.Object(
				{ kind: Type.Literal("split"), id: Id, parts: Type.Array(Text, { minItems: 2, maxItems: 12 }) },
				strict,
			),
		]),
	},
	strict,
);

export function protectedGroup(group: string) {
	return group.includes("需用户明确授权");
}

export function editTasks(rows: Requirements, edit: Static<typeof TaskEdit>, actor: "phone" | "model"): Requirements {
	const { change } = edit;
	const next = rows.slice();
	const create = (group: string, text: string) => {
		let id: string;
		do {
			id = `U${randomInt(100000, 1000000)}`;
		} while (next.some((row) => row.id === id));
		return { id, group, text: text.trim(), status: "pending" as const };
	};
	if (change.kind === "book-approve") throw new Error("任务书由会话处理，不经过单项编辑");
	if (change.kind === "archive") {
		const ids = new Set(change.ids);
		for (const row of rows) {
			if (!ids.has(row.id)) continue;
			const blocker = rows.find(other => !ids.has(other.id) && (other.parent === row.id || other.depends?.includes(row.id)));
			if (blocker) throw new Error(`任务 ${row.id} 仍被 ${blocker.id} 引用，请一并归档`);
		}
		const next = rows.filter(row => !ids.has(row.id));
		if (next.length === rows.length) throw new Error("没有要归档的任务");
		if (next.length > 296) throw new Error("此清单最多 296 项，未保存修改");
		validateTree(next);
		return next;
	}
	if (change.kind === "add") {
		const parent = change.parent ? rows.find(row => row.id === change.parent) : undefined;
		if (change.parent && !parent) throw new Error("未找到上级任务");
		const group = parent?.group ?? change.group ?? "自定义";
		if (
			protectedGroup(group) ||
			(group !== "自定义" && !rows.some((row) => row.group === group))
		) {
			throw new Error("请选择可编辑的已有分组");
		}
		const last = rows.findLastIndex((row) => row.group === group);
		next.splice(last < 0 ? rows.length : last + 1, 0, { ...create(group, change.text), ...(parent ? { parent: parent.id } : {}) });
	} else {
		const index = rows.findIndex((row) => row.id === change.id);
		if (index < 0) throw new Error(`未找到任务 ${change.id}`);
		const item = rows[index];
		if (protectedGroup(item.group) && (actor === "model" || change.kind !== "status")) {
			throw new Error("上线项目只能由用户在 /tasks 中确认");
		}
		switch (change.kind) {
			case "rename":
				next[index] = { ...item, text: change.text.trim() };
				if (item.acceptance && next[index].text !== item.text) {
					delete next[index].checks;
					if (item.status === "done") next[index].status = "pending";
				}
				break;
			case "dependencies":
				next[index] = { ...item, depends: change.depends };
				break;
			case "status":
				if (change.checks && (change.checks.length !== item.acceptance?.length || rows.some(row => row.parent === item.id && row.status !== "done")))
					throw new Error("请先完成子项，再按验收条件逐项提交结果与证据");
				if (item.acceptance && change.status === "done" && (!change.checks || change.checks.some(check => !check.passed)))
					throw new Error("验收未通过或缺少证据，不能完成需求");
				next[index] = {
					...item,
					...(change.checks ? { checks: change.checks } : {}),
					status: change.status,
					...(change.result ? { result: change.result } : {}),
					...(change.next ? { next: change.next } : {}),
					...(change.proof ? { proof: change.proof } : {}),
				};
				if (item.acceptance && !change.checks) delete next[index].checks;
				break;
			case "delete":
				if (rows.some(row => row.parent === item.id || row.depends?.includes(item.id)))
					throw new Error("任务仍有子项或被依赖，不能删除");
				next.splice(index, 1);
				break;
			case "move": {
				const direction = change.direction === "up" ? -1 : 1;
				let target = index + direction;
				while (next[target] && (next[target].group !== item.group || next[target].parent !== item.parent ||
					(!item.parent && (item.status === "done") !== (next[target].status === "done")))) target += direction;
				if (!next[target]) throw new Error("只能在同一分组的同级任务内移动");
				[next[index], next[target]] = [next[target], item];
				break;
			}
			case "split": {
				// Keep the original goal and ID. The new steps are inserted directly underneath it.
				let cursor = index + 1;
				for (const part of change.parts) next.splice(cursor++, 0, { ...create(item.group, part), parent: item.id });
				break;
			}
		}
	}
	const limit = 296;
	if (next.length > limit) throw new Error(`此清单最多 ${limit} 项，未保存修改`);
	validateTree(next);
	return next;
}

export type Append = { text: string; status: Static<typeof Status>; group?: string; parent?: string; result?: string; next?: string };

// Batch append validates once at the end: a done parent may get its children in the same call.
export function appendTasks(rows: Requirements, items: Append[]) {
	const next = rows.slice();
	const create = (group: string) => {
		let id: string;
		do {
			id = `U${randomInt(100000, 1000000)}`;
		} while (next.some((row) => row.id === id));
		return id;
	};
	for (const item of items) {
		const parent = item.parent ? next.find(row => row.id === item.parent) : undefined;
		if (item.parent && !parent) throw new Error(`未找到上级任务 ${item.parent}`);
		const group = parent?.group ?? item.group ?? "自定义";
		if (protectedGroup(group)) throw new Error("请选择可编辑的已有分组");
		const last = next.findLastIndex((row) => row.group === group);
		next.splice(last < 0 ? next.length : last + 1, 0, {
			id: create(group),
			group,
			text: item.text.trim(),
			status: item.status,
			...(parent ? { parent: parent.id } : {}),
			...(item.result ? { result: item.result } : {}),
			...(item.next ? { next: item.next } : {}),
		});
	}
	if (next.length > 296) throw new Error("此清单最多 296 项，未保存修改");
	validateTree(next);
	return next;
}

// A child inherits its ancestors' prerequisites. A parent also waits for each child.
export function validateTree(rows: Requirements) {
	const byId = new Map(rows.map(row => [row.id, row]));
	if (byId.size !== rows.length) throw new Error("任务编号重复");
	const children = new Map<string, string[]>();
	for (const row of rows) {
		if (!row.parent) continue;
		if (byId.get(row.parent)?.group !== row.group) throw new Error("上级任务不存在或不在同一组");
		const ids = children.get(row.parent) ?? [];
		ids.push(row.id);
		children.set(row.parent, ids);
	}
	const visiting = new Set<string>();
	const visited = new Set<string>();
	function visit(id: string) {
		if (visited.has(id)) return;
		if (visiting.has(id)) throw new Error("任务之间存在循环依赖");
		const row = byId.get(id);
		if (!row) throw new Error(`依赖项 ${id} 不存在`);
		visiting.add(id);
		for (const child of children.get(id) ?? []) visit(child);
		for (let node: Requirements[number] | undefined = row; node; node = node.parent ? byId.get(node.parent) : undefined) {
			for (const dep of node.depends ?? []) visit(dep);
		}
		visiting.delete(id);
		visited.add(id);
	}
	for (const row of rows) visit(row.id);
	for (const row of rows) {
		if (row.status !== "done") continue;
		if (row.acceptance && (row.checks?.length !== row.acceptance.length || row.checks.some(check => !check.passed))) throw new Error("需求缺少通过的验收证据");
		if ([...(children.get(row.id) ?? []), ...(row.depends ?? [])].some(id => byId.get(id)?.status !== "done"))
			throw new Error("仍有未完成的子项或依赖，请先调整完成状态");
	}
}

export function available(row: Requirements[number], rows: Requirements) {
	if (rows.some(other => other.parent === row.id && other.status !== "done")) return false;
	for (let node: Requirements[number] | undefined = row; node; ) {
		if (node.status === "blocked" || node.status === "done" || protectedGroup(node.group)) return false;
		if (node.depends?.some(id => !rows.some(other => other.id === id && other.status === "done"))) return false;
		const parent: string | undefined = node.parent;
		node = parent ? rows.find(other => other.id === parent) : undefined;
	}
	return true;
}
