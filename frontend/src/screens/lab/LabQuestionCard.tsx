// 题库单题卡片：两层全宽 ExpandableCardRow、复选框、题面编辑与通用检查确认，操作收进 ⋮ 浮层。
import {useRef, useState} from "react";
import {Button} from "../../components/common/Controls";
import {ExpandableCardRow} from "../../components/common/ExpandableCardRow";
import {FormField} from "../../components/common/FormField";
import {Icon} from "../../components/common/Icon";
import {StatusBadge} from "../../components/common/Status";
import {Switch} from "../../components/common/Atoms";
import {TextArea} from "../../components/common/TextArea";
import {Popover} from "../../components/overlays/Popover";
import {labSamples} from "../../domain/labSamples";
import {baseSample} from "./shared";

export type QuestionPatch = {selected?: boolean; prompt?: string; generic?: boolean};

export function LabQuestionCard({sampleId, prompt, selected, generic, index, total, busy, isClone, canClone, onChange, onClone, onRestore, onDelete}:{
  sampleId: string;
  prompt: string;
  selected: boolean;
  generic: boolean;
  index: number;
  total: number;
  busy: boolean;
  isClone: boolean;
  canClone: boolean;
  onChange: (patch: QuestionPatch) => void;
  onClone: () => void;
  onRestore: () => void;
  onDelete: () => void;
}){
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchor = useRef<HTMLButtonElement>(null);
  const base = baseSample(sampleId);
  const changed = prompt !== base.prompt;
  const needsConfirm = changed && !generic;
  const cloneOrdinal = Math.max(1, index - labSamples.length + 1);
  const title = `${base.title}${isClone ? ` · 副本 ${cloneOrdinal}` : ""}`;

  const act = (run: () => void) => { setMenuOpen(false); run(); };

  return <ExpandableCardRow
    className="lab-case"
    tone={needsConfirm ? "warn" : selected ? "active" : "muted"}
    leading={<Button role="checkbox" aria-checked={selected} aria-label={`选择 ${title}`}
      className={`lab-check${selected ? " on" : ""}`} onClick={() => onChange({selected: !selected})}>
      {selected && <Icon slot="ui.toolOk" size={12}/>}
    </Button>}
    id={`#${index + 1}`}
    extra={<span className="lab-card-flags">
      <StatusBadge tone={base.level === 1 ? "ok" : base.level === 2 ? "warn" : "active"}>{`L${base.level}`}</StatusBadge>
      <StatusBadge tone="muted">{base.category}</StatusBadge>
      {changed && <StatusBadge tone={generic ? "ok" : "warn"}>{generic ? "已改·通用" : "已改"}</StatusBadge>}
      {isClone && <StatusBadge tone="active">副本</StatusBadge>}
    </span>}
    title={title}
    expanded={expanded}
    onToggle={() => setExpanded(value => !value)}
    toggleLabel={`展开题目 ${title}`}
    menuOpen={menuOpen}
    menuId={`lab-question-menu-${index}`}
    menuAnchorRef={menuAnchor}
    onMenuToggle={() => setMenuOpen(value => !value)}
    menuLabel={`题目菜单 ${title}`}
    menu={<Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuAnchor} role="menu"
      label={`${base.title} 操作`} id={`lab-question-menu-${index}`} className="lab-menu">
      <Button role="menuitem" className="lab-menu-item" disabled={busy || !canClone} onClick={() => act(onClone)}>复制题目</Button>
      <Button role="menuitem" className="lab-menu-item" disabled={busy || (!changed && !generic)} onClick={() => act(onRestore)}>恢复题面</Button>
      {isClone && <Button role="menuitem" className="lab-menu-item lab-menu-danger" disabled={busy} onClick={() => act(onDelete)}>删除副本</Button>}
    </Popover>}
  >
    <FormField label={<span className="lab-field-row"><span>题面</span><code className="lab-code-chip">{base.scope}</code></span>}>
      <TextArea aria-label={`题面 ${title}`} rows={4} maxLength={4000} value={prompt}
        onChange={event => onChange({prompt: event.target.value, generic: false})}/>
    </FormField>
    {changed && <div className="lab-generic-row">
      <div className="lab-generic-copy">
        <strong>需确认通用检查</strong>
        <span>改题后原专属验收失效，将改为通用检查 + 盲评</span>
      </div>
      <Switch checked={generic} onChange={next => onChange({generic: next})} label={`确认通用检查 ${title}`}/>
    </div>}
    <div className="lab-spec-grid">
      <div className="lab-spec-box"><span className="lab-spec-label">初始数据</span><span className="lab-spec-value">{base.data}</span></div>
      <div className="lab-spec-box">
        <span className="lab-spec-label">{changed ? "检查模式" : "自动验收"}</span>
        <span className="lab-spec-value">{changed ? "通用检查 + 人工盲评" : base.check}</span>
      </div>
      <div className="lab-spec-box"><span className="lab-spec-label">体验要点</span><span className="lab-spec-value">{base.review}</span></div>
    </div>
    <span className="sr-only">{`共 ${total} 题，当前第 ${index + 1} 题`}</span>
  </ExpandableCardRow>;
}
