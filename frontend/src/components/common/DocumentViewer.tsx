// 文档查看器：复用 MarkdownView，支持预览/源码切换、等宽换行不撑破、一键复制与全屏阅读。
import {useState, type ReactNode} from "react";
import {ModalSheet} from "../overlays/ModalSheet";
import {Icon} from "./Icon";
import {IconButton} from "./IconButton";
import {MarkdownView} from "./MarkdownView";
import "./document.css";

export function DocumentViewer({text, title, ariaLabel, sessionFile, className, emptyText = "（空）", copyLabel = "复制"}:{
  text: string;
  title?: ReactNode;
  ariaLabel?: string;
  sessionFile?: string;
  className?: string;
  emptyText?: string;
  copyLabel?: string;
}){
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState<string>();
  const label = ariaLabel ?? (typeof title === "string" ? title : "文档");
  const copy = () => {
    if (!text) { setNotice("没有可复制的内容"); return; }
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clipboard) { setNotice("无法访问剪贴板"); return; }
    void clipboard.writeText(text).then(() => {
      setNotice("已复制");
      window.setTimeout(() => setNotice(undefined), 1600);
    }, () => setNotice("无法访问剪贴板"));
  };
  const surface = (inModal: boolean) => <>
    <header className="doc-toolbar">
      {title !== undefined && title !== null ? <strong className="doc-title">{title}</strong> : <span className="doc-spacer"/>}
      <div className="doc-mode" role="group" aria-label="预览或源码">
        <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>预览</button>
        <button type="button" aria-pressed={mode === "source"} onClick={() => setMode("source")}>源码</button>
      </div>
      <button type="button" className="doc-tool" onClick={copy}>{copyLabel}</button>
      {inModal
        ? <IconButton type="button" aria-label="关闭全屏阅读" title="关闭全屏阅读" onClick={() => setFullscreen(false)}><Icon slot="ui.x" size={16}/></IconButton>
        : <button type="button" className="doc-tool" onClick={() => setFullscreen(true)}>全屏</button>}
    </header>
    <div className="doc-body">
      {mode === "preview"
        ? text.trim()
          ? <div className="doc-viewer-content"><MarkdownView source={text} sessionFile={sessionFile ?? ""}/></div>
          : <p className="doc-empty">{emptyText}</p>
        : <pre className="doc-viewer-source" aria-label={`${label} 源码`}><code>{text || emptyText}</code></pre>}
    </div>
    {notice && <div className="doc-actions"><span className="doc-notice" role="status">{notice}</span></div>}
  </>;
  return <>
    {!fullscreen && <section className={`doc-viewer${className ? ` ${className}` : ""}`} aria-label={typeof title === "string" ? title : undefined}>{surface(false)}</section>}
    {fullscreen && <ModalSheet open onClose={() => setFullscreen(false)} className="doc-modal" label={label}>{surface(true)}</ModalSheet>}
  </>;
}
