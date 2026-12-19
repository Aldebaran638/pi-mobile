// Project the two legacy snapshots into one tree without advancing the session during handoff.
import { protectedGroup, type Requirements, validateTree } from "./task-edit.mts";
import type { History } from "./task-history.mts";

// Reviewed split IDs from the original Pi Mobile plan, not positions in its flat list.
const splits = new Map([
	["U282924", ["U123304", "U998900", "U151592", "U496454", "U250298", "U849195"]],
	["U496454", ["U198796", "U720314", "U108774", "U654990"]],
]);

export function mergeTasks(project: Requirements, steps: Requirements, removed: string[], history: History[]) {
	validateTree(project);
	validateTree(steps);
	const used = new Set([...project.map(row => row.id), ...removed]);
	const ids = new Map<string, string>();
	let serial = 0;
	for (const { id } of steps) {
		let next = id;
		while (used.has(next) || (next !== id && steps.some(row => row.id === next))) next = `M${String(++serial).padStart(2, "0")}`;
		used.add(next);
		ids.set(id, next);
	}
	const migrated = steps.map(row => ({
		...row, id: ids.get(row.id)!, group: "未归类",
		...(row.parent ? { parent: ids.get(row.parent)! } : {}),
		...(row.depends ? { depends: row.depends.map(id => ids.get(id)!) } : {}),
	}));
	const rows = [...project, ...migrated];
	const byId = new Map(rows.map(row => [row.id, row]));
	const original = migrated.map(row => ({ ...row }));
	const plan = migrated.find(row => row.id === "U282924" && row.text.startsWith("新版施工：核实基线"));
	if (plan) plan.group = "新版施工";
	for (const row of migrated) {
		if (row.parent || row.depends?.length) continue;
		const reference = /^(S04) · (?:0[1-9]|1[0-2]) /.exec(row.text)?.[1];
		const target = reference && project.find(item => item.id === reference);
		if (target && !protectedGroup(target.group) && row.status === "done" && !migrated.some(child => child.parent === row.id)) {
			row.parent = target.id;
		} else if (plan) {
			for (const [parent, children] of splits) {
				const owner = byId.get(parent);
				if (children.includes(row.id) && owner && migrated.includes(owner) && !owner.depends?.length &&
					(owner.status !== "done" || row.status === "done")) row.parent = parent;
			}
		}
	}
	for (const row of migrated) {
		let root = row;
		for (let depth = 0; root.parent && depth < rows.length; depth++) root = byId.get(root.parent)!;
		row.group = root.group;
	}
	// Inferred links must not prevent older branches with custom dependencies from opening.
	try {
		validateTree(rows);
	} catch {
		rows.splice(project.length, migrated.length, ...original);
		validateTree(rows);
	}
	for (const event of history) {
		if (event.list !== "steps") continue;
		event.list = "project";
		event.id = ids.get(event.id) ?? event.id;
	}
	return { rows, migrated: rows.slice(project.length) };
}
