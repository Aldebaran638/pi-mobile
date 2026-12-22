// 通用日期选择浮层：自绘月历（周一起始）。手机 WebView 里 <input type="date"> 点了不会弹系统选择器，
// 所以不用原生控件；整张月历都是按钮，哪台设备都能点。退场走底座 closing 动画。
import {useState} from "react";
import {ModalSheet} from "./ModalSheet";
import {IconButton} from "../common/IconButton";
import {Icon} from "../common/Icon";
import {Button} from "../common/Controls";
import {useAnimatedClose} from "../../hooks/useAnimatedClose";

const pad = (value: number) => String(value).padStart(2, "0");
const keyOf = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;
const parse = (value: string) => {
  const [year, month] = value.split("-").map(Number);
  const now = new Date();
  return {year: Number.isFinite(year) && year ? year : now.getFullYear(), month: Number.isFinite(month) && month ? month - 1 : now.getMonth()};
};
const WEEK = ["一", "二", "三", "四", "五", "六", "日"];

export function DateSheet({title, value, onPick, onClose}:{
  title: string;
  value: string;
  onPick: (value: string) => void;
  onClose: () => void;
}){
  const {closing, requestClose} = useAnimatedClose(onClose);
  const initial = parse(value);
  const [view, setView] = useState({year: initial.year, month: initial.month});
  const first = new Date(view.year, view.month, 1);
  const lead = (first.getDay() + 6) % 7; // 周一起始，与热力图同一套
  const days = new Date(view.year, view.month + 1, 0).getDate();
  const today = new Date();
  const todayKey = keyOf(today.getFullYear(), today.getMonth(), today.getDate());
  const shift = (delta: number) => {
    const next = new Date(view.year, view.month + delta, 1);
    setView({year: next.getFullYear(), month: next.getMonth()});
  };
  const pick = (next: string) => { onPick(next); requestClose(); };
  const cells: (number | undefined)[] = [...Array<undefined>(lead).fill(undefined), ...Array.from({length: days}, (_, i) => i + 1)];
  return <ModalSheet open closing={closing} onClose={requestClose} className="date-sheet" overlayClassName="date-overlay" label={title}>
    <header className="modal-header date-head">
      <IconButton aria-label="上个月" onClick={() => shift(-1)}><Icon slot="ui.arrowLeft" size={16}/></IconButton>
      <strong>{view.year} 年 {view.month + 1} 月</strong>
      <IconButton aria-label="下个月" onClick={() => shift(1)}><Icon slot="ui.arrowRight" size={16}/></IconButton>
      <span className="spacer"/>
      <IconButton aria-label="关闭日期选择" onClick={requestClose}><Icon slot="ui.x" size={16}/></IconButton>
    </header>
    <div className="date-week" aria-hidden="true">{WEEK.map(day => <span key={day}>{day}</span>)}</div>
    <div className="date-grid">
      {cells.map((day, index) => day === undefined
        ? <span key={`blank-${index}`}/>
        : <button key={day} type="button" className="date-cell" aria-label={keyOf(view.year, view.month, day)} aria-pressed={keyOf(view.year, view.month, day) === value} onClick={() => pick(keyOf(view.year, view.month, day))}>{day}</button>)}
    </div>
    <footer className="date-foot">
      <Button onClick={() => pick(todayKey)}>今天</Button>
      <Button onClick={requestClose}>取消</Button>
    </footer>
  </ModalSheet>;
}
