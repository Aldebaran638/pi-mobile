// 清单管理是低频动作的二级页：导入、导出、历史任务书与迁移待复核都收在这里，不再占首屏。
import type {TaskBoard} from "../../domain/taskBoard";
import {Icon} from "../common/Icon";
import {TaskBookView} from "../tasks/TaskBookView";

export function TaskManage({board,exportMarkdown,importList}:{board:TaskBoard;exportMarkdown:()=>void;importList:()=>void}){
  const book=board.book;
  return <div className="task-arch-scroll">
    <div className="task-arch">
      <button type="button" className="task-manage-line" onClick={importList}><Icon slot="ui.doc" size={16}/><span>导入项目清单</span></button>
      <button type="button" className="task-manage-line" onClick={exportMarkdown}><Icon slot="ui.download" size={16}/><span>导出 Markdown</span></button>
    </div>
    {book&&<details className="book-history task-manage-book"><summary>历史任务书 · {book.id} v{book.version}（仅供查看）</summary>
      <TaskBookView book={book}/>
    </details>}
    {!!board.review?.length&&<details className="task-manage-book"><summary>迁移待复核 · {board.review.length} 项</summary>
      {board.review.map(row=><p key={row.id}><b>{row.id}</b> · {row.reason}<br/><small>{row.status&&`旧文档：${row.status} · `}{row.original}</small></p>)}
    </details>}
  </div>;
}