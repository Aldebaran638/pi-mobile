// Flow view nodes: one box per task, laid out top to bottom by dependency depth. The state is drawn on
// the node itself with the same dot the task list uses, so "done"/"blocked" never rely on a word.
import {useEffect,useRef,useState} from "react";
import {layoutDown, type DependencyGraph} from "../../domain/taskGraph";
import type {Task} from "../../domain/taskBoard";
import {Icon} from "../common/Icon";

const STATE_LABEL: Record<Task["status"], string> = { pending: "待办", active: "进行中", done: "已完成", blocked: "阻塞" };

interface Wire { x1: number; y1: number; x2: number; y2: number }

export function TaskFlow({graph, rows, onOpen}: {graph: DependencyGraph; rows: Task[]; onOpen?: (id: string) => void}) {
	const byId = new Map(rows.map(row => [row.id, row]));
	const box = useRef<HTMLDivElement>(null);
	const nodes = useRef(new Map<string, HTMLButtonElement>());
	const [wires, setWires] = useState<Wire[]>([]);
	// 连线要跟着布局走：量出节点的真实位置再画，窗口变化与字体加载后重算。
	useEffect(() => {
		const measure = () => {
			const base = box.current;
			if (!base) return;
			const frame = base.getBoundingClientRect();
			const next: Wire[] = [];
			for (const edge of graph.edges) {
				const from = nodes.current.get(edge.from);
				const to = nodes.current.get(edge.to);
				if (!from || !to) continue;
				const a = from.getBoundingClientRect();
				const b = to.getBoundingClientRect();
				// 坐标相对内容容器（不是滚动容器），这样线在上面也画得出来。
				next.push({ x1: a.left - frame.left + a.width / 2, y1: a.bottom - frame.top,
					x2: b.left - frame.left + b.width / 2, y2: b.top - frame.top });
			}
			setWires(next);
		};
		// 首帧的尺寸还不稳定（字体、面板入场动画），再量两次把线画到正确位置。
		measure();
		const frame = requestAnimationFrame(measure);
		const settle = setTimeout(measure, 220);
		const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
		if (observer && box.current) observer.observe(box.current);
		window.addEventListener("resize", measure);
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(settle);
			observer?.disconnect();
			window.removeEventListener("resize", measure);
		};
	}, [graph]);
	return <div className="task-flow-scroll">
		<div className="task-flow" role="list" aria-label="任务流程图" ref={box}>
		{/* 线只表示前置依赖：父子层级不画。放在内容层里，滚动到下面也画得出来。 */}
		<svg className="task-flow-wires" aria-hidden>
			{wires.map((wire, index) => <path key={index} d={`M ${wire.x1} ${wire.y1} L ${wire.x1} ${(wire.y1 + wire.y2) / 2} L ${wire.x2} ${(wire.y1 + wire.y2) / 2} L ${wire.x2} ${wire.y2}`}/>)}
		</svg>
		{layoutDown(graph).map((tier, layer) => <div className="task-flow-tier" key={layer} role="listitem">
			{tier.map(node => {
				const row = byId.get(node.id);
				if (!row) return null;
				return <button type="button" key={node.id} className="task-flow-node" data-state={row.status}
					ref={element => { if (element) nodes.current.set(node.id, element); else nodes.current.delete(node.id); }}
					title={`${STATE_LABEL[row.status]} · ${row.id}`} onClick={() => onOpen?.(row.id)}>
					{/* 与任务面板同一个状态点：颜色即状态，文字只是名称。 */}
					<span className="task-dot" data-state={row.status} aria-hidden/>
					<span className="task-flow-text">{row.text}</span>
					{!!row.depends?.length&&<Icon slot="ui.ports" size={12}/>}
				</button>;
			})}
		</div>)}
		</div>
	</div>;
}