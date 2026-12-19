// Groups work for the session inbox under the requirement it belongs to.
import type {Task} from "./taskBoard";

export type InboxGroup = { key: string; label: string; rows: Task[] };

/** A task belongs to its top-level ancestor; a cycle or a missing parent falls back to its own row. */
function rootOf(row: Task, byId: Map<string, Task>): Task {
	const seen = new Set<string>();
	let current = row;
	while (current.parent) {
		if (seen.has(current.id)) return row;
		seen.add(current.id);
		const parent = byId.get(current.parent);
		if (!parent) return current;
		current = parent;
	}
	return current;
}

/** One group per requirement, in board order; rows keep their order inside the group. */
export function groupByRequirement(rows: readonly Task[], project: readonly Task[]): InboxGroup[] {
	const byId = new Map(project.map((row) => [row.id, row]));
	const groups = new Map<string, InboxGroup>();
	for (const row of rows) {
		const root = rootOf(row, byId);
		const group = groups.get(root.id) ?? { key: root.id, label: `${root.id} · ${root.text}`, rows: [] };
		group.rows.push(row);
		groups.set(root.id, group);
	}
	return [...groups.values()];
}
