// 文档编辑器：字数/行数、编辑/预览切换、取消/保存底部文字锚点，全屏壳走 overlays/ModalSheet 并按 visualViewport 避让软键盘。
import {useState, type ReactNode} from "react";
import {useVisualViewport} from "../../hooks/useVisualViewport";
import {ModalSheet} from "../overlays/ModalSheet";
import {Button} from "./Controls";
import {Icon} from "./Icon";
import {IconButton} from "./IconButton";
import {MarkdownView} from "./MarkdownView";
import {TextArea} from "./TextArea";
import "./forms.css";
import "./document.css";

export function DocumentEditor({
  value, onChange, onSave, onCancel, title, ariaLabel, placeholder, sessionFile,
  saving = false, rows = 12, className, cancelLabel = "取消", saveLabel = "保存", emptyText = "（空）",
}:{
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  onCancel: () => void;
  title?: ReactNode;
  ariaLabel?: string;
  placeholder?: string;
  sessionFile?: string;
  saving?: boolean;
  rows?: number;
  className?: string;
  cancelLabel?: string;
  saveLabel?: string;
  emptyText?: string;
}){
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [fullscreen, setFullscreen] = useState(false);
  const keyboardHeight = useVisualViewport();
  const label = ariaLabel ?? (typeof title === "string" ? title : "文档");
  const areaLabel = ariaLabel ?? (typeof title === "string" ? `${title} 正文` : "文档正文");
  const lines = value ? value.split(/\r?\n/).length : 0;
  const surface = (inModal: boolean) => <>
    <header className="doc-toolbar">
      {title !== undefined && title !== null ? <strong className="doc-title">{title}</strong> : <span className="doc-spacer"/>}
      <div className="doc-mode" role="group" aria-label="编辑或预览">
        <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>编辑</button>
        <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>预览</button>
      </div>
      {inModal
        ? <IconButton type="button" aria-label="退出全屏编辑" title="退出全屏编辑" onClick={() => setFullscreen(false)}><Icon slot="ui.x" size={16}/></IconButton>
        : <button type="button" className="doc-tool" onClick={() => setFullscreen(true)}>全屏</button>}
    </header>
    <div className="doc-body">
      {mode === "edit"
        ? <TextArea className="doc-editor-input" aria-label={areaLabel} rows={rows} value={value} placeholder={placeholder} disabled={saving} onChange={event => onChange(event.target.value)}/>
        : value.trim()
          ? <div className="doc-editor-preview"><MarkdownView source={value} sessionFile={sessionFile ?? ""}/></div>
          : <p className="doc-empty">{emptyText}</p>}
    </div>
    <footer className="doc-actions">
      <span className="doc-count" aria-live="polite">{value.length} 字 · {lines} 行</span>
      <span className="doc-spacer"/>
      <Button type="button" disabled={saving} onClick={onCancel}>{cancelLabel}</Button>
      <Button type="button" variant="primary" disabled={saving} onClick={onSave}>{saving ? "保存中…" : saveLabel}</Button>
    </footer>
  </>;
  return <>
    {!fullscreen && <section className={`doc-editor${className ? ` ${className}` : ""}`} aria-label={typeof title === "string" ? title : undefined}>{surface(false)}</section>}
    {fullscreen && <ModalSheet open onClose={() => setFullscreen(false)} className="doc-editor-modal" label={label} style={keyboardHeight ? {height: keyboardHeight} : undefined}>
      {surface(true)}
    </ModalSheet>}
  </>;
}
