// Flow view nodes: one box per task, laid out top to bottom by dependency depth. The state is drawn on
// the node itself with the same dot the task list uses, so "done"/"blocked" never rely on a word.
import {layoutDown, type DependencyGraph} from "../../domain/taskGraph";
import type {Task} from "../../domain/taskBoard";
import {Icon} from "../common/Icon";

const STATE_LABEL: Record<Task["status"], string> = { pending: "待办", active: "进行中", done: "已完成", blocked: "阻塞" };

export function TaskFlow({graph, rows, onOpen}: {graph: DependencyGraph; rows: Task[]; onOpen?: (id: string) => void}) {
	const byId = new Map(rows.map(row => [row.id, row]));
	return <div className="task-flow" role="list" aria-label="任务流程图">
		{layoutDown(graph).map((tier, layer) => <div className="task-flow-tier" key={layer} role="listitem">
			{tier.map(node => {
				const row = byId.get(node.id);
				if (!row) return null;
				return <button type="button" key={node.id} className="task-flow-node" data-state={row.status}
					title={`${STATE_LABEL[row.status]} · ${row.id}`} onClick={() => onOpen?.(row.id)}>
					{/* 与任务面板同一个状态点：颜色即状态，文字只是名称。 */}
					<span className="task-dot" data-state={row.status} aria-hidden/>
					<span className="task-flow-text">{row.text}</span>
					{!!row.depends?.length&&<Icon slot="ui.ports" size={12}/>}
				</button>;
			})}
		</div>)}
	</div>;
}