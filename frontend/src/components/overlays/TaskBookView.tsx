// A task book kept for reference. New plans live in the board, so this view never approves anything.
import { useState } from "react";
import type { TaskBook } from "../../domain/taskBoard";
import { Icon } from "../common/Icon";

const verdictText = { met: "已满足", running: "进行中", todo: "未开始", blocked: "未满足" } as const;
const fieldText: Record<string, string> = {
  title: "标题", purpose: "目的", outcome: "预期效果", current: "现状与可行性", scope: "范围",
  outOfScope: "不做", risks: "风险", permissions: "预计权限", acceptance: "验收条件", breakdown: "任务拆解",
};

export function TaskBookView({ book }: { book: TaskBook }) {
  const [open, setOpen] = useState(false);
  const { draft, progress } = book;
  const approved = book.status === "approved";
  const met = draft.acceptance.filter(row => progress?.[row.id]?.state === "met").length;
  const list = (title: string, rows: string[]) =>
    rows.length ? <div className="book-group"><h4>{title}</h4><ul>{rows.map((row, i) => <li key={i}>{row}</li>)}</ul></div> : null;
  return <section className="book-card" aria-label={`任务书 ${book.id}`}>
    <button type="button" className="book-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon slot="ui.doc" size={16}/>
      <span className="book-name">任务书 {book.id} · v{book.version}</span>
      <small className="book-state">{approved ? `${met}/${draft.acceptance.length} 项达标` : `历史草稿 · ${draft.acceptance.length} 验收`}</small>
      <span className="spacer"/>
      <Icon slot="ui.arrowDown" size={15} className="book-caret"/>
    </button>
    {open && <div className="book-body">
      <p className="book-title">{draft.title}<small>需求 {draft.requirement}</small></p>
      <div className="book-group"><h4>目的</h4><p>{draft.purpose}</p></div>
      <div className="book-group"><h4>预期效果</h4><p>{draft.outcome}</p></div>
      <div className="book-group"><h4>现状与可行性</h4><p>{draft.current}</p></div>
      {!!book.changes?.length && <div className="book-group book-diff">
        <h4>与 v{book.baseVersion} 相比 · {book.changes.length} 处变化</h4>
        <ul>{book.changes.map((row, i) => <li key={i} data-kind={row.kind}>
          <b>{fieldText[row.field] ?? row.field}</b>
          {row.kind === "changed" ? <><s>{row.was}</s><span>{row.now}</span></> : <span>{row.now ?? row.was}</span>}
        </li>)}</ul>
    </div>}
      {list("范围", draft.scope)}
      {list("不做", draft.outOfScope)}
      {list("风险", draft.risks)}
      {list("预计权限", draft.permissions)}
      <div className="book-group"><h4>验收条件</h4>
        {draft.acceptance.map(row => {
          const state = progress?.[row.id]?.state ?? "todo";
          return <div key={row.id} className="book-check" data-state={state}>
            <b>{row.id}</b><span>{row.text}</span><small>{verdictText[state]}</small>
            <em>如何核对：{row.check}</em>
            {row.auto && <em className="book-auto">自动检查：{row.auto}</em>}
            {(progress?.[row.id]?.tasks ?? []).map(task => <small key={task.id} className="book-evidence">{task.id} {task.status === "done" ? "已完成" : task.status === "blocked" ? "阻塞" : task.status === "active" ? "进行中" : "未开始"}{task.result ? ` · ${task.result}` : ""}</small>)}
            {(progress?.[row.id]?.tasks ?? []).flatMap((task) => (task.proof ? [<a key={`${task.id}-proof`} className="book-proof" href={task.proof} target="_blank" rel="noreferrer">证据 · {task.proof.split("/").at(-1)}</a>] : []))}
            {state !== "met" && !(progress?.[row.id]?.tasks ?? []).length && <small className="book-evidence">还没有对应任务</small>}
          </div>;
        })}
      </div>
      <div className="book-group"><h4>任务拆解</h4>
        <ol>{draft.breakdown.map((item, index) => <li key={index}>{item.text}<small>验收 {item.acceptance.join("、")}{item.depends?.length ? ` · 依赖第 ${item.depends.map(dep => dep + 1).join("、")} 项` : ""}</small></li>)}</ol>
      </div>
      {/* 收起时任务书只占一行，否则它会把下面的任务列表挤成一条缝，手机上几乎无法翻。 */}
      {approved && <div className="book-group book-try">
        <h4>如何体验</h4>
        <ol>
          <li>任务清单 → 需求 → 点任务书标题展开，逐条看「如何核对」和对应任务证据。</li>
          <li>要让某条验收通过，点它对应的任务编号，把状态改为已完成并写结果。</li>
          <li>不想现在跑，关掉任务模式即可；重新打开后从这里继续。</li>
        </ol>
        {!!draft.risks.length && <p className="book-note">剩余风险：{draft.risks.join("；")}</p>}
        {draft.acceptance.some((row) => (progress?.[row.id]?.state ?? "todo") !== "met") &&
          <p className="book-note">仍未满足：{draft.acceptance.filter((row) => (progress?.[row.id]?.state ?? "todo") !== "met").map((row) => row.id).join("、")}</p>}
      </div>}
    </div>}
    <p className="book-note">{approved ? `已批准任务 ${book.tasks.join("、")}。` : "早期版本的任务书，仅供查看。"}</p>
  </section>;
}
