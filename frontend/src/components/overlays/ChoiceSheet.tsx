// 单选列表浮层：通用件，不用原生 <select>（手机 WebView 点了不展开）。
// 退场交给底座：先播 closing 动画，到点才通知调用方卸载。
import {ModalSheet} from "./ModalSheet";
import {IconButton} from "../common/IconButton";
import {Icon} from "../common/Icon";
import {useAnimatedClose} from "../../hooks/useAnimatedClose";

export function ChoiceSheet({title, value, options, onPick, onClose, emptyText}:{
  title: string;
  value: string;
  options: {value: string; label: string}[];
  onPick: (value: string) => void;
  onClose: () => void;
  emptyText?: string;
}){
  const {closing, requestClose} = useAnimatedClose(onClose);
  return <ModalSheet open closing={closing} onClose={requestClose} className="choice-sheet" overlayClassName="choice-overlay" label={title}>
    <header className="modal-header choice-head">
      <strong>{title}</strong>
      <span className="spacer"/>
      <IconButton aria-label="关闭选项" onClick={requestClose}><Icon slot="ui.x" size={16}/></IconButton>
    </header>
    <ul className="choice-list">
      {options.map(option => <li key={option.value}>
        <button type="button" className="choice-row" aria-pressed={option.value === value}
          onClick={() => { onPick(option.value); requestClose(); }}>
          <span>{option.label}</span>
          {option.value === value && <Icon slot="ui.toolOk" size={16}/>}
        </button>
      </li>)}
      {options.length === 0 && <li className="muted">{emptyText ?? "没有可选项"}</li>}
    </ul>
  </ModalSheet>;
}
