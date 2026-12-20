// The dependency graph of a task board: edges come only from `depends` (A must finish before B).
// Parent/child nesting is structure, not order, so it never draws a line.
import type {Task} from "./taskBoard";

export interface DependencyEdge {
	/** The prerequisite: this task must be done first. */
	from: string;
	/** The dependent: it waits for `from`. */
	to: string;
}

export interface DependencyNode {
	id: string;
	/** 0 for tasks nobody blocks on them; otherwise one below its deepest prerequisite. */
	layer: number;
}

export interface DependencyGraph {
	nodes: DependencyNode[];
	edges: DependencyEdge[];
	layerCount: number;
	/** Ids that form a cycle; a valid board has none, but a damaged one must not hang the layout. */
	cycles: string[];
}

/**
 * Build the graph from `depends` only. A prerequisite outside the given rows (archived, deleted or
 * unknown) is dropped instead of inventing a node for it.
 */
export function dependencyGraph(rows: Task[]): DependencyGraph {
	const byId = new Map(rows.map(row => [row.id, row]));
	const edges: DependencyEdge[] = [];
	for (const row of rows) {
		for (const dep of row.depends ?? []) {
			if (dep === row.id || !byId.has(dep)) continue;
			edges.push({ from: dep, to: row.id });
		}
	}
	const outgoing = new Map<string, string[]>();
	for (const edge of edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);

	const layers = new Map<string, number>();
	const cycles = new Set<string>();
	const visiting = new Set<string>();
	// Depth-first with a visiting set: a back edge means a cycle, which gets reported rather than looping.
	const place = (id: string): number => {
		const known = layers.get(id);
		if (known !== undefined) return known;
		if (visiting.has(id)) {
			cycles.add(id);
			return 0;
		}
		visiting.add(id);
		let layer = 0;
		for (const dep of byId.get(id)?.depends ?? []) {
			if (!byId.has(dep) || dep === id) continue;
			layer = Math.max(layer, place(dep) + 1);
		}
		visiting.delete(id);
		layers.set(id, layer);
		return layer;
	};
	for (const row of rows) place(row.id);

	const nodes = rows.map(row => ({ id: row.id, layer: layers.get(row.id) ?? 0 }));
	const layerCount = nodes.reduce((max, node) => Math.max(max, node.layer + 1), 0);
	return { nodes, edges, layerCount, cycles: [...cycles] };
}

/** Nodes grouped top to bottom, each row ordered by the board's own order so the layout stays stable. */
export function layoutDown(graph: DependencyGraph): DependencyNode[][] {
	const tiers: DependencyNode[][] = Array.from({ length: graph.layerCount }, () => []);
	for (const node of graph.nodes) tiers[node.layer]?.push(node);
	return tiers;
}