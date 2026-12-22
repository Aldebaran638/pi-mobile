// 依赖选择浮层：展开区不再把整张表的 checkbox 全量倾倒（任务多时手机滚不到底），
// 改由 ⋮ 菜单的「依赖…」唤起带搜索的多选浮层，选完一次保存。
import {useMemo, useState} from "react";
import {ModalSheet} from "../overlays/ModalSheet";
import {useAnimatedClose} from "../../hooks/useAnimatedClose";
import {Icon} from "../common/Icon";
import {IconButton} from "../common/IconButton";
import {Button, Input} from "../common/Controls";
import type {Task} from "../../domain/taskBoard";

export function DependencyPicker({task, rows, onSave, onClose}:{
  task: Task;
  rows: Task[];
  onSave: (depends: string[]) => void;
  onClose: () => void;
}){
  const {closing, requestClose} = useAnimatedClose(onClose);
  const initial = task.depends ?? [];
  const [selected, setSelected] = useState<string[]>(() => [...initial]);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const candidates = useMemo(
    () => rows.filter(row => row.id !== task.id && (!needle || row.text.toLowerCase().includes(needle))),
    [rows, task.id, needle]);
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(dep => dep !== id) : [...current, id]);
  const changed = selected.length !== initial.length || selected.some(id => !initial.includes(id));
  return <ModalSheet open closing={closing} onClose={requestClose} className="choice-sheet" overlayClassName="dep-overlay" label="选择依赖">
    <header className="modal-header choice-head">
      <strong>选择依赖 · {task.id}</strong>
      <span className="spacer"/>
      <IconButton aria-label="关闭依赖选择" onClick={requestClose}><Icon slot="ui.x" size={16}/></IconButton>
    </header>
    <Input aria-label="搜索依赖" placeholder="搜索任务文字" value={query} onChange={event => setQuery(event.target.value)}/>
    <ul className="choice-list">
      {candidates.map(row => <li key={row.id}>
        <button type="button" className="choice-row" aria-pressed={selected.includes(row.id)} onClick={() => toggle(row.id)}>
          <span>{row.id} · {row.text}</span>
          {selected.includes(row.id) && <Icon slot="ui.toolOk" size={16}/>}
        </button>
      </li>)}
      {candidates.length === 0 && <li className="muted">没有匹配的任务</li>}
    </ul>
    <footer className="date-foot">
      <Button onClick={requestClose}>取消</Button>
      <Button variant="primary" disabled={!changed} onClick={() => { onSave(selected); requestClose(); }}>保存依赖</Button>
    </footer>
  </ModalSheet>;
}
