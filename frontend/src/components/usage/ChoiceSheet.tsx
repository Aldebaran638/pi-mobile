// 单选列表浮层：用量筛选的服务商/模型用自绘列表，不用原生 <select>（手机 WebView 点了不展开）。
import {ModalSheet} from "../overlays/ModalSheet";
import {IconButton} from "../common/IconButton";
import {Icon} from "../common/Icon";

export function ChoiceSheet({title, value, options, onPick, onClose, emptyText}:{
  title: string;
  value: string;
  options: {value: string; label: string}[];
  onPick: (value: string) => void;
  onClose: () => void;
  emptyText?: string;
}){
  return <ModalSheet open onClose={onClose} className="choice-sheet" overlayClassName="choice-overlay" label={title}>
    <header className="modal-header choice-head">
      <strong>{title}</strong>
      <span className="spacer"/>
      <IconButton aria-label="关闭选项" onClick={onClose}><Icon slot="ui.x" size={16}/></IconButton>
    </header>
    <ul className="choice-list">
      {options.map(option => <li key={option.value}>
        <button type="button" className="choice-row" aria-pressed={option.value === value}
          onClick={() => { onPick(option.value); onClose(); }}>
          <span>{option.label}</span>
          {option.value === value && <Icon slot="ui.toolOk" size={16}/>}
        </button>
      </li>)}
      {options.length === 0 && <li className="muted">{emptyText ?? "没有可选项"}</li>}
    </ul>
  </ModalSheet>;
}
